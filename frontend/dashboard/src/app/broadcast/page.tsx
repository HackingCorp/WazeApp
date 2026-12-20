'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { NoTemplatesIllustration } from '@/components/illustrations/EmptyStateIllustrations';
import {
  Radio,
  Users,
  FileText,
  Send,
  Upload,
  Plus,
  Search,
  Filter,
  MoreVertical,
  Trash2,
  Edit,
  Play,
  Pause,
  CheckCircle,
  XCircle,
  Clock,
  RefreshCw,
  Download,
  Tag,
  Phone,
  Mail,
  Building,
  X,
  AlertCircle,
  Calendar,
  Repeat,
  MessageSquare,
  Image,
  Video,
  File,
  MapPin,
  UserCircle,
  Eye,
} from 'lucide-react';
import { api } from '@/lib/api';
import { analytics } from '@/lib/analytics';
import { useSocket } from '@/providers/SocketProvider';
import { useI18n } from '@/providers/I18nProvider';
import { isEnterKey } from '@/lib/keyboard';

type TabType = 'contacts' | 'templates' | 'campaigns';

interface Contact {
  id: string;
  phoneNumber: string;
  name: string;
  email?: string;
  company?: string;
  tags?: string[];
  isValidWhatsApp?: boolean;
  isSubscribed: boolean;
  createdAt: string;
}

interface Template {
  id: string;
  name: string;
  description?: string;
  type: string;
  category: string;
  content: string;
  variables?: string[];
  isSystem: boolean;
  usageCount: number;
  createdAt: string;
}

interface Campaign {
  id: string;
  name: string;
  description?: string;
  status: string;
  stats: {
    total: number;
    sent: number;
    delivered: number;
    failed: number;
    read: number;
  };
  scheduledAt?: string;
  createdAt: string;
}

interface WhatsAppSession {
  id: string;
  name: string;
  phoneNumber?: string;
  status: string;
}

export default function BroadcastPage() {
  const { subscribe } = useSocket();
  const { t } = useI18n();

  const templateCategories = [
    { value: 'welcome', label: t('broadcast.categoryWelcome') },
    { value: 'promotion', label: t('broadcast.categoryPromotion') },
    { value: 'reminder', label: t('broadcast.categoryReminder') },
    { value: 'notification', label: t('broadcast.categoryNotification') },
    { value: 'follow_up', label: t('broadcast.categoryFollowUp') },
    { value: 'thank_you', label: t('broadcast.categoryThankYou') },
    { value: 'custom', label: t('broadcast.categoryCustom') },
  ];

  const templateTypes = [
    { value: 'text', label: t('broadcast.typeText'), icon: MessageSquare },
    { value: 'image', label: t('broadcast.typeImage'), icon: Image },
    { value: 'video', label: t('broadcast.typeVideo'), icon: Video },
    { value: 'document', label: t('broadcast.typeDocument'), icon: File },
    { value: 'location', label: t('broadcast.typeLocation'), icon: MapPin },
    { value: 'contact', label: t('broadcast.typeContact'), icon: UserCircle },
  ];
  const [activeTab, setActiveTab] = useState<TabType>('contacts');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [sessions, setSessions] = useState<WhatsAppSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [contactStats, setContactStats] = useState<{ total: number; limit: number | undefined; validated: number; subscribed: number }>({ total: 0, limit: undefined, validated: 0, subscribed: 0 });
  const [campaignLimits, setCampaignLimits] = useState<{ campaignsPerMonth: number; messagesPerDay: number } | null>(null);
  const [dailyStats, setDailyStats] = useState<{ messagesSentToday: number; messagesLimit: number; campaignsThisMonth: number; campaignsLimit: number } | null>(null);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [totalContacts, setTotalContacts] = useState(0);
  const contactsPerPage = 50;
  const totalPages = Math.ceil(totalContacts / contactsPerPage);

  // Bulk validation state
  const [bulkValidating, setBulkValidating] = useState(false);
  const [bulkValidationSessionId, setBulkValidationSessionId] = useState('');
  const [showValidationModal, setShowValidationModal] = useState(false);
  const [validationProgress, setValidationProgress] = useState({
    total: 0,
    validated: 0,
    valid: 0,
    invalid: 0,
    status: 'pending' as 'pending' | 'in_progress' | 'completed',
    message: ''
  });

  // Modals
  const [showImportModal, setShowImportModal] = useState(false);
  const [showAddContactModal, setShowAddContactModal] = useState(false);
  const [showCreateTemplateModal, setShowCreateTemplateModal] = useState(false);
  const [showCreateCampaignModal, setShowCreateCampaignModal] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);

  // Import state
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importTags, setImportTags] = useState<string[]>([]);
  const [importTagInput, setImportTagInput] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [validateWhatsApp, setValidateWhatsApp] = useState(false);
  const [importSessionId, setImportSessionId] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<any>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Add contact state
  const [newContact, setNewContact] = useState({
    phoneNumber: '',
    name: '',
    email: '',
    company: '',
    tags: [] as string[],
  });
  const [addContactTagInput, setAddContactTagInput] = useState('');
  const [addingContact, setAddingContact] = useState(false);

  // Template state
  const [newTemplate, setNewTemplate] = useState({
    name: '',
    description: '',
    type: 'text' as string,
    category: 'custom',
    content: '',
    caption: '',
    mediaUrl: '',
  });
  const [creatingTemplate, setCreatingTemplate] = useState(false);
  const [templateMediaFile, setTemplateMediaFile] = useState<File | null>(null);
  const [templateMediaPreview, setTemplateMediaPreview] = useState<string>('');
  const templateMediaInputRef = useRef<HTMLInputElement>(null);

  // Campaign state
  const [newCampaign, setNewCampaign] = useState({
    name: '',
    description: '',
    sessionId: '',
    templateId: '',
    useCustomMessage: false,
    customMessage: {
      type: 'text',
      content: '',
    },
    recipientMode: 'all' as 'all' | 'filter' | 'select',
    contactFilter: {
      tags: [] as string[],
      isValidWhatsApp: true,
    },
    selectedContactIds: [] as string[],
    scheduleLater: false,
    scheduledAt: '',
    recurrenceType: 'none' as string,
    delayBetweenMessages: 3000,
  });
  const [creatingCampaign, setCreatingCampaign] = useState(false);
  const [campaignFilterTagInput, setCampaignFilterTagInput] = useState('');
  const [allContactsForSelection, setAllContactsForSelection] = useState<Contact[]>([]);

  // Campaign media files (for image/document templates)
  const [campaignMediaFiles, setCampaignMediaFiles] = useState<File[]>([]);
  const [campaignMediaPreviews, setCampaignMediaPreviews] = useState<string[]>([]);
  const campaignMediaInputRef = useRef<HTMLInputElement>(null);
  const [loadingAllContacts, setLoadingAllContacts] = useState(false);
  const [contactSelectionSearch, setContactSelectionSearch] = useState('');

  // Fetch functions
  const fetchContacts = useCallback(async (page = currentPage) => {
    try {
      const response = await api.getBroadcastContacts({
        search: searchTerm,
        page,
        limit: contactsPerPage
      });
      if (response.success) {
        const responseData = response.data?.data || response.data;
        // Handle nested response structure
        if (Array.isArray(responseData)) {
          setContacts(responseData);
          setTotalContacts(response.data?.total || responseData.length);
        } else if (responseData?.data) {
          setContacts(responseData.data);
          setTotalContacts(responseData.total || responseData.data.length);
        } else {
          setContacts([]);
          setTotalContacts(0);
        }
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to fetch contacts:', error);
      }
    }
  }, [searchTerm, currentPage]);

  // Load all contacts for selection in campaign
  const loadAllContactsForSelection = async () => {
    if (allContactsForSelection.length > 0) return;
    setLoadingAllContacts(true);
    try {
      const response = await api.getBroadcastContacts({ limit: 10000 });
      if (response.success) {
        const responseData = response.data?.data || response.data;
        if (Array.isArray(responseData)) {
          setAllContactsForSelection(responseData);
        } else if (responseData?.data) {
          setAllContactsForSelection(responseData.data);
        }
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to load contacts for selection:', error);
      }
    } finally {
      setLoadingAllContacts(false);
    }
  };

  // Bulk validation handler
  const handleBulkValidation = async () => {
    if (!bulkValidationSessionId) {
      alert('Veuillez sélectionner une session WhatsApp');
      return;
    }
    setBulkValidating(true);
    setShowValidationModal(true);
    setValidationProgress({
      total: 0,
      validated: 0,
      valid: 0,
      invalid: 0,
      status: 'pending',
      message: 'Démarrage de la validation...'
    });
    try {
      const response = await api.bulkValidateBroadcastContacts(bulkValidationSessionId);
      const resultData = response.data?.data || response.data;
      if (response.success) {
        setValidationProgress({
          total: resultData?.total || 0,
          validated: 0,
          valid: 0,
          invalid: 0,
          status: 'in_progress',
          message: resultData?.message || 'Validation en cours...'
        });
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Bulk validation failed:', error);
      }
      setShowValidationModal(false);
      alert('Erreur lors de la validation');
    } finally {
      setBulkValidating(false);
    }
  };

  // Handle page change
  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    fetchContacts(page);
  };

  const fetchTemplates = useCallback(async () => {
    try {
      const response = await api.getBroadcastTemplates();
      if (response.success) {
        setTemplates(response.data?.data || response.data || []);
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to fetch templates:', error);
      }
    }
  }, []);

  const fetchCampaigns = useCallback(async () => {
    try {
      const response = await api.getBroadcastCampaigns();
      if (response.success) {
        setCampaigns(response.data?.data || response.data || []);
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to fetch campaigns:', error);
      }
    }
  }, []);

  const fetchContactStats = useCallback(async () => {
    try {
      const response = await api.getBroadcastContactStats();
      // Handle nested response structure: response.data may contain another { success, data } object
      const statsData = response.data?.data || response.data;
      if (response.success && statsData) {
        setContactStats({
          total: statsData.total ?? 0,
          limit: statsData.limit,
          validated: statsData.validated ?? 0,
          subscribed: statsData.subscribed ?? 0,
        });
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to fetch contact stats:', error);
      }
    }
  }, []);

  const fetchSessions = useCallback(async () => {
    try {
      const response = await api.getWhatsAppSessions();
      if (response.success) {
        const sessionList = response.data?.data || response.data || [];
        // Filter connected sessions (case-insensitive)
        setSessions(sessionList.filter((s: WhatsAppSession) =>
          s.status?.toLowerCase() === 'connected'
        ));
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to fetch sessions:', error);
      }
    }
  }, []);

  const fetchCampaignLimits = useCallback(async () => {
    try {
      const response = await api.getBroadcastCampaignLimits();
      if (response.success) {
        setCampaignLimits(response.data);
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to fetch campaign limits:', error);
      }
    }
  }, []);

  const fetchDailyStats = useCallback(async () => {
    try {
      const response = await api.getBroadcastDailyStats();
      if (response.success) {
        setDailyStats(response.data);
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to fetch daily stats:', error);
      }
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetchContacts(),
      fetchTemplates(),
      fetchCampaigns(),
      fetchContactStats(),
      fetchSessions(),
      fetchCampaignLimits(),
      fetchDailyStats(),
    ]).finally(() => setLoading(false));
  }, [fetchContacts, fetchTemplates, fetchCampaigns, fetchContactStats, fetchSessions, fetchCampaignLimits, fetchDailyStats]);

  // Subscribe to validation progress events
  useEffect(() => {
    const unsubscribe = subscribe('broadcast:validation-progress', (data: {
      total: number;
      validated: number;
      valid: number;
      invalid: number;
      status: 'in_progress' | 'completed';
    }) => {
      setValidationProgress({
        total: data.total,
        validated: data.validated,
        valid: data.valid,
        invalid: data.invalid,
        status: data.status,
        message: data.status === 'completed'
          ? 'Validation terminée!'
          : `Validation en cours... ${data.validated}/${data.total}`
      });

      // Refresh contacts when completed
      if (data.status === 'completed') {
        fetchContacts();
        fetchContactStats();
      }
    });

    return () => {
      unsubscribe();
    };
  }, [subscribe, fetchContacts, fetchContactStats]);

  // Subscribe to broadcast campaign progress events
  useEffect(() => {
    const unsubCampaignStarted = subscribe('broadcast:campaign-started', () => {
      fetchCampaigns();
      fetchDailyStats();
    });

    const unsubCampaignCompleted = subscribe('broadcast:campaign-completed', () => {
      fetchCampaigns();
      fetchContactStats();
      fetchDailyStats();
    });

    const unsubMessageSent = subscribe('broadcast:message-sent', () => {
      fetchCampaigns();
      fetchContactStats();
    });

    const unsubMessageFailed = subscribe('broadcast:message-failed', () => {
      fetchCampaigns();
      fetchContactStats();
    });

    return () => {
      unsubCampaignStarted();
      unsubCampaignCompleted();
      unsubMessageSent();
      unsubMessageFailed();
    };
  }, [subscribe, fetchCampaigns, fetchContactStats, fetchDailyStats]);

  // Handle import contacts
  const handleImport = async () => {
    if (!importFile) return;

    setImporting(true);
    setImportResult(null);

    try {
      const response = await api.importBroadcastContacts(importFile, {
        tags: importTags,
        skipDuplicates,
        validateWhatsApp,
        sessionId: validateWhatsApp ? importSessionId : undefined,
      });

      if (response.success) {
        // Handle nested response structure
        const resultData = response.data?.data || response.data;
        setImportResult({
          totalProcessed: resultData?.totalProcessed || 0,
          created: resultData?.imported || resultData?.created || 0,
          updated: resultData?.updated || 0,
          skipped: resultData?.skipped || 0,
          failed: resultData?.failed || 0,
          errors: resultData?.errors || [],
        });
        await fetchContacts();
        await fetchContactStats();
      } else {
        setImportResult({ error: response.error || 'Import failed' });
      }
    } catch (error) {
      setImportResult({ error: 'Import failed' });
    } finally {
      setImporting(false);
    }
  };

  // Handle add contact
  const handleAddContact = async () => {
    if (!newContact.phoneNumber || !newContact.name) return;

    setAddingContact(true);
    try {
      const response = await api.createBroadcastContact({
        phoneNumber: newContact.phoneNumber,
        name: newContact.name,
        email: newContact.email || undefined,
        company: newContact.company || undefined,
        tags: newContact.tags.length > 0 ? newContact.tags : undefined,
      });

      if (response.success) {
        setShowAddContactModal(false);
        setNewContact({ phoneNumber: '', name: '', email: '', company: '', tags: [] });
        await fetchContacts();
        await fetchContactStats();
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to add contact:', error);
      }
    } finally {
      setAddingContact(false);
    }
  };

  // Handle template media file selection
  const handleTemplateMediaSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    const isImage = file.type.startsWith('image/');
    const isVideo = file.type.startsWith('video/');
    const isDocument = file.type === 'application/pdf' || file.type.includes('document');

    if (!isImage && !isVideo && !isDocument) {
      alert('Type de fichier non supporté');
      return;
    }

    setTemplateMediaFile(file);
    setNewTemplate({ ...newTemplate, mediaUrl: '' }); // Clear URL if file is selected

    // Generate preview for images
    if (isImage) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setTemplateMediaPreview(event.target?.result as string);
      };
      reader.readAsDataURL(file);
    } else {
      setTemplateMediaPreview('');
    }
  };

  const clearTemplateMedia = () => {
    setTemplateMediaFile(null);
    setTemplateMediaPreview('');
    if (templateMediaInputRef.current) {
      templateMediaInputRef.current.value = '';
    }
  };

  // Handle create template
  const handleCreateTemplate = async () => {
    if (!newTemplate.name || !newTemplate.content) return;

    setCreatingTemplate(true);
    try {
      let response;

      // If we have a media file, use FormData
      if (templateMediaFile) {
        const formData = new FormData();
        formData.append('name', newTemplate.name);
        if (newTemplate.description) formData.append('description', newTemplate.description);
        formData.append('type', newTemplate.type);
        formData.append('category', newTemplate.category);
        formData.append('content', newTemplate.content);
        if (newTemplate.caption) formData.append('caption', newTemplate.caption);
        formData.append('mediaFile', templateMediaFile);

        response = await api.createBroadcastTemplateWithMedia(formData);
      } else {
        // No media file, use JSON
        response = await api.createBroadcastTemplate({
          name: newTemplate.name,
          description: newTemplate.description || undefined,
          type: newTemplate.type as any,
          category: newTemplate.category,
          content: newTemplate.content,
          caption: newTemplate.caption || undefined,
          mediaUrl: newTemplate.mediaUrl || undefined,
        });
      }

      if (response.success) {
        setShowCreateTemplateModal(false);
        setNewTemplate({
          name: '',
          description: '',
          type: 'text',
          category: 'custom',
          content: '',
          caption: '',
          mediaUrl: '',
        });
        clearTemplateMedia();
        await fetchTemplates();
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to create template:', error);
      }
    } finally {
      setCreatingTemplate(false);
    }
  };

  // Handle campaign media file selection
  const handleCampaignMediaSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    const newFiles = Array.from(files).slice(0, 10 - campaignMediaFiles.length);
    const validFiles = newFiles.filter(file => {
      const isImage = file.type.startsWith('image/');
      const isVideo = file.type.startsWith('video/');
      const isDocument = file.type === 'application/pdf' ||
                         file.type.includes('document') ||
                         file.type.includes('spreadsheet');
      return isImage || isVideo || isDocument;
    });

    if (validFiles.length === 0) return;

    // Generate previews for images and videos
    validFiles.forEach(file => {
      if (file.type.startsWith('image/') || file.type.startsWith('video/')) {
        const reader = new FileReader();
        reader.onload = (event) => {
          setCampaignMediaPreviews(prev => [...prev, event.target?.result as string]);
        };
        reader.readAsDataURL(file);
      } else {
        setCampaignMediaPreviews(prev => [...prev, 'document']);
      }
    });

    setCampaignMediaFiles(prev => [...prev, ...validFiles]);
  };

  const removeCampaignMedia = (index: number) => {
    setCampaignMediaFiles(prev => prev.filter((_, i) => i !== index));
    setCampaignMediaPreviews(prev => prev.filter((_, i) => i !== index));
  };

  const clearCampaignMedia = () => {
    setCampaignMediaFiles([]);
    setCampaignMediaPreviews([]);
    if (campaignMediaInputRef.current) {
      campaignMediaInputRef.current.value = '';
    }
  };

  // Get selected template details
  const getSelectedTemplate = () => {
    return templates.find(t => t.id === newCampaign.templateId);
  };

  // Handle create campaign
  const handleCreateCampaign = async () => {
    if (!newCampaign.name || !newCampaign.sessionId) return;
    if (!newCampaign.templateId && !newCampaign.useCustomMessage) return;
    if (newCampaign.recipientMode === 'select' && newCampaign.selectedContactIds.length === 0) {
      alert('Veuillez sélectionner au moins un contact');
      return;
    }

    setCreatingCampaign(true);
    try {
      // If we have media files, use FormData
      if (campaignMediaFiles.length > 0) {
        const formData = new FormData();
        formData.append('name', newCampaign.name);
        if (newCampaign.description) formData.append('description', newCampaign.description);
        formData.append('sessionId', newCampaign.sessionId);
        if (!newCampaign.useCustomMessage && newCampaign.templateId) {
          formData.append('templateId', newCampaign.templateId);
        }
        if (newCampaign.useCustomMessage) {
          formData.append('messageContent', JSON.stringify({
            type: newCampaign.customMessage.type,
            text: newCampaign.customMessage.content,
          }));
        }
        if (newCampaign.recipientMode === 'filter') {
          formData.append('contactFilter', JSON.stringify({
            tags: newCampaign.contactFilter.tags.length > 0 ? newCampaign.contactFilter.tags : undefined,
            isValidWhatsApp: newCampaign.contactFilter.isValidWhatsApp,
          }));
        }
        if (newCampaign.recipientMode === 'select') {
          formData.append('contactIds', JSON.stringify(newCampaign.selectedContactIds));
        }
        if (newCampaign.scheduleLater && newCampaign.scheduledAt) {
          formData.append('scheduledAt', new Date(newCampaign.scheduledAt).toISOString());
        }
        formData.append('recurrenceType', newCampaign.recurrenceType);
        formData.append('delayBetweenMessages', String(newCampaign.delayBetweenMessages));

        // Append media files
        campaignMediaFiles.forEach((file) => {
          formData.append('mediaFiles', file);
        });

        const response = await api.createBroadcastCampaignWithMedia(formData);
        if (response.success) {
          analytics.track('broadcast_created', { name: newCampaign.name, hasMedia: true });
          resetCampaignForm();
          await fetchCampaigns();
        }
      } else {
        // No media files, use JSON
        const response = await api.createBroadcastCampaign({
          name: newCampaign.name,
          description: newCampaign.description || undefined,
          sessionId: newCampaign.sessionId,
          templateId: !newCampaign.useCustomMessage ? newCampaign.templateId : undefined,
          customMessage: newCampaign.useCustomMessage
            ? {
                type: newCampaign.customMessage.type,
                content: newCampaign.customMessage.content,
              }
            : undefined,
          contactFilter: newCampaign.recipientMode === 'filter'
            ? {
                tags: newCampaign.contactFilter.tags.length > 0 ? newCampaign.contactFilter.tags : undefined,
                isValidWhatsApp: newCampaign.contactFilter.isValidWhatsApp,
              }
            : undefined,
          contactIds: newCampaign.recipientMode === 'select'
            ? newCampaign.selectedContactIds
            : undefined,
          scheduledAt: newCampaign.scheduleLater && newCampaign.scheduledAt
            ? new Date(newCampaign.scheduledAt).toISOString()
            : undefined,
          recurrenceType: newCampaign.recurrenceType as any,
          delayBetweenMessages: newCampaign.delayBetweenMessages,
        });

        if (response.success) {
          analytics.track('broadcast_created', { name: newCampaign.name, hasMedia: false });
          resetCampaignForm();
          await fetchCampaigns();
        }
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to create campaign:', error);
      }
    } finally {
      setCreatingCampaign(false);
    }
  };

  // Reset campaign form
  const resetCampaignForm = () => {
    setShowCreateCampaignModal(false);
    setNewCampaign({
      name: '',
      description: '',
      sessionId: '',
      templateId: '',
      useCustomMessage: false,
      customMessage: { type: 'text', content: '' },
      recipientMode: 'all',
      contactFilter: { tags: [], isValidWhatsApp: true },
      selectedContactIds: [],
      scheduleLater: false,
      scheduledAt: '',
      recurrenceType: 'none',
      delayBetweenMessages: 3000,
    });
    setAllContactsForSelection([]);
    setContactSelectionSearch('');
    clearCampaignMedia();
  };

  // Handle campaign actions (with guard against double-clicks)
  const campaignActionRef = useRef<Set<string>>(new Set());

  const handleStartCampaign = async (id: string) => {
    if (campaignActionRef.current.has(id)) return;
    campaignActionRef.current.add(id);
    try {
      await api.startBroadcastCampaign(id);
      analytics.track('broadcast_campaign_started', { campaignId: id });
      await fetchCampaigns();
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to start campaign:', error);
      }
    } finally {
      campaignActionRef.current.delete(id);
    }
  };

  const handlePauseCampaign = async (id: string) => {
    if (campaignActionRef.current.has(id)) return;
    campaignActionRef.current.add(id);
    try {
      await api.pauseBroadcastCampaign(id);
      analytics.track('broadcast_campaign_paused', { campaignId: id });
      await fetchCampaigns();
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to pause campaign:', error);
      }
    } finally {
      campaignActionRef.current.delete(id);
    }
  };

  const handleResumeCampaign = async (id: string) => {
    if (campaignActionRef.current.has(id)) return;
    campaignActionRef.current.add(id);
    try {
      await api.resumeBroadcastCampaign(id);
      analytics.track('broadcast_campaign_resumed', { campaignId: id });
      await fetchCampaigns();
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to resume campaign:', error);
      }
    } finally {
      campaignActionRef.current.delete(id);
    }
  };

  const handleCancelCampaign = async (id: string) => {
    if (!confirm('Annuler cette campagne ? Les messages en attente ne seront pas envoyés.')) return;
    if (campaignActionRef.current.has(id)) return;
    campaignActionRef.current.add(id);
    try {
      await api.cancelBroadcastCampaign(id);
      analytics.track('broadcast_campaign_cancelled', { campaignId: id });
      await fetchCampaigns();
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to cancel campaign:', error);
      }
    } finally {
      campaignActionRef.current.delete(id);
    }
  };

  const handleDeleteCampaign = async (id: string) => {
    if (!confirm('Supprimer cette campagne ?')) return;
    try {
      await api.deleteBroadcastCampaign(id);
      analytics.track('broadcast_campaign_deleted', { campaignId: id });
      await fetchCampaigns();
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to delete campaign:', error);
      }
    }
  };

  // Campaign messages modal
  const [showCampaignMessagesModal, setShowCampaignMessagesModal] = useState(false);
  const [campaignMessages, setCampaignMessages] = useState<any[]>([]);
  const [campaignMessagesTotal, setCampaignMessagesTotal] = useState(0);
  const [campaignMessagesPage, setCampaignMessagesPage] = useState(1);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('');
  const [loadingMessages, setLoadingMessages] = useState(false);

  const handleViewCampaignMessages = async (campaignId: string, page = 1) => {
    setSelectedCampaignId(campaignId);
    setLoadingMessages(true);
    setShowCampaignMessagesModal(true);
    setCampaignMessagesPage(page);
    try {
      const response = await api.getBroadcastCampaignMessages(campaignId, { page, limit: 50 });
      const responseData = response.data?.data || response.data;
      if (response.success) {
        setCampaignMessages(responseData?.data || responseData || []);
        setCampaignMessagesTotal(responseData?.total || 0);
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to fetch campaign messages:', error);
      }
    } finally {
      setLoadingMessages(false);
    }
  };

  // Campaign stats modal
  const [showCampaignStatsModal, setShowCampaignStatsModal] = useState(false);
  const [campaignStatsDetail, setCampaignStatsDetail] = useState<any>(null);
  const [loadingStats, setLoadingStats] = useState(false);

  const handleViewCampaignStats = async (campaignId: string) => {
    setLoadingStats(true);
    setShowCampaignStatsModal(true);
    try {
      const response = await api.getBroadcastCampaignStats(campaignId);
      const statsData = response.data?.data || response.data;
      if (response.success) {
        setCampaignStatsDetail(statsData);
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to fetch campaign stats:', error);
      }
    } finally {
      setLoadingStats(false);
    }
  };

  // Edit contact modal
  const [showEditContactModal, setShowEditContactModal] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [editContactData, setEditContactData] = useState({ name: '', email: '', company: '', tags: [] as string[] });
  const [editContactTagInput, setEditContactTagInput] = useState('');
  const [savingContact, setSavingContact] = useState(false);

  const handleEditContact = (contact: Contact) => {
    setEditingContact(contact);
    setEditContactData({
      name: contact.name,
      email: contact.email || '',
      company: contact.company || '',
      tags: contact.tags || [],
    });
    setShowEditContactModal(true);
  };

  const handleSaveEditContact = async () => {
    if (!editingContact) return;
    setSavingContact(true);
    try {
      await api.updateBroadcastContact(editingContact.id, editContactData);
      setShowEditContactModal(false);
      setEditingContact(null);
      await fetchContacts();
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to update contact:', error);
      }
    } finally {
      setSavingContact(false);
    }
  };

  // Export contacts
  const handleExportContacts = async (format: 'csv' | 'json' | 'xlsx' = 'csv') => {
    try {
      const response = await api.exportBroadcastContacts({ format });
      if (response.success && response.data) {
        // Create download link
        const blob = new Blob([typeof response.data === 'string' ? response.data : JSON.stringify(response.data)], {
          type: format === 'csv' ? 'text/csv' : format === 'json' ? 'application/json' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `contacts.${format}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to export contacts:', error);
      }
    }
  };

  // Bulk tags
  const [showBulkTagsModal, setShowBulkTagsModal] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [bulkTags, setBulkTags] = useState<string[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [savingBulkTags, setSavingBulkTags] = useState(false);

  const handleBulkAddTags = async () => {
    if (selectedContactIds.length === 0 || bulkTags.length === 0) return;
    setSavingBulkTags(true);
    try {
      await api.addTagsToBroadcastContacts(selectedContactIds, bulkTags);
      setShowBulkTagsModal(false);
      setBulkTags([]);
      setSelectedContactIds([]);
      await fetchContacts();
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to add tags:', error);
      }
    } finally {
      setSavingBulkTags(false);
    }
  };

  const handleDeleteContact = async (id: string) => {
    if (!confirm('Supprimer ce contact ?')) return;
    try {
      await api.deleteBroadcastContact(id);
      await fetchContacts();
      await fetchContactStats();
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to delete contact:', error);
      }
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    if (!confirm('Supprimer ce template ?')) return;
    try {
      await api.deleteBroadcastTemplate(id);
      await fetchTemplates();
    } catch (error) {
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to delete template:', error);
      }
    }
  };

  // File drag & drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      setImportFile(files[0]);
    }
  };

  const tabs = [
    { id: 'contacts' as TabType, name: 'Contacts', icon: Users, count: contacts.length },
    { id: 'templates' as TabType, name: 'Templates', icon: FileText, count: templates.length },
    { id: 'campaigns' as TabType, name: 'Campagnes', icon: Send, count: campaigns.length },
  ];

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed':
        return 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400';
      case 'running':
        return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400';
      case 'scheduled':
        return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400';
      case 'paused':
        return 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400';
      case 'failed':
        return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400';
      case 'draft':
        return 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-400';
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'text':
        return 'bg-blue-100 text-blue-800';
      case 'image':
        return 'bg-purple-100 text-purple-800';
      case 'video':
        return 'bg-pink-100 text-pink-800';
      case 'document':
        return 'bg-orange-100 text-orange-800';
      case 'location':
        return 'bg-green-100 text-green-800';
      case 'contact':
        return 'bg-cyan-100 text-cyan-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  // Extract variables from content
  const extractVariables = (content: string): string[] => {
    const matches = content.match(/\{([^}]+)\}/g);
    return matches ? Array.from(new Set(matches.map((m) => m.slice(1, -1)))) : [];
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Radio className="w-7 h-7 text-green-600" />
            Broadcast
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">
            Envoyez des messages WhatsApp en masse
          </p>
        </div>
        <div className="flex items-center gap-3">
          {activeTab === 'contacts' && (
            <>
              <button
                onClick={() => handleExportContacts('csv')}
                className="flex items-center gap-2 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                title="Exporter les contacts"
              >
                <Download className="w-4 h-4" />
                Exporter
              </button>
              {selectedContactIds.length > 0 && (
                <button
                  onClick={() => setShowBulkTagsModal(true)}
                  className="flex items-center gap-2 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                >
                  <Tag className="w-4 h-4" />
                  Tags ({selectedContactIds.length})
                </button>
              )}
              <button
                onClick={() => setShowImportModal(true)}
                className="flex items-center gap-2 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                <Upload className="w-4 h-4" />
                Importer
              </button>
              <button
                onClick={() => setShowAddContactModal(true)}
                className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Ajouter Contact
              </button>
            </>
          )}
          {activeTab === 'templates' && (
            <button
              onClick={() => setShowCreateTemplateModal(true)}
              className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Nouveau Template
            </button>
          )}
          {activeTab === 'campaigns' && (
            <button
              onClick={() => setShowCreateCampaignModal(true)}
              className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Nouvelle Campagne
            </button>
          )}
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-white dark:bg-gray-800 rounded-xl p-4 border border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
              <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <p className="text-sm text-gray-500 dark:text-gray-400">Contacts</p>
              <p className="text-xl font-bold text-gray-900 dark:text-white">
                {contactStats.total} / {contactStats.limit !== undefined ? contactStats.limit : '...'}
              </p>
            </div>
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-xl p-4 border border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
              <FileText className="w-5 h-5 text-purple-600 dark:text-purple-400" />
            </div>
            <div>
              <p className="text-sm text-gray-500 dark:text-gray-400">Templates</p>
              <p className="text-xl font-bold text-gray-900 dark:text-white">{templates.length}</p>
            </div>
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-xl p-4 border border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-green-100 dark:bg-green-900/30 rounded-lg">
              <Send className="w-5 h-5 text-green-600 dark:text-green-400" />
            </div>
            <div>
              <p className="text-sm text-gray-500 dark:text-gray-400">Campagnes / mois</p>
              <p className="text-xl font-bold text-gray-900 dark:text-white">
                {campaigns.length} / {campaignLimits?.campaignsPerMonth ?? '...'}
              </p>
            </div>
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-xl p-4 border border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-orange-100 dark:bg-orange-900/30 rounded-lg">
              <CheckCircle className="w-5 h-5 text-orange-600 dark:text-orange-400" />
            </div>
            <div>
              <p className="text-sm text-gray-500 dark:text-gray-400">Messages / jour</p>
              <p className="text-xl font-bold text-gray-900 dark:text-white">
                {dailyStats?.messagesSentToday ?? 0} / {dailyStats?.messagesLimit ?? campaignLimits?.messagesPerDay ?? '...'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200 dark:border-gray-700 mb-6">
        <nav className="flex gap-4">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-3 border-b-2 transition-colors ${
                activeTab === tab.id
                  ? 'border-green-600 text-green-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              <tab.icon className="w-4 h-4" />
              {tab.name}
              <span className="ml-1 px-2 py-0.5 text-xs rounded-full bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                {tab.count}
              </span>
            </button>
          ))}
        </nav>
      </div>

      {/* Search Bar */}
      <div className="flex items-center gap-4 mb-6">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder={`Rechercher ${activeTab}...`}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-green-500 focus:border-transparent"
          />
        </div>
        <button className="flex items-center gap-2 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
          <Filter className="w-4 h-4" />
          Filtrer
        </button>
        {activeTab === 'contacts' && (
          <div className="flex items-center gap-2">
            <select
              value={bulkValidationSessionId}
              onChange={(e) => setBulkValidationSessionId(e.target.value)}
              className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm"
            >
              <option value="">Session WhatsApp...</option>
              {sessions.map(session => (
                <option key={session.id} value={session.id}>
                  {session.name || session.phoneNumber || 'Session'}
                </option>
              ))}
            </select>
            <button
              onClick={handleBulkValidation}
              disabled={bulkValidating || !bulkValidationSessionId}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {bulkValidating ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle className="w-4 h-4" />
              )}
              Valider WhatsApp
            </button>
          </div>
        )}
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <RefreshCw className="w-8 h-8 text-green-600 animate-spin" />
        </div>
      ) : (
        <>
          {/* Contacts Tab */}
          {activeTab === 'contacts' && (
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
              {contacts.length === 0 ? (
                <div className="text-center py-12">
                  <Users className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                  <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
                    Aucun contact
                  </h3>
                  <p className="text-gray-500 dark:text-gray-400 mb-4">
                    Importez vos contacts pour commencer
                  </p>
                  <button
                    onClick={() => setShowImportModal(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                  >
                    <Upload className="w-4 h-4" />
                    Importer des contacts
                  </button>
                </div>
              ) : (
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-gray-900/50">
                    <tr>
                      <th className="px-4 py-3 w-10">
                        <input
                          type="checkbox"
                          checked={selectedContactIds.length === contacts.length && contacts.length > 0}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedContactIds(contacts.map(c => c.id));
                            } else {
                              setSelectedContactIds([]);
                            }
                          }}
                          className="rounded border-gray-300 dark:border-gray-600"
                        />
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Contact
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Numéro
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Tags
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                        WhatsApp
                      </th>
                      <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                    {contacts.map((contact) => (
                      <tr key={contact.id} className="hover:bg-gray-50 dark:hover:bg-gray-900/30">
                        <td className="px-4 py-3 w-10">
                          <input
                            type="checkbox"
                            checked={selectedContactIds.includes(contact.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedContactIds(prev => [...prev, contact.id]);
                              } else {
                                setSelectedContactIds(prev => prev.filter(id => id !== contact.id));
                              }
                            }}
                            className="rounded border-gray-300 dark:border-gray-600"
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                              <span className="text-green-700 dark:text-green-400 font-medium">
                                {contact.name.charAt(0).toUpperCase()}
                              </span>
                            </div>
                            <div>
                              <p className="font-medium text-gray-900 dark:text-white">{contact.name}</p>
                              {contact.company && (
                                <p className="text-sm text-gray-500 dark:text-gray-400">{contact.company}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-gray-900 dark:text-white">{contact.phoneNumber}</p>
                          {contact.email && (
                            <p className="text-sm text-gray-500 dark:text-gray-400">{contact.email}</p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {contact.tags?.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="px-2 py-0.5 text-xs rounded-full bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {contact.isValidWhatsApp === true && (
                            <span className="flex items-center gap-1 text-green-600">
                              <CheckCircle className="w-4 h-4" />
                              Vérifié
                            </span>
                          )}
                          {contact.isValidWhatsApp === false && (
                            <span className="flex items-center gap-1 text-red-600">
                              <XCircle className="w-4 h-4" />
                              Non valide
                            </span>
                          )}
                          {(contact.isValidWhatsApp === null || contact.isValidWhatsApp === undefined) && (
                            <span className="flex items-center gap-1 text-gray-400">
                              <Clock className="w-4 h-4" />
                              Non vérifié
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => handleEditContact(contact)}
                              className="p-1 hover:bg-blue-100 dark:hover:bg-blue-900/30 rounded text-blue-600"
                              title="Modifier"
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteContact(contact.id)}
                              className="p-1 hover:bg-red-100 dark:hover:bg-red-900/30 rounded text-red-600"
                              title="Supprimer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-gray-200 dark:border-gray-700">
                  <div className="text-sm text-gray-500 dark:text-gray-400">
                    Affichage {((currentPage - 1) * contactsPerPage) + 1} - {Math.min(currentPage * contactsPerPage, totalContacts)} sur {totalContacts} contacts
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handlePageChange(currentPage - 1)}
                      disabled={currentPage === 1}
                      className="px-3 py-1 border border-gray-300 dark:border-gray-600 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-gray-700"
                    >
                      Précédent
                    </button>
                    <div className="flex items-center gap-1">
                      {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                        let pageNum: number;
                        if (totalPages <= 5) {
                          pageNum = i + 1;
                        } else if (currentPage <= 3) {
                          pageNum = i + 1;
                        } else if (currentPage >= totalPages - 2) {
                          pageNum = totalPages - 4 + i;
                        } else {
                          pageNum = currentPage - 2 + i;
                        }
                        return (
                          <button
                            key={pageNum}
                            onClick={() => handlePageChange(pageNum)}
                            className={`px-3 py-1 rounded-lg ${
                              currentPage === pageNum
                                ? 'bg-green-600 text-white'
                                : 'border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                            }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      onClick={() => handlePageChange(currentPage + 1)}
                      disabled={currentPage === totalPages}
                      className="px-3 py-1 border border-gray-300 dark:border-gray-600 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-gray-700"
                    >
                      Suivant
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Templates Tab */}
          {activeTab === 'templates' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {templates.length === 0 ? (
                <div className="col-span-full text-center py-12 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
                  <NoTemplatesIllustration className="mb-4" />
                  <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
                    Aucun template
                  </h3>
                  <p className="text-gray-500 dark:text-gray-400 mb-4">
                    Créez des templates de messages réutilisables
                  </p>
                  <button
                    onClick={() => setShowCreateTemplateModal(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                  >
                    <Plus className="w-4 h-4" />
                    Créer un template
                  </button>
                </div>
              ) : (
                templates.map((template) => (
                  <div
                    key={template.id}
                    className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 hover:shadow-lg transition-shadow"
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-medium text-gray-900 dark:text-white">{template.name}</h3>
                          {template.isSystem && (
                            <span className="px-2 py-0.5 text-xs rounded-full bg-blue-100 text-blue-800">
                              Système
                            </span>
                          )}
                        </div>
                        {template.description && (
                          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                            {template.description}
                          </p>
                        )}
                      </div>
                      {!template.isSystem && (
                        <button
                          onClick={() => handleDeleteTemplate(template.id)}
                          className="p-1 hover:bg-red-100 dark:hover:bg-red-900/30 rounded text-red-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mb-3">
                      <span className={`px-2 py-0.5 text-xs rounded-full ${getTypeColor(template.type)}`}>
                        {template.type}
                      </span>
                      <span className="px-2 py-0.5 text-xs rounded-full bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300">
                        {template.category}
                      </span>
                    </div>
                    <div className="bg-gray-50 dark:bg-gray-900/50 rounded-lg p-3 mb-3">
                      <p className="text-sm text-gray-600 dark:text-gray-300 line-clamp-3">
                        {template.content}
                      </p>
                    </div>
                    {template.variables && template.variables.length > 0 && (
                      <div className="flex flex-wrap gap-1 mb-3">
                        {template.variables.map((variable) => (
                          <span
                            key={variable}
                            className="px-2 py-0.5 text-xs rounded bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400"
                          >
                            {`{${variable}}`}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center justify-between text-sm text-gray-500 dark:text-gray-400">
                      <span>Utilisé {template.usageCount} fois</span>
                      <button
                        onClick={() => {
                          setSelectedTemplate(template);
                          setShowPreviewModal(true);
                        }}
                        className="text-green-600 hover:text-green-700 font-medium flex items-center gap-1"
                      >
                        <Eye className="w-4 h-4" />
                        Aperçu
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Campaigns Tab */}
          {activeTab === 'campaigns' && (
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
              {campaigns.length === 0 ? (
                <div className="text-center py-12">
                  <Send className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                  <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
                    Aucune campagne
                  </h3>
                  <p className="text-gray-500 dark:text-gray-400 mb-4">
                    Créez votre première campagne de broadcast
                  </p>
                  <button
                    onClick={() => setShowCreateCampaignModal(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                  >
                    <Plus className="w-4 h-4" />
                    Créer une campagne
                  </button>
                </div>
              ) : (
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-gray-900/50">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Campagne
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Statut
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Progression
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Planifié
                      </th>
                      <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                    {campaigns.map((campaign) => (
                      <tr key={campaign.id} className="hover:bg-gray-50 dark:hover:bg-gray-900/30">
                        <td className="px-4 py-3">
                          <div>
                            <p className="font-medium text-gray-900 dark:text-white">{campaign.name}</p>
                            {campaign.description && (
                              <p className="text-sm text-gray-500 dark:text-gray-400">{campaign.description}</p>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-1 text-xs rounded-full ${getStatusColor(campaign.status)}`}>
                            {campaign.status}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="w-full max-w-xs">
                            <div className="flex justify-between text-sm mb-1">
                              <span className="text-gray-500 dark:text-gray-400">
                                {campaign.stats?.sent || 0} / {campaign.stats?.total || 0}
                              </span>
                              <span className="text-gray-900 dark:text-white font-medium">
                                {campaign.stats?.total
                                  ? Math.round(((campaign.stats?.sent || 0) / campaign.stats.total) * 100)
                                  : 0}
                                %
                              </span>
                            </div>
                            <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-green-600 rounded-full"
                                style={{
                                  width: `${
                                    campaign.stats?.total
                                      ? ((campaign.stats?.sent || 0) / campaign.stats.total) * 100
                                      : 0
                                  }%`,
                                }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {campaign.scheduledAt ? (
                            <span className="text-gray-900 dark:text-white">
                              {new Date(campaign.scheduledAt).toLocaleDateString('fr-FR', {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          ) : (
                            <span className="text-gray-500 dark:text-gray-400">-</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            {(campaign.status === 'draft' || campaign.status === 'scheduled') && (
                              <button
                                onClick={() => handleStartCampaign(campaign.id)}
                                className="p-1 hover:bg-green-100 dark:hover:bg-green-900/30 rounded text-green-600"
                                title="Démarrer"
                              >
                                <Play className="w-4 h-4" />
                              </button>
                            )}
                            {campaign.status === 'running' && (
                              <button
                                onClick={() => handlePauseCampaign(campaign.id)}
                                className="p-1 hover:bg-orange-100 dark:hover:bg-orange-900/30 rounded text-orange-600"
                                title="Pause"
                              >
                                <Pause className="w-4 h-4" />
                              </button>
                            )}
                            {campaign.status === 'paused' && (
                              <button
                                onClick={() => handleResumeCampaign(campaign.id)}
                                className="p-1 hover:bg-green-100 dark:hover:bg-green-900/30 rounded text-green-600"
                                title="Reprendre"
                              >
                                <Play className="w-4 h-4" />
                              </button>
                            )}
                            {(campaign.status === 'running' || campaign.status === 'paused' || campaign.status === 'scheduled') && (
                              <button
                                onClick={() => handleCancelCampaign(campaign.id)}
                                className="p-1 hover:bg-red-100 dark:hover:bg-red-900/30 rounded text-red-600"
                                title="Annuler"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              onClick={() => handleViewCampaignMessages(campaign.id)}
                              className="p-1 hover:bg-blue-100 dark:hover:bg-blue-900/30 rounded text-blue-600"
                              title="Voir les messages"
                            >
                              <MessageSquare className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleViewCampaignStats(campaign.id)}
                              className="p-1 hover:bg-purple-100 dark:hover:bg-purple-900/30 rounded text-purple-600"
                              title="Statistiques"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            {campaign.status !== 'running' && (
                              <button
                                onClick={() => handleDeleteCampaign(campaign.id)}
                                className="p-1 hover:bg-red-100 dark:hover:bg-red-900/30 rounded text-red-500"
                                title="Supprimer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </>
      )}

      {/* Validation Progress Modal */}
      {showValidationModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-md">
            <div className="text-center">
              {validationProgress.status !== 'completed' ? (
                <div className="w-16 h-16 mx-auto mb-4 relative">
                  <div className="absolute inset-0 rounded-full border-4 border-green-200 dark:border-green-900"></div>
                  <div className="absolute inset-0 rounded-full border-4 border-green-600 border-t-transparent animate-spin"></div>
                </div>
              ) : (
                <div className="w-16 h-16 mx-auto mb-4 bg-green-100 dark:bg-green-900/30 rounded-full flex items-center justify-center">
                  <CheckCircle className="w-10 h-10 text-green-600" />
                </div>
              )}
              <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-2">
                {validationProgress.status === 'completed' ? 'Validation terminée!' : 'Validation WhatsApp en cours'}
              </h2>

              {validationProgress.total > 0 && (
                <div className="bg-gray-100 dark:bg-gray-700 rounded-lg p-4 mb-4">
                  {/* Progress bar */}
                  <div className="w-full bg-gray-200 dark:bg-gray-600 rounded-full h-3 mb-3">
                    <div
                      className="bg-green-600 h-3 rounded-full transition-all duration-300"
                      style={{ width: `${(validationProgress.validated / validationProgress.total) * 100}%` }}
                    ></div>
                  </div>

                  {/* Progress numbers */}
                  <div className="text-2xl font-bold text-green-600 dark:text-green-400">
                    {validationProgress.validated} / {validationProgress.total}
                  </div>
                  <div className="text-sm text-gray-500 dark:text-gray-400 mb-3">
                    contacts vérifiés
                  </div>

                  {/* Stats */}
                  <div className="flex justify-center gap-6 text-sm">
                    <div className="text-center">
                      <div className="font-bold text-green-600">{validationProgress.valid}</div>
                      <div className="text-gray-500 dark:text-gray-400">Valides</div>
                    </div>
                    <div className="text-center">
                      <div className="font-bold text-red-600">{validationProgress.invalid}</div>
                      <div className="text-gray-500 dark:text-gray-400">Invalides</div>
                    </div>
                  </div>

                  {validationProgress.status !== 'completed' && (
                    <div className="text-xs text-gray-400 dark:text-gray-500 mt-3">
                      Temps restant: ~{Math.ceil((validationProgress.total - validationProgress.validated) * 0.5 / 60)} minutes
                    </div>
                  )}
                </div>
              )}

              <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                {validationProgress.status === 'completed'
                  ? 'Tous les contacts ont été vérifiés.'
                  : 'La validation se poursuit en arrière-plan. Vous pouvez fermer cette fenêtre.'}
              </p>
              <button
                onClick={() => {
                  setShowValidationModal(false);
                  if (validationProgress.status === 'completed') {
                    fetchContacts();
                    fetchContactStats();
                  }
                }}
                className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                Importer des contacts
              </h2>
              <button
                onClick={() => {
                  setShowImportModal(false);
                  setImportFile(null);
                  setImportResult(null);
                }}
                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {importResult ? (
              <div className="space-y-4">
                {importResult.error ? (
                  <div className="p-4 bg-red-50 dark:bg-red-900/20 rounded-lg border border-red-200 dark:border-red-800">
                    <div className="flex items-center gap-2 text-red-700 dark:text-red-400">
                      <AlertCircle className="w-5 h-5" />
                      <span>Erreur: {importResult.error}</span>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 bg-green-50 dark:bg-green-900/20 rounded-lg border border-green-200 dark:border-green-800">
                    <div className="flex items-center gap-2 text-green-700 dark:text-green-400 mb-2">
                      <CheckCircle className="w-5 h-5" />
                      <span className="font-medium">Import réussi!</span>
                    </div>
                    <div className="text-sm text-green-600 dark:text-green-400 space-y-1">
                      <p>Total traités: {importResult.totalProcessed || 0}</p>
                      <p>Créés: {importResult.created || 0}</p>
                      <p>Mis à jour: {importResult.updated || 0}</p>
                      <p>Ignorés: {importResult.skipped || 0}</p>
                      {importResult.errors?.length > 0 && (
                        <p className="text-red-600">Erreurs: {importResult.errors.length}</p>
                      )}
                    </div>
                  </div>
                )}
                <button
                  onClick={() => {
                    setShowImportModal(false);
                    setImportFile(null);
                    setImportResult(null);
                  }}
                  className="w-full px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                >
                  Fermer
                </button>
              </div>
            ) : (
              <>
                <div
                  className={`border-2 border-dashed rounded-lg p-8 text-center mb-4 transition-colors ${
                    importFile
                      ? 'border-green-500 bg-green-50 dark:bg-green-900/20'
                      : 'border-gray-300 dark:border-gray-600 hover:border-green-500'
                  }`}
                  onDragOver={handleDragOver}
                  onDrop={handleDrop}
                >
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                    accept=".csv,.xlsx,.xls,.json"
                    className="hidden"
                  />
                  {importFile ? (
                    <div>
                      <CheckCircle className="w-12 h-12 text-green-600 mx-auto mb-4" />
                      <p className="text-gray-900 dark:text-white font-medium">{importFile.name}</p>
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        {(importFile.size / 1024).toFixed(1)} KB
                      </p>
                      <button
                        onClick={() => setImportFile(null)}
                        className="mt-2 text-red-600 hover:text-red-700 text-sm"
                      >
                        Supprimer
                      </button>
                    </div>
                  ) : (
                    <>
                      <Upload className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                      <p className="text-gray-600 dark:text-gray-300 mb-2">
                        Glissez-déposez votre fichier ici
                      </p>
                      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                        Formats supportés: CSV, Excel, JSON
                      </p>
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                      >
                        Parcourir
                      </button>
                    </>
                  )}
                </div>

                <div className="space-y-4 mb-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Tags à appliquer
                    </label>
                    <div className="flex gap-2 mb-2 flex-wrap">
                      {importTags.map((tag) => (
                        <span
                          key={tag}
                          className="px-2 py-1 text-sm bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full flex items-center gap-1"
                        >
                          {tag}
                          <button
                            onClick={() => setImportTags(importTags.filter((t) => t !== tag))}
                            className="hover:text-red-600"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={importTagInput}
                        onChange={(e) => setImportTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (isEnterKey(e) && importTagInput.trim()) {
                            setImportTags([...importTags, importTagInput.trim()]);
                            setImportTagInput('');
                          }
                        }}
                        placeholder="Ajouter un tag..."
                        className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                      />
                      <button
                        onClick={() => {
                          if (importTagInput.trim()) {
                            setImportTags([...importTags, importTagInput.trim()]);
                            setImportTagInput('');
                          }
                        }}
                        className="px-3 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={skipDuplicates}
                      onChange={(e) => setSkipDuplicates(e.target.checked)}
                      className="rounded border-gray-300 dark:border-gray-600 text-green-600 focus:ring-green-500"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      Ignorer les doublons (numéros existants)
                    </span>
                  </label>

                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={validateWhatsApp}
                      onChange={(e) => setValidateWhatsApp(e.target.checked)}
                      className="rounded border-gray-300 dark:border-gray-600 text-green-600 focus:ring-green-500"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      Valider les numéros WhatsApp après import
                    </span>
                  </label>

                  {validateWhatsApp && (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                        Session WhatsApp pour validation
                      </label>
                      <select
                        value={importSessionId}
                        onChange={(e) => setImportSessionId(e.target.value)}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                      >
                        <option value="">Sélectionner une session</option>
                        {sessions.map((session) => (
                          <option key={session.id} value={session.id}>
                            {session.name} ({session.phoneNumber || 'Non connecté'})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-3">
                  <button
                    onClick={() => {
                      setShowImportModal(false);
                      setImportFile(null);
                    }}
                    className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    Annuler
                  </button>
                  <button
                    onClick={handleImport}
                    disabled={!importFile || importing}
                    className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                  >
                    {importing && <RefreshCw className="w-4 h-4 animate-spin" />}
                    Importer
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Add Contact Modal */}
      {showAddContactModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-md">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                Ajouter un contact
              </h2>
              <button
                onClick={() => setShowAddContactModal(false)}
                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Numéro de téléphone *
                </label>
                <input
                  type="tel"
                  value={newContact.phoneNumber}
                  onChange={(e) => setNewContact({ ...newContact, phoneNumber: e.target.value })}
                  placeholder="+237612345678"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Nom *
                </label>
                <input
                  type="text"
                  value={newContact.name}
                  onChange={(e) => setNewContact({ ...newContact, name: e.target.value })}
                  placeholder="Jean Dupont"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={newContact.email}
                  onChange={(e) => setNewContact({ ...newContact, email: e.target.value })}
                  placeholder="jean@example.com"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Entreprise
                </label>
                <input
                  type="text"
                  value={newContact.company}
                  onChange={(e) => setNewContact({ ...newContact, company: e.target.value })}
                  placeholder="Acme Inc"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Tags
                </label>
                <div className="flex gap-2 mb-2 flex-wrap">
                  {newContact.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-1 text-sm bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full flex items-center gap-1"
                    >
                      {tag}
                      <button
                        onClick={() =>
                          setNewContact({
                            ...newContact,
                            tags: newContact.tags.filter((t) => t !== tag),
                          })
                        }
                        className="hover:text-red-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={addContactTagInput}
                    onChange={(e) => setAddContactTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (isEnterKey(e) && addContactTagInput.trim()) {
                        setNewContact({
                          ...newContact,
                          tags: [...newContact.tags, addContactTagInput.trim()],
                        });
                        setAddContactTagInput('');
                      }
                    }}
                    placeholder="Ajouter un tag..."
                    className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  />
                  <button
                    onClick={() => {
                      if (addContactTagInput.trim()) {
                        setNewContact({
                          ...newContact,
                          tags: [...newContact.tags, addContactTagInput.trim()],
                        });
                        setAddContactTagInput('');
                      }
                    }}
                    className="px-3 py-2 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowAddContactModal(false)}
                className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Annuler
              </button>
              <button
                onClick={handleAddContact}
                disabled={!newContact.phoneNumber || !newContact.name || addingContact}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {addingContact && <RefreshCw className="w-4 h-4 animate-spin" />}
                Ajouter
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Template Modal */}
      {showCreateTemplateModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                Nouveau template
              </h2>
              <button
                onClick={() => setShowCreateTemplateModal(false)}
                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Nom du template *
                </label>
                <input
                  type="text"
                  value={newTemplate.name}
                  onChange={(e) => setNewTemplate({ ...newTemplate, name: e.target.value })}
                  placeholder="Ex: Bienvenue client"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={newTemplate.description}
                  onChange={(e) => setNewTemplate({ ...newTemplate, description: e.target.value })}
                  placeholder="Description du template..."
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Type *
                  </label>
                  <select
                    value={newTemplate.type}
                    onChange={(e) => setNewTemplate({ ...newTemplate, type: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    {templateTypes.map((type) => (
                      <option key={type.value} value={type.value}>
                        {type.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Catégorie *
                  </label>
                  <select
                    value={newTemplate.category}
                    onChange={(e) => setNewTemplate({ ...newTemplate, category: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    {templateCategories.map((cat) => (
                      <option key={cat.value} value={cat.value}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Contenu du message *
                </label>
                <textarea
                  value={newTemplate.content}
                  onChange={(e) => setNewTemplate({ ...newTemplate, content: e.target.value })}
                  placeholder="Bonjour {nom}, bienvenue chez {entreprise}!"
                  rows={4}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white resize-none"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Utilisez {'{variable}'} pour les variables dynamiques
                </p>
              </div>

              {extractVariables(newTemplate.content).length > 0 && (
                <div className="p-3 bg-gray-50 dark:bg-gray-900/50 rounded-lg">
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Variables détectées:
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {extractVariables(newTemplate.content).map((variable) => (
                      <span
                        key={variable}
                        className="px-2 py-0.5 text-xs rounded bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400"
                      >
                        {`{${variable}}`}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {newTemplate.type !== 'text' && newTemplate.type !== 'location' && newTemplate.type !== 'contact' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Média
                    </label>

                    {/* File upload option */}
                    <input
                      ref={templateMediaInputRef}
                      type="file"
                      accept={newTemplate.type === 'image' ? 'image/*' : newTemplate.type === 'video' ? 'video/*' : '*'}
                      onChange={handleTemplateMediaSelect}
                      className="hidden"
                    />

                    {!templateMediaFile && !newTemplate.mediaUrl && (
                      <button
                        type="button"
                        onClick={() => templateMediaInputRef.current?.click()}
                        className="w-full py-4 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg hover:border-green-500 dark:hover:border-green-500 transition-colors flex flex-col items-center gap-2 text-gray-500 dark:text-gray-400"
                      >
                        <Upload className="w-6 h-6" />
                        <span className="text-sm">Cliquez pour uploader un fichier</span>
                      </button>
                    )}

                    {/* Show file preview */}
                    {templateMediaFile && (
                      <div className="relative border border-gray-300 dark:border-gray-600 rounded-lg p-3">
                        <div className="flex items-center gap-3">
                          {templateMediaPreview ? (
                            <img src={templateMediaPreview} alt="Preview" className="w-16 h-16 object-cover rounded" />
                          ) : (
                            <div className="w-16 h-16 bg-gray-100 dark:bg-gray-700 rounded flex items-center justify-center">
                              <File className="w-8 h-8 text-gray-400" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{templateMediaFile.name}</p>
                            <p className="text-xs text-gray-500">{(templateMediaFile.size / 1024 / 1024).toFixed(2)} MB</p>
                          </div>
                          <button
                            type="button"
                            onClick={clearTemplateMedia}
                            className="p-1 hover:bg-red-100 dark:hover:bg-red-900/30 rounded text-red-500"
                          >
                            <X className="w-5 h-5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Show URL input if no file */}
                    {!templateMediaFile && (
                      <div className="mt-3">
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Ou entrez une URL:</p>
                        <input
                          type="url"
                          value={newTemplate.mediaUrl}
                          onChange={(e) => setNewTemplate({ ...newTemplate, mediaUrl: e.target.value })}
                          placeholder="https://example.com/image.jpg"
                          className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm"
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Légende (caption)
                    </label>
                    <textarea
                      value={newTemplate.caption}
                      onChange={(e) => setNewTemplate({ ...newTemplate, caption: e.target.value })}
                      placeholder="Description de l'image..."
                      rows={2}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white resize-none"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowCreateTemplateModal(false)}
                className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Annuler
              </button>
              <button
                onClick={handleCreateTemplate}
                disabled={!newTemplate.name || !newTemplate.content || creatingTemplate}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {creatingTemplate && <RefreshCw className="w-4 h-4 animate-spin" />}
                Créer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Campaign Modal */}
      {showCreateCampaignModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                Nouvelle campagne
              </h2>
              <button
                onClick={() => setShowCreateCampaignModal(false)}
                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-6">
              {/* Basic Info */}
              <div className="space-y-4">
                <h3 className="font-medium text-gray-900 dark:text-white">Informations de base</h3>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Nom de la campagne *
                  </label>
                  <input
                    type="text"
                    value={newCampaign.name}
                    onChange={(e) => setNewCampaign({ ...newCampaign, name: e.target.value })}
                    placeholder="Ex: Promotion Noël 2024"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Description
                  </label>
                  <input
                    type="text"
                    value={newCampaign.description}
                    onChange={(e) => setNewCampaign({ ...newCampaign, description: e.target.value })}
                    placeholder="Description de la campagne..."
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Session WhatsApp *
                  </label>
                  <select
                    value={newCampaign.sessionId}
                    onChange={(e) => setNewCampaign({ ...newCampaign, sessionId: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    <option value="">Sélectionner une session</option>
                    {sessions.map((session) => (
                      <option key={session.id} value={session.id}>
                        {session.name} ({session.phoneNumber || 'Non connecté'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Message */}
              <div className="space-y-4 border-t border-gray-200 dark:border-gray-700 pt-6">
                <h3 className="font-medium text-gray-900 dark:text-white">Message</h3>

                <div className="flex gap-4">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={!newCampaign.useCustomMessage}
                      onChange={() => setNewCampaign({ ...newCampaign, useCustomMessage: false })}
                      className="text-green-600 focus:ring-green-500"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      Utiliser un template
                    </span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={newCampaign.useCustomMessage}
                      onChange={() => setNewCampaign({ ...newCampaign, useCustomMessage: true })}
                      className="text-green-600 focus:ring-green-500"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      Message personnalisé
                    </span>
                  </label>
                </div>

                {!newCampaign.useCustomMessage ? (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Template *
                    </label>
                    <select
                      value={newCampaign.templateId}
                      onChange={(e) => {
                        setNewCampaign({ ...newCampaign, templateId: e.target.value });
                        clearCampaignMedia();
                      }}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                    >
                      <option value="">Sélectionner un template</option>
                      {templates.map((template) => (
                        <option key={template.id} value={template.id}>
                          {template.name} ({template.type})
                        </option>
                      ))}
                    </select>

                    {/* Media upload for image/document templates */}
                    {getSelectedTemplate() && ['image', 'document', 'video'].includes(getSelectedTemplate()?.type || '') && (
                      <div className="mt-4 p-4 border border-dashed border-gray-300 dark:border-gray-600 rounded-lg">
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300">
                            {getSelectedTemplate()?.type === 'image' ? 'Images' : 'Fichiers'} pour cette campagne
                            <span className="text-gray-500 text-xs ml-2">(max 10)</span>
                          </h4>
                          {campaignMediaFiles.length > 0 && (
                            <button
                              type="button"
                              onClick={clearCampaignMedia}
                              className="text-xs text-red-500 hover:text-red-700"
                            >
                              Tout supprimer
                            </button>
                          )}
                        </div>

                        <input
                          ref={campaignMediaInputRef}
                          type="file"
                          multiple
                          accept={getSelectedTemplate()?.type === 'image' ? 'image/*' : getSelectedTemplate()?.type === 'video' ? 'video/*' : 'image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx'}
                          onChange={handleCampaignMediaSelect}
                          className="hidden"
                        />

                        {campaignMediaFiles.length < 10 && (
                          <button
                            type="button"
                            onClick={() => campaignMediaInputRef.current?.click()}
                            className="w-full py-3 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg hover:border-green-500 hover:bg-green-50 dark:hover:bg-green-900/20 transition-colors flex items-center justify-center gap-2 text-gray-500 hover:text-green-600"
                          >
                            <Upload className="w-5 h-5" />
                            <span>Cliquez pour ajouter des {getSelectedTemplate()?.type === 'image' ? 'images' : getSelectedTemplate()?.type === 'video' ? 'vidéos' : 'fichiers'}</span>
                          </button>
                        )}

                        {/* File previews */}
                        {campaignMediaFiles.length > 0 && (
                          <div className="mt-3 grid grid-cols-5 gap-2">
                            {campaignMediaFiles.map((file, index) => (
                              <div key={index} className="relative group">
                                {file.type.startsWith('image/') ? (
                                  <div className="aspect-square rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-700">
                                    {campaignMediaPreviews[index] && (
                                      <img
                                        src={campaignMediaPreviews[index]}
                                        alt={file.name}
                                        className="w-full h-full object-cover"
                                      />
                                    )}
                                  </div>
                                ) : file.type.startsWith('video/') ? (
                                  <div className="aspect-square rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-700 relative">
                                    <video
                                      src={campaignMediaPreviews[index]}
                                      className="w-full h-full object-cover"
                                    />
                                    <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                                      <svg className="w-8 h-8 text-white" fill="currentColor" viewBox="0 0 24 24">
                                        <path d="M8 5v14l11-7z"/>
                                      </svg>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="aspect-square rounded-lg bg-gray-100 dark:bg-gray-700 flex items-center justify-center">
                                    <File className="w-8 h-8 text-gray-400" />
                                  </div>
                                )}
                                <button
                                  type="button"
                                  onClick={() => removeCampaignMedia(index)}
                                  className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                                <p className="text-xs text-gray-500 truncate mt-1">{file.name}</p>
                              </div>
                            ))}
                          </div>
                        )}

                        <p className="text-xs text-gray-500 mt-2">
                          {campaignMediaFiles.length}/10 fichiers sélectionnés.
                          {(getSelectedTemplate()?.type === 'image' || getSelectedTemplate()?.type === 'video') && ' Chaque fichier sera envoyé comme message séparé.'}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Media upload for custom message */}
                    <div className="p-4 border border-dashed border-gray-300 dark:border-gray-600 rounded-lg">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300">
                          Images / Vidéos / Fichiers
                          <span className="text-gray-500 text-xs ml-2">(optionnel, max 10)</span>
                        </h4>
                        {campaignMediaFiles.length > 0 && (
                          <button
                            type="button"
                            onClick={clearCampaignMedia}
                            className="text-xs text-red-500 hover:text-red-700"
                          >
                            Tout supprimer
                          </button>
                        )}
                      </div>

                      <input
                        ref={campaignMediaInputRef}
                        type="file"
                        multiple
                        accept="image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx"
                        onChange={handleCampaignMediaSelect}
                        className="hidden"
                      />

                      {campaignMediaFiles.length < 10 && (
                        <button
                          type="button"
                          onClick={() => campaignMediaInputRef.current?.click()}
                          className="w-full py-3 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg hover:border-green-500 hover:bg-green-50 dark:hover:bg-green-900/20 transition-colors flex items-center justify-center gap-2 text-gray-500 hover:text-green-600"
                        >
                          <Upload className="w-5 h-5" />
                          <span>Cliquez pour ajouter des images, vidéos ou fichiers</span>
                        </button>
                      )}

                      {/* File previews */}
                      {campaignMediaFiles.length > 0 && (
                        <div className="mt-3 grid grid-cols-5 gap-2">
                          {campaignMediaFiles.map((file, index) => (
                            <div key={index} className="relative group">
                              {file.type.startsWith('image/') ? (
                                <div className="aspect-square rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-700">
                                  {campaignMediaPreviews[index] && (
                                    <img
                                      src={campaignMediaPreviews[index]}
                                      alt={file.name}
                                      className="w-full h-full object-cover"
                                    />
                                  )}
                                </div>
                              ) : file.type.startsWith('video/') ? (
                                <div className="aspect-square rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-700 relative">
                                  <video
                                    src={campaignMediaPreviews[index]}
                                    className="w-full h-full object-cover"
                                  />
                                  <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                                    <svg className="w-8 h-8 text-white" fill="currentColor" viewBox="0 0 24 24">
                                      <path d="M8 5v14l11-7z"/>
                                    </svg>
                                  </div>
                                </div>
                              ) : (
                                <div className="aspect-square rounded-lg bg-gray-100 dark:bg-gray-700 flex items-center justify-center">
                                  <File className="w-8 h-8 text-gray-400" />
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => removeCampaignMedia(index)}
                                className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                              >
                                <X className="w-3 h-3" />
                              </button>
                              <p className="text-xs text-gray-500 truncate mt-1">{file.name}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      <p className="text-xs text-gray-500 mt-2">
                        {campaignMediaFiles.length}/10 fichiers sélectionnés. Chaque fichier sera envoyé comme message séparé.
                      </p>
                    </div>

                    {/* Text message (optional if media is present) */}
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                        Message {campaignMediaFiles.length === 0 ? '*' : '(optionnel)'}
                      </label>
                      <textarea
                        value={newCampaign.customMessage.content}
                        onChange={(e) =>
                          setNewCampaign({
                            ...newCampaign,
                            customMessage: { ...newCampaign.customMessage, content: e.target.value },
                          })
                        }
                        placeholder={campaignMediaFiles.length > 0 ? "Ajouter un texte (optionnel)..." : "Votre message..."}
                        rows={4}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white resize-none"
                      />
                      {campaignMediaFiles.length > 0 && !newCampaign.customMessage.content && (
                        <p className="text-xs text-gray-500 mt-1">
                          Les images seront envoyées sans texte
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Recipients */}
              <div className="space-y-4 border-t border-gray-200 dark:border-gray-700 pt-6">
                <h3 className="font-medium text-gray-900 dark:text-white">Destinataires</h3>

                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={newCampaign.recipientMode === 'all'}
                      onChange={() => setNewCampaign({ ...newCampaign, recipientMode: 'all', selectedContactIds: [] })}
                      className="text-green-600 focus:ring-green-500"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      Tous les contacts ({totalContacts})
                    </span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={newCampaign.recipientMode === 'filter'}
                      onChange={() => setNewCampaign({ ...newCampaign, recipientMode: 'filter', selectedContactIds: [] })}
                      className="text-green-600 focus:ring-green-500"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      Filtrer par tags
                    </span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={newCampaign.recipientMode === 'select'}
                      onChange={() => {
                        setNewCampaign({ ...newCampaign, recipientMode: 'select' });
                        loadAllContactsForSelection();
                      }}
                      className="text-green-600 focus:ring-green-500"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      Sélectionner des contacts {newCampaign.selectedContactIds.length > 0 && `(${newCampaign.selectedContactIds.length})`}
                    </span>
                  </label>
                </div>

                {newCampaign.recipientMode === 'filter' && (
                  <div className="space-y-3 p-4 bg-gray-50 dark:bg-gray-900/50 rounded-lg">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                        Tags à cibler
                      </label>
                      <div className="flex gap-2 mb-2 flex-wrap">
                        {newCampaign.contactFilter.tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-1 text-sm bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full flex items-center gap-1"
                          >
                            {tag}
                            <button
                              onClick={() =>
                                setNewCampaign({
                                  ...newCampaign,
                                  contactFilter: {
                                    ...newCampaign.contactFilter,
                                    tags: newCampaign.contactFilter.tags.filter((t) => t !== tag),
                                  },
                                })
                              }
                              className="hover:text-red-600"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={campaignFilterTagInput}
                          onChange={(e) => setCampaignFilterTagInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (isEnterKey(e) && campaignFilterTagInput.trim()) {
                              setNewCampaign({
                                ...newCampaign,
                                contactFilter: {
                                  ...newCampaign.contactFilter,
                                  tags: [...newCampaign.contactFilter.tags, campaignFilterTagInput.trim()],
                                },
                              });
                              setCampaignFilterTagInput('');
                            }
                          }}
                          placeholder="Ajouter un tag..."
                          className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                        />
                        <button
                          onClick={() => {
                            if (campaignFilterTagInput.trim()) {
                              setNewCampaign({
                                ...newCampaign,
                                contactFilter: {
                                  ...newCampaign.contactFilter,
                                  tags: [...newCampaign.contactFilter.tags, campaignFilterTagInput.trim()],
                                },
                              });
                              setCampaignFilterTagInput('');
                            }
                          }}
                          className="px-3 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-600"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={newCampaign.contactFilter.isValidWhatsApp}
                        onChange={(e) =>
                          setNewCampaign({
                            ...newCampaign,
                            contactFilter: {
                              ...newCampaign.contactFilter,
                              isValidWhatsApp: e.target.checked,
                            },
                          })
                        }
                        className="rounded border-gray-300 dark:border-gray-600 text-green-600 focus:ring-green-500"
                      />
                      <span className="text-sm text-gray-700 dark:text-gray-300">
                        Uniquement les numéros WhatsApp vérifiés
                      </span>
                    </label>
                  </div>
                )}

                {newCampaign.recipientMode === 'select' && (
                  <div className="space-y-3 p-4 bg-gray-50 dark:bg-gray-900/50 rounded-lg">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                        {newCampaign.selectedContactIds.length} contact(s) sélectionné(s)
                      </span>
                      {newCampaign.selectedContactIds.length > 0 && (
                        <button
                          onClick={() => setNewCampaign({ ...newCampaign, selectedContactIds: [] })}
                          className="text-xs text-red-600 hover:text-red-700"
                        >
                          Tout désélectionner
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
                      <input
                        type="text"
                        value={contactSelectionSearch}
                        onChange={(e) => setContactSelectionSearch(e.target.value)}
                        placeholder="Rechercher un contact..."
                        className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                      />
                    </div>
                    {loadingAllContacts ? (
                      <div className="flex items-center justify-center py-8">
                        <RefreshCw className="w-6 h-6 text-green-600 animate-spin" />
                      </div>
                    ) : (
                      <div className="max-h-64 overflow-y-auto border border-gray-200 dark:border-gray-600 rounded-lg">
                        {allContactsForSelection
                          .filter(c =>
                            contactSelectionSearch === '' ||
                            c.name.toLowerCase().includes(contactSelectionSearch.toLowerCase()) ||
                            c.phoneNumber.includes(contactSelectionSearch)
                          )
                          .map((contact) => (
                            <label
                              key={contact.id}
                              className="flex items-center gap-3 p-3 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer border-b border-gray-100 dark:border-gray-700 last:border-b-0"
                            >
                              <input
                                type="checkbox"
                                checked={newCampaign.selectedContactIds.includes(contact.id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setNewCampaign({
                                      ...newCampaign,
                                      selectedContactIds: [...newCampaign.selectedContactIds, contact.id]
                                    });
                                  } else {
                                    setNewCampaign({
                                      ...newCampaign,
                                      selectedContactIds: newCampaign.selectedContactIds.filter(id => id !== contact.id)
                                    });
                                  }
                                }}
                                className="rounded border-gray-300 dark:border-gray-600 text-green-600 focus:ring-green-500"
                              />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                                  {contact.name}
                                </p>
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                  {contact.phoneNumber}
                                </p>
                              </div>
                              {contact.isValidWhatsApp === true && (
                                <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
                              )}
                              {contact.isValidWhatsApp === false && (
                                <XCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
                              )}
                            </label>
                          ))}
                        {allContactsForSelection.filter(c =>
                          contactSelectionSearch === '' ||
                          c.name.toLowerCase().includes(contactSelectionSearch.toLowerCase()) ||
                          c.phoneNumber.includes(contactSelectionSearch)
                        ).length === 0 && (
                          <div className="p-4 text-center text-gray-500 dark:text-gray-400 text-sm">
                            Aucun contact trouvé
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Scheduling */}
              <div className="space-y-4 border-t border-gray-200 dark:border-gray-700 pt-6">
                <h3 className="font-medium text-gray-900 dark:text-white">Planification</h3>

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={newCampaign.scheduleLater}
                    onChange={(e) => setNewCampaign({ ...newCampaign, scheduleLater: e.target.checked })}
                    className="rounded border-gray-300 dark:border-gray-600 text-green-600 focus:ring-green-500"
                  />
                  <span className="text-sm text-gray-700 dark:text-gray-300">
                    Planifier pour plus tard
                  </span>
                </label>

                {newCampaign.scheduleLater && (
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                        Date et heure
                      </label>
                      <input
                        type="datetime-local"
                        value={newCampaign.scheduledAt}
                        onChange={(e) => setNewCampaign({ ...newCampaign, scheduledAt: e.target.value })}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                        Récurrence
                      </label>
                      <select
                        value={newCampaign.recurrenceType}
                        onChange={(e) => setNewCampaign({ ...newCampaign, recurrenceType: e.target.value })}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                      >
                        <option value="none">Aucune</option>
                        <option value="daily">Quotidienne</option>
                        <option value="weekly">Hebdomadaire</option>
                        <option value="monthly">Mensuelle</option>
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Délai entre les messages (ms)
                  </label>
                  <input
                    type="number"
                    value={newCampaign.delayBetweenMessages}
                    onChange={(e) =>
                      setNewCampaign({ ...newCampaign, delayBetweenMessages: parseInt(e.target.value) || 3000 })
                    }
                    min={3000}
                    step={1000}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  />
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Minimum 3000ms (3 secondes) pour éviter les blocages WhatsApp
                  </p>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6 border-t border-gray-200 dark:border-gray-700 pt-6">
              <button
                onClick={() => setShowCreateCampaignModal(false)}
                className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Annuler
              </button>
              <button
                onClick={handleCreateCampaign}
                disabled={
                  !newCampaign.name ||
                  !newCampaign.sessionId ||
                  (!newCampaign.templateId && !newCampaign.useCustomMessage) ||
                  (newCampaign.useCustomMessage && !newCampaign.customMessage.content && campaignMediaFiles.length === 0) ||
                  creatingCampaign
                }
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {creatingCampaign && <RefreshCw className="w-4 h-4 animate-spin" />}
                Créer la campagne
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Template Preview Modal */}
      {showPreviewModal && selectedTemplate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-md">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                Aperçu: {selectedTemplate.name}
              </h2>
              <button
                onClick={() => {
                  setShowPreviewModal(false);
                  setSelectedTemplate(null);
                }}
                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-gray-100 dark:bg-gray-900 rounded-lg p-4">
              <div className="bg-green-100 dark:bg-green-900/30 rounded-lg p-4 max-w-[80%] ml-auto">
                <p className="text-gray-900 dark:text-white whitespace-pre-wrap">
                  {selectedTemplate.content}
                </p>
                {selectedTemplate.variables && selectedTemplate.variables.length > 0 && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                    Variables: {selectedTemplate.variables.join(', ')}
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-end mt-4">
              <button
                onClick={() => {
                  setShowPreviewModal(false);
                  setSelectedTemplate(null);
                }}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Campaign Messages Modal */}
      {showCampaignMessagesModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-3xl max-h-[80vh] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">Messages de la campagne</h2>
              <button
                onClick={() => setShowCampaignMessagesModal(false)}
                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingMessages ? (
              <div className="flex items-center justify-center py-12">
                <RefreshCw className="w-6 h-6 animate-spin text-green-600" />
              </div>
            ) : (
              <div className="overflow-auto flex-1">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 dark:bg-gray-900/50 sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Destinataire</th>
                      <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Statut</th>
                      <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Envoyé</th>
                      <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Erreur</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                    {campaignMessages.map((msg: any) => (
                      <tr key={msg.id} className="hover:bg-gray-50 dark:hover:bg-gray-900/30">
                        <td className="px-3 py-2">
                          <div>
                            <p className="font-medium text-gray-900 dark:text-white">{msg.contact?.name || msg.phoneNumber}</p>
                            <p className="text-xs text-gray-500">{msg.phoneNumber}</p>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                            msg.status === 'sent' ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400' :
                            msg.status === 'delivered' ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400' :
                            msg.status === 'read' ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400' :
                            msg.status === 'failed' ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400' :
                            'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300'
                          }`}>
                            {msg.status === 'sent' ? 'Envoyé' :
                             msg.status === 'delivered' ? 'Livré' :
                             msg.status === 'read' ? 'Lu' :
                             msg.status === 'failed' ? 'Échoué' :
                             msg.status === 'pending' ? 'En attente' :
                             msg.status}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-gray-500 dark:text-gray-400">
                          {msg.sentAt ? new Date(msg.sentAt).toLocaleString('fr-FR') : '-'}
                        </td>
                        <td className="px-3 py-2 text-red-500 text-xs">
                          {msg.errorMessage || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {campaignMessagesTotal > 50 && (
                  <div className="flex items-center justify-between mt-4 px-3">
                    <span className="text-sm text-gray-500">{campaignMessagesTotal} messages au total</span>
                    <div className="flex gap-2">
                      <button
                        disabled={campaignMessagesPage <= 1}
                        onClick={() => handleViewCampaignMessages(selectedCampaignId, campaignMessagesPage - 1)}
                        className="px-3 py-1 border rounded text-sm disabled:opacity-50"
                      >
                        Précédent
                      </button>
                      <button
                        disabled={campaignMessagesPage * 50 >= campaignMessagesTotal}
                        onClick={() => handleViewCampaignMessages(selectedCampaignId, campaignMessagesPage + 1)}
                        className="px-3 py-1 border rounded text-sm disabled:opacity-50"
                      >
                        Suivant
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Campaign Stats Modal */}
      {showCampaignStatsModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-md">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">Statistiques détaillées</h2>
              <button
                onClick={() => setShowCampaignStatsModal(false)}
                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingStats ? (
              <div className="flex items-center justify-center py-12">
                <RefreshCw className="w-6 h-6 animate-spin text-green-600" />
              </div>
            ) : campaignStatsDetail ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-gray-50 dark:bg-gray-900/50 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-gray-900 dark:text-white">{campaignStatsDetail.total || 0}</p>
                    <p className="text-xs text-gray-500">Total</p>
                  </div>
                  <div className="bg-yellow-50 dark:bg-yellow-900/20 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-yellow-600">{campaignStatsDetail.pending || 0}</p>
                    <p className="text-xs text-gray-500">En attente</p>
                  </div>
                  <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-blue-600">{campaignStatsDetail.sent || 0}</p>
                    <p className="text-xs text-gray-500">Envoyés</p>
                  </div>
                  <div className="bg-green-50 dark:bg-green-900/20 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-green-600">{campaignStatsDetail.delivered || 0}</p>
                    <p className="text-xs text-gray-500">Livrés</p>
                  </div>
                  <div className="bg-purple-50 dark:bg-purple-900/20 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-purple-600">{campaignStatsDetail.read || 0}</p>
                    <p className="text-xs text-gray-500">Lus</p>
                  </div>
                  <div className="bg-red-50 dark:bg-red-900/20 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-red-600">{campaignStatsDetail.failed || 0}</p>
                    <p className="text-xs text-gray-500">Échoués</p>
                  </div>
                </div>

                {/* Progress bars */}
                <div className="space-y-2">
                  {campaignStatsDetail.total > 0 && (
                    <>
                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-gray-500">Taux de livraison</span>
                          <span className="text-green-600 font-medium">
                            {Math.round(((campaignStatsDetail.delivered + campaignStatsDetail.read) / campaignStatsDetail.total) * 100)}%
                          </span>
                        </div>
                        <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full">
                          <div className="h-full bg-green-600 rounded-full" style={{ width: `${((campaignStatsDetail.delivered + campaignStatsDetail.read) / campaignStatsDetail.total) * 100}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-gray-500">Taux de lecture</span>
                          <span className="text-purple-600 font-medium">
                            {Math.round((campaignStatsDetail.read / campaignStatsDetail.total) * 100)}%
                          </span>
                        </div>
                        <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full">
                          <div className="h-full bg-purple-600 rounded-full" style={{ width: `${(campaignStatsDetail.read / campaignStatsDetail.total) * 100}%` }} />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-gray-500 text-center py-4">Aucune statistique disponible</p>
            )}

            <div className="flex justify-end mt-4">
              <button
                onClick={() => setShowCampaignStatsModal(false)}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Contact Modal */}
      {showEditContactModal && editingContact && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-md">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">Modifier le contact</h2>
              <button
                onClick={() => setShowEditContactModal(false)}
                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Nom</label>
                <input
                  type="text"
                  value={editContactData.name}
                  onChange={(e) => setEditContactData({ ...editContactData, name: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Email</label>
                <input
                  type="email"
                  value={editContactData.email}
                  onChange={(e) => setEditContactData({ ...editContactData, email: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Entreprise</label>
                <input
                  type="text"
                  value={editContactData.company}
                  onChange={(e) => setEditContactData({ ...editContactData, company: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tags</label>
                <div className="flex flex-wrap gap-1 mb-2">
                  {editContactData.tags.map((tag, i) => (
                    <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full text-xs">
                      {tag}
                      <button onClick={() => setEditContactData({ ...editContactData, tags: editContactData.tags.filter((_, idx) => idx !== i) })}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editContactTagInput}
                    onChange={(e) => setEditContactTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (isEnterKey(e) && editContactTagInput.trim()) {
                        e.preventDefault();
                        setEditContactData({ ...editContactData, tags: [...editContactData.tags, editContactTagInput.trim()] });
                        setEditContactTagInput('');
                      }
                    }}
                    placeholder="Ajouter un tag..."
                    className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowEditContactModal(false)}
                className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Annuler
              </button>
              <button
                onClick={handleSaveEditContact}
                disabled={savingContact || !editContactData.name}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50"
              >
                {savingContact ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Tags Modal */}
      {showBulkTagsModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-md">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                Ajouter des tags ({selectedContactIds.length} contacts)
              </h2>
              <button
                onClick={() => setShowBulkTagsModal(false)}
                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap gap-1 mb-2">
                {bulkTags.map((tag, i) => (
                  <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full text-xs">
                    {tag}
                    <button onClick={() => setBulkTags(bulkTags.filter((_, idx) => idx !== i))}>
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={bulkTagInput}
                  onChange={(e) => setBulkTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (isEnterKey(e) && bulkTagInput.trim()) {
                      e.preventDefault();
                      setBulkTags([...bulkTags, bulkTagInput.trim()]);
                      setBulkTagInput('');
                    }
                  }}
                  placeholder="Tapez un tag et appuyez Entrée..."
                  className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowBulkTagsModal(false)}
                className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Annuler
              </button>
              <button
                onClick={handleBulkAddTags}
                disabled={savingBulkTags || bulkTags.length === 0}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50"
              >
                {savingBulkTags ? 'Ajout...' : 'Ajouter les tags'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
