import type { KeyboardEvent } from 'react';

/**
 * Whether an Enter keydown should trigger a submit / add action.
 *
 * When text is typed with an Input Method Editor — Chinese, Japanese,
 * Korean — Enter confirms the character being composed. A handler that acts
 * on that keystroke sends the message half-composed, so the client receives
 * a truncated sentence. `isComposing` is true for exactly those keystrokes.
 *
 * React's synthetic KeyboardEvent does not expose `isComposing`, hence the
 * read on the native event.
 *
 * Shift handling stays at the call site: in a textarea Shift+Enter inserts a
 * newline, in a single-line input it means nothing.
 */
export function isEnterKey(event: KeyboardEvent): boolean {
  return event.key === 'Enter' && !event.nativeEvent.isComposing;
}
