import { Process, Processor, OnQueueCompleted, OnQueueFailed, InjectQueue } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import { Job, Queue } from 'bull';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import Redis from 'ioredis';
import { BaileysService } from './baileys.service';
import { PendingMessage } from './pending-message-queue.service';
import { EventEmitter2 } from '@nestjs/event-emitter';

/**
 * Delay between two deferrals while a session stays disconnected.
 */
const DEFER_INTERVAL_MS = 120000; // 2 minutes

/**
 * Absolute maximum age for a pending message (24 hours).
 * A queued message is retried for a full 24h across disconnections before it
 * is permanently failed — this age limit is the ONLY real cutoff.
 */
const MAX_MESSAGE_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Deferral cap, derived so it can never trip before the 24h age limit
 * (24h / 2min = 720, plus a small buffer). It is only a safety net against a
 * runaway re-queue loop, not an earlier expiry.
 */
const MAX_DEFERRALS = Math.ceil(MAX_MESSAGE_AGE_MS / DEFER_INTERVAL_MS) + 10;

/**
 * Timeout for sendMessage calls.
 *
 * Raised from 30s: a send that goes through number validation, LID
 * resolution and a degraded socket regularly took longer than that while
 * still being delivered, which turned every slow send into a duplicate.
 * The delivery guard below is what makes the duplicate impossible; this
 * only makes the case rarer.
 */
const SEND_TIMEOUT_MS = 60_000;

/**
 * Error patterns for classification.
 * Using case-insensitive regex for robustness against library changes.
 */
const DISCONNECTION_PATTERNS = [
  /connection\s*closed/i,
  /not\s*connected/i,
  /still\s*disconnected/i,
  /disconnected/i,
  /socket\s*closed/i,
  /websocket\s*(is\s*)?not\s*open/i,
  /timed?\s*out/i,
  /ECONNREFUSED/i,
  /ECONNRESET/i,
];

const PERMANENT_FAILURE_PATTERNS = [
  /invalid/i,
  /blocked/i,
  /not\s*on\s*whatsapp/i,
  /number\s*does\s*not\s*exist/i,
  /jid\s*.*invalid/i,
];

function isDisconnectionError(message: string): boolean {
  return DISCONNECTION_PATTERNS.some(p => p.test(message));
}

function isPermanentError(message: string): boolean {
  return PERMANENT_FAILURE_PATTERNS.some(p => p.test(message));
}

@Processor('pending-messages')
export class PendingMessageProcessor {
  private readonly logger = new Logger(PendingMessageProcessor.name);
  private readonly redis: Redis;
  private readonly DEDUP_TTL_SECONDS = 300; // 5 minutes deduplication window (survives process restart)

  constructor(
    private baileysService: BaileysService,
    private eventEmitter: EventEmitter2,
    @InjectQueue('pending-messages')
    private pendingMessageQueue: Queue<PendingMessage>,
    private configService: ConfigService,
  ) {
    this.redis = new Redis({
      host: this.configService.get('REDIS_HOST', 'localhost'),
      port: this.configService.get('REDIS_PORT', 6379),
      password: this.configService.get('REDIS_PASSWORD'),
    });
  }

  /**
   * Check if this message was recently sent (Redis-based, survives process restarts)
   */
  private async isDuplicateMessage(to: string, message: string, type: string): Promise<boolean> {
    const hash = this.hashMessage(to, message, type);
    const exists = await this.redis.exists(`dedup:pending:${hash}`);
    return exists === 1;
  }

  /**
   * Mark a message as sent for deduplication using Redis with TTL
   */
  private async markMessageSent(to: string, message: string, type: string): Promise<void> {
    const hash = this.hashMessage(to, message, type);
    await this.redis.set(`dedup:pending:${hash}`, '1', 'EX', this.DEDUP_TTL_SECONDS);
  }

  /**
   * A send whose promise settles after the timeout has still reached
   * WhatsApp. Recording that fact per message — not per content hash, whose
   * window is short — is what stops the same notification from being sent
   * again at every deferral.
   */
  private deliveredKey(messageId: string): string {
    return `pending:delivered:${messageId}`;
  }

  private async markDelivered(messageId: string): Promise<void> {
    try {
      await this.redis.set(
        this.deliveredKey(messageId),
        '1',
        'EX',
        Math.ceil(MAX_MESSAGE_AGE_MS / 1000),
      );
    } catch (error) {
      this.logger.warn(`Could not record delivery of ${messageId}: ${error.message}`);
    }
  }

  private async wasDelivered(messageId: string): Promise<boolean> {
    try {
      return (await this.redis.exists(this.deliveredKey(messageId))) === 1;
    } catch (error) {
      this.logger.warn(`Could not read delivery state of ${messageId}: ${error.message}`);
      return false;
    }
  }

  /**
   * Hash full message content for deduplication (not truncated)
   */
  private hashMessage(to: string, message: string, type: string): string {
    const content = `${to}:${message || ''}:${type}`;
    return crypto.createHash('sha256').update(content).digest('hex');
  }

  /**
   * Defer a job instead of throwing (which wastes retry attempts).
   * Re-queues the message with a 2-minute delay so the session has time to reconnect.
   * After MAX_DEFERRALS (~1 hour) or MAX_MESSAGE_AGE (24h), the message is permanently failed.
   */
  private async deferJob(job: Job<PendingMessage>, reason: string): Promise<{ success: false; deferred: true; reason: string }> {
    const deferrals = (job.data.metadata?.deferrals || 0) + 1;

    // Check absolute age limit
    const messageAge = Date.now() - new Date(job.data.createdAt).getTime();
    if (messageAge > MAX_MESSAGE_AGE_MS) {
      this.logger.error(
        `Message ${job.data.id} exceeded max age (${Math.round(messageAge / 3600000)}h) - permanently failed`,
      );
      this.eventEmitter.emit('pending-message.failed', {
        pendingMessageId: job.data.id,
        sessionId: job.data.sessionId,
        to: job.data.to,
        source: job.data.source,
        error: `Exceeded max message age (24h): ${reason}`,
        permanent: true,
      });
      return { success: false, deferred: true, reason: 'max_age_exceeded' };
    }

    if (deferrals > MAX_DEFERRALS) {
      this.logger.error(
        `Message ${job.data.id} exceeded max deferrals (${MAX_DEFERRALS}) - permanently failed`,
      );
      this.eventEmitter.emit('pending-message.failed', {
        pendingMessageId: job.data.id,
        sessionId: job.data.sessionId,
        to: job.data.to,
        source: job.data.source,
        error: `Exceeded max deferrals (${MAX_DEFERRALS}): ${reason}`,
        permanent: true,
      });
      return { success: false, deferred: true, reason: 'max_deferrals_exceeded' };
    }

    // Re-queue with a new job ID and 2-minute delay
    const deferredJobId = `deferred-${job.data.id}-${deferrals}`;
    await this.pendingMessageQueue.add('send-pending', {
      ...job.data,
      metadata: {
        ...job.data.metadata,
        deferrals,
        lastDeferredAt: new Date().toISOString(),
        deferReason: reason,
      },
    }, {
      jobId: deferredJobId,
      delay: DEFER_INTERVAL_MS,
      attempts: 3, // Real retries for actual send errors
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: true,
      removeOnFail: false,
    });

    this.logger.warn(
      `Deferred message ${job.data.id} (deferral ${deferrals}/${MAX_DEFERRALS}, ` +
      `age: ${Math.round(messageAge / 60000)}min, reason: ${reason}, next attempt in 2min)`,
    );

    return { success: false, deferred: true, reason: 'session_disconnected' };
  }

  /**
   * Send message with a timeout to prevent hanging jobs
   */
  private async sendWithTimeout(
    sessionId: string,
    params: { to: string; message: string; type: string; mediaUrl?: string; caption?: string },
    messageId: string,
  ): Promise<any> {
    const send = this.baileysService.sendMessage(sessionId, params);

    // Promise.race abandons the loser, it does not cancel it: the send keeps
    // running and WhatsApp usually delivers it. Nothing recorded that, so
    // the deferral re-sent the very same notification every two minutes for
    // up to 24 hours. Record the late success here.
    void send.then(
      () => {
        void this.markDelivered(messageId);
        void this.markMessageSent(params.to, params.message, params.type);
      },
      () => undefined,
    );

    return Promise.race([
      send,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`sendMessage timed out after ${SEND_TIMEOUT_MS}ms`)), SEND_TIMEOUT_MS),
      ),
    ]);
  }

  @Process('send-pending')
  async handleSendPending(job: Job<PendingMessage>) {
    const { sessionId, to, message, type, mediaUrl, caption, source, id } = job.data;

    this.logger.log(
      `Processing pending message ${id} (source: ${source}, to: ${to}, attempt: ${job.attemptsMade + 1})`,
    );

    try {
      // Already handed to WhatsApp by an earlier attempt whose promise
      // settled after the timeout.
      if (await this.wasDelivered(id)) {
        this.logger.warn(
          `Message ${id} already reached WhatsApp on an earlier attempt ` +
          `(its send completed after the ${SEND_TIMEOUT_MS}ms timeout) - not sending it again`,
        );
        return {
          success: true,
          skipped: true,
          reason: 'already_delivered',
          pendingMessageId: id,
        };
      }

      // Check for duplicate message (Redis-based, survives process restarts)
      if (await this.isDuplicateMessage(to, message, type)) {
        this.logger.warn(
          `Duplicate message detected for ${to} - skipping to prevent spam (id: ${id})`,
        );
        return {
          success: true,
          skipped: true,
          reason: 'duplicate_detected',
          pendingMessageId: id,
        };
      }

      // Check if session is connected
      const sessionStatus = this.baileysService.getSessionStatus(sessionId);

      if (sessionStatus !== 'connected') {
        this.logger.warn(
          `Session ${sessionId} is not connected (status: ${sessionStatus}). ` +
          `Deferring message ${id}...`,
        );
        // Defer instead of throwing to preserve retry budget
        return this.deferJob(job, `Session ${sessionId} not connected (status: ${sessionStatus})`);
      }

      // Settling grace: a device that just (re)connected must not immediately
      // blast its backlog — WhatsApp reads the burst as spam and answers with a
      // 503 then a 403 that unlinks the device, re-triggering on every
      // reconnect. Hold sends until the connection has been up long enough.
      const graceMs = Number(
        this.configService.get('PENDING_RECONNECT_GRACE_MS', 45000),
      );
      const connectedForMs = this.baileysService.getConnectedForMs(sessionId);
      if (connectedForMs !== null && connectedForMs < graceMs) {
        this.logger.warn(
          `Session ${sessionId} connected ${Math.round(connectedForMs / 1000)}s ago ` +
          `(< ${Math.round(graceMs / 1000)}s settling window). Deferring message ${id}...`,
        );
        return this.deferJob(job, `Session ${sessionId} still settling after reconnect`);
      }

      // Send the message with timeout protection
      const result = await this.sendWithTimeout(
        sessionId,
        {
          to,
          message,
          type: type,
          mediaUrl,
          caption,
        },
        id,
      );

      this.logger.log(
        `Successfully sent pending message ${id} to ${to} (messageId: ${result.messageId})`,
      );

      // Mark as sent for deduplication (Redis)
      await this.markMessageSent(to, message, type);

      // Emit success event
      this.eventEmitter.emit('pending-message.sent', {
        pendingMessageId: id,
        sessionId,
        to,
        source,
        result,
        attempts: job.attemptsMade + 1,
      });

      return {
        success: true,
        messageId: result.messageId,
        pendingMessageId: id,
      };
    } catch (error) {
      const errorMessage = error?.message || 'Unknown error';

      this.logger.error(
        `Failed to send pending message ${id} (attempt ${job.attemptsMade + 1}): ${errorMessage}`,
      );

      // Check if error is due to disconnection - defer instead of throwing
      if (isDisconnectionError(errorMessage)) {
        return this.deferJob(job, errorMessage);
      }

      // For permanent errors (invalid number, blocked, etc.), mark as permanent failure
      if (isPermanentError(errorMessage)) {
        this.logger.warn(`Permanent failure for message ${id}: ${errorMessage}`);

        this.eventEmitter.emit('pending-message.failed', {
          pendingMessageId: id,
          sessionId,
          to,
          source,
          error: errorMessage,
          permanent: true,
        });

        return {
          success: false,
          error: errorMessage,
          permanent: true,
        };
      }

      // Re-throw for retry
      throw error;
    }
  }

  @OnQueueCompleted()
  onCompleted(job: Job<PendingMessage>, result: any) {
    if (result?.deferred) {
      this.logger.debug(
        `Job ${job.id} deferred: message ${job.data.id} re-queued for later`,
      );
    } else if (result?.success) {
      this.logger.debug(
        `Job ${job.id} completed: sent message ${job.data.id} to ${job.data.to}`,
      );
    }
  }

  @OnQueueFailed()
  onFailed(job: Job<PendingMessage>, error: Error) {
    this.logger.error(
      `Job ${job.id} failed after ${job.attemptsMade} attempts: ${error.message}`,
    );

    // Emit failure event after max retries
    if (job.attemptsMade >= (job.opts.attempts || 3)) {
      this.eventEmitter.emit('pending-message.failed', {
        pendingMessageId: job.data.id,
        sessionId: job.data.sessionId,
        to: job.data.to,
        source: job.data.source,
        error: error.message,
        permanent: false,
        maxRetriesReached: true,
      });
    }
  }
}
