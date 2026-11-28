import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  Search,
  Send,
  Plus,
  Pin,
  ChevronLeft,
  Check,
  CheckCheck,
  Clock,
  AlertCircle,
  ExternalLink,
  X,
  User,
  MessageSquare,
  Edit2,
  MailCheck,
  RefreshCw,
} from 'lucide-react';
import type {
  CustomerRecord,
  StaffUser,
  WhatsAppConversation,
  WhatsAppEventType,
  WhatsAppMessageRecord,
  WhatsAppSettings,
} from '../../../types';
import {
  formatPhoneDisplay,
  generateWhatsAppDirectLink,
  markConversationAsRead,
  normalizePhoneNumber,
  saveWhatsAppCustomNameInDB,
  sendWhatsAppReply,
  toggleWhatsAppPinnedChatInDB,
} from '../../../lib/whatsappService';
import {
  evaluate24hCustomerWindow,
  isTemplateApprovedForMeta,
  type ResolvedWhatsAppConnectionState,
} from '../../../lib/whatsappAutomationHelpers';
import {
  WhatsAppMediaCard,
  WhatsAppMediaPreviewModal,
  type MediaPreviewTarget,
} from '../WhatsAppMediaViewer';

interface WhatsAppInboxPanelProps {
  conversations: WhatsAppConversation[];
  customers: CustomerRecord[];
  settings: WhatsAppSettings;
  connectionState: ResolvedWhatsAppConnectionState;
  pinnedChats: string[];
  customNames: Record<string, string>;
  currentStaff: StaffUser | null;
  canEdit: boolean;
  onRefresh: () => void;
  onPinnedChange: (updated: string[]) => void;
  onCustomNameChange: (phone: string, name: string) => void;
}

function formatDateSeparatorBn(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(d, now)) return 'আজ';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return 'গতকাল';
  return d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatTimeBn(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });
}

function renderStatusTick(status?: WhatsAppMessageRecord['status']) {
  if (status === 'read') {
    return <CheckCheck className="w-3.5 h-3.5 text-sky-200 inline-block shrink-0" aria-label="পড়া হয়েছে" />;
  }
  if (status === 'delivered') {
    return <CheckCheck className="w-3.5 h-3.5 text-teal-100/90 inline-block shrink-0" aria-label="ডেলিভার্ড" />;
  }
  if (status === 'failed') {
    return <AlertCircle className="w-3.5 h-3.5 text-rose-200 inline-block shrink-0" aria-label="ব্যর্থ" />;
  }
  return <Check className="w-3.5 h-3.5 text-teal-100/80 inline-block shrink-0" aria-label="পাঠানো হয়েছে" />;
}

export const WhatsAppInboxPanel: React.FC<WhatsAppInboxPanelProps> = ({
  conversations,
  customers,
  settings,
  connectionState,
  pinnedChats,
  customNames,
  currentStaff,
  canEdit,
  onRefresh,
  onPinnedChange,
  onCustomNameChange,
}) => {
  const [selectedPhone, setSelectedPhone] = useState<string>('');
  const [draftThreads, setDraftThreads] = useState<Record<string, { phoneNumber: string; customerName?: string }>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'unread' | 'pinned'>('all');

  const [replyText, setReplyText] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<WhatsAppEventType | ''>('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendNotice, setSendNotice] = useState<string | null>(null);

  // New Chat Modal
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [newChatSearch, setNewChatSearch] = useState('');
  const [manualPhoneInput, setManualPhoneInput] = useState('');
  const [manualNameInput, setManualNameInput] = useState('');
  const [newChatError, setNewChatError] = useState<string | null>(null);

  // Nickname editing
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState('');

  // Media preview modal
  const [mediaPreview, setMediaPreview] = useState<MediaPreviewTarget | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Merge live conversations with newly initiated local draft conversations (until first message is sent)
  const mergedConversations = useMemo<WhatsAppConversation[]>(() => {
    const map = new Map<string, WhatsAppConversation>();
    for (const conv of conversations) {
      const key = normalizePhoneNumber(conv.phoneNumber);
      map.set(key, conv);
    }
    for (const [key, draft] of Object.entries(draftThreads)) {
      if (!map.has(key)) {
        map.set(key, {
          phoneNumber: draft.phoneNumber,
          customerName: draft.customerName,
          isPinned: pinnedChats.includes(key),
          unreadCount: 0,
          totalMessages: 0,
          is24hWindowActive: false,
          messages: [],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const pinA = pinnedChats.includes(normalizePhoneNumber(a.phoneNumber)) ? 1 : 0;
      const pinB = pinnedChats.includes(normalizePhoneNumber(b.phoneNumber)) ? 1 : 0;
      if (pinA !== pinB) return pinB - pinA;
      const tA = a.lastMessage?.timestamp ? new Date(a.lastMessage.timestamp).getTime() : Date.now();
      const tB = b.lastMessage?.timestamp ? new Date(b.lastMessage.timestamp).getTime() : Date.now();
      return tB - tA;
    });
  }, [conversations, draftThreads, pinnedChats]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedConversations.filter((c) => {
      const norm = normalizePhoneNumber(c.phoneNumber);
      const displayName = (customNames[norm] || c.customerName || '').toLowerCase();
      if (filterMode === 'unread' && c.unreadCount <= 0) return false;
      if (filterMode === 'pinned' && !pinnedChats.includes(norm)) return false;
      if (!q) return true;
      return displayName.includes(q) || c.phoneNumber.toLowerCase().includes(q) || norm.includes(q);
    });
  }, [mergedConversations, searchQuery, filterMode, pinnedChats, customNames]);

  const activeConversation = useMemo(() => {
    if (!selectedPhone) return null;
    const norm = normalizePhoneNumber(selectedPhone);
    return mergedConversations.find((c) => normalizePhoneNumber(c.phoneNumber) === norm) || null;
  }, [mergedConversations, selectedPhone]);

  const activeWindow = useMemo(
    () => evaluate24hCustomerWindow(activeConversation?.messages || []),
    [activeConversation]
  );

  const approvedTemplates = useMemo(() => {
    return Object.values(settings.templates || {}).filter(
      (tpl) => tpl && tpl.enabled && isTemplateApprovedForMeta(tpl)
    );
  }, [settings.templates]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConversation?.messages.length, selectedPhone]);

  // Mark conversation read when opened
  useEffect(() => {
    if (activeConversation && activeConversation.unreadCount > 0) {
      markConversationAsRead(activeConversation.phoneNumber, currentStaff?.name || 'Admin').catch(() => {});
    }
  }, [activeConversation?.phoneNumber, activeConversation?.unreadCount, currentStaff?.name]);

  const activeNorm = activeConversation ? normalizePhoneNumber(activeConversation.phoneNumber) : '';
  const activeDisplayName = activeConversation
    ? customNames[activeNorm] || activeConversation.customerName || formatPhoneDisplay(activeConversation.phoneNumber)
    : '';

  const filteredCustomers = useMemo(() => {
    const q = newChatSearch.trim().toLowerCase();
    return (customers || [])
      .filter((c) => Boolean(c.mobile))
      .filter((c) => {
        if (!q) return true;
        return (
          (c.name || '').toLowerCase().includes(q) ||
          (c.mobile || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 30);
  }, [customers, newChatSearch]);

  const openOrStartChat = (rawPhone: string, customerName?: string) => {
    const norm = normalizePhoneNumber(rawPhone);
    if (!norm || norm.length < 10) {
      setNewChatError('সঠিক ফোন নম্বর দিন (কমপক্ষে ১০ সংখ্যা)।');
      return;
    }
    setDraftThreads((prev) => ({
      ...prev,
      [norm]: { phoneNumber: norm, customerName: customerName?.trim() || undefined },
    }));
    setSelectedPhone(norm);
    setShowNewChatModal(false);
    setManualPhoneInput('');
    setManualNameInput('');
    setNewChatSearch('');
    setNewChatError(null);
    setSendError(null);
    setSendNotice(null);
  };

  const handleTogglePin = async (phone: string) => {
    const updated = await toggleWhatsAppPinnedChatInDB(phone);
    onPinnedChange(updated);
  };

  const handleSaveNickname = async () => {
    if (!activeConversation) return;
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    await saveWhatsAppCustomNameInDB(activeConversation.phoneNumber, trimmed);
    onCustomNameChange(normalizePhoneNumber(activeConversation.phoneNumber), trimmed);
    setEditingName(false);
  };

  const handleSendTextMessage = async (modeOverride?: 'cloud_api' | 'direct_link') => {
    if (!activeConversation || !canEdit) return;
    const cleanText = replyText.trim();
    if (!cleanText) return;

    const useMode = modeOverride || (connectionState.isMetaCloudActive ? 'cloud_api' : 'direct_link');
    setSending(true);
    setSendError(null);
    setSendNotice(null);

    try {
      const res = await sendWhatsAppReply({
        to: activeConversation.phoneNumber,
        text: cleanText,
        deliveryMode: useMode,
        staffMember: currentStaff?.name || 'Admin',
        staffId: currentStaff?.id,
        staffRole: currentStaff?.role,
      });

      if (!res.success) {
        setSendError(res.error || 'মেসেজ পাঠানো যায়নি।');
        return;
      }

      if (useMode === 'direct_link') {
        const waUrl = generateWhatsAppDirectLink(activeConversation.phoneNumber, cleanText);
        // Open direct WhatsApp link via anchor navigation without window.open popup blocker issues
        const anchor = document.createElement('a');
        anchor.href = waUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.click();
        setSendNotice('ডিরেক্ট লিংক খোলা হয়েছে এবং মেসেজ লগে সংরক্ষণ হয়েছে।');
      } else {
        setSendNotice('মেসেজ পাঠানো হয়েছে।');
      }
      setReplyText('');
      onRefresh();
    } finally {
      setSending(false);
    }
  };

  const handleSendApprovedTemplate = async () => {
    if (!activeConversation || !canEdit || !selectedTemplateId) return;
    const tpl = settings.templates?.[selectedTemplateId];
    if (!tpl || !isTemplateApprovedForMeta(tpl)) {
      setSendError('শুধু Meta অনুমোদিত টেমপ্লেট পাঠানো যাবে।');
      return;
    }

    setSending(true);
    setSendError(null);
    setSendNotice(null);

    try {
      const res = await sendWhatsAppReply({
        to: activeConversation.phoneNumber,
        type: 'template',
        text: tpl.message,
        templateId: tpl.id,
        template: {
          name: tpl.metaTemplateName || tpl.id,
          language: { code: 'bn' },
        },
        deliveryMode: 'cloud_api',
        staffMember: currentStaff?.name || 'Admin',
        staffId: currentStaff?.id,
        staffRole: currentStaff?.role,
      });

      if (!res.success) {
        setSendError(res.error || 'টেমপ্লেট পাঠানো যায়নি।');
        return;
      }

      setSendNotice('অনুমোদিত টেমপ্লেট পাঠানো হয়েছে।');
      setSelectedTemplateId('');
      onRefresh();
    } finally {
      setSending(false);
    }
  };

  // Group active messages with date dividers
  const groupedMessages = useMemo(() => {
    if (!activeConversation) return [];
    const sorted = [...activeConversation.messages].sort(
      (a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
    );
    const items: Array<{ kind: 'date'; label: string; key: string } | { kind: 'msg'; msg: WhatsAppMessageRecord; key: string }> = [];
    let lastDateLabel = '';
    for (const msg of sorted) {
      const dateLabel = formatDateSeparatorBn(msg.timestamp);
      if (dateLabel && dateLabel !== lastDateLabel) {
        items.push({ kind: 'date', label: dateLabel, key: `d_${dateLabel}_${msg.id}` });
        lastDateLabel = dateLabel;
      }
      items.push({ kind: 'msg', msg, key: msg.id });
    }
    return items;
  }, [activeConversation]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
      <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[540px] lg:h-[640px]">
        {/* LEFT PANE: Chat List (hidden on mobile when a conversation is open) */}
        <div
          className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col bg-white ${
            activeConversation ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* List Header & Controls */}
          <div className="p-3.5 border-b border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">কথোপকথন ({mergedConversations.length})</h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onRefresh}
                  className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                  title="রিফ্রেশ"
                  aria-label="রিফ্রেশ"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewChatModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D9488] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  নতুন চ্যাট
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="নাম বা নম্বর খুঁজুন..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-hidden focus:border-[#0F766E]"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'সব' },
                  { id: 'unread', label: 'পড়া হয়নি' },
                  { id: 'pinned', label: 'পিন' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    filterMode === f.id
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Chat List Scroll */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {filteredConversations.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <MessageSquare className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-medium text-slate-500">
                  এখনো কোনো কথোপকথন নেই।
                </p>
                <button
                  type="button"
                  onClick={() => setShowNewChatModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0F766E] text-[#0F766E] hover:bg-[#FFF9EC] text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  নতুন চ্যাট শুরু করুন
                </button>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const norm = normalizePhoneNumber(conv.phoneNumber);
                const isSelected = activeNorm === norm;
                const isPinned = pinnedChats.includes(norm);
                const name = customNames[norm] || conv.customerName || formatPhoneDisplay(conv.phoneNumber);
                const preview = conv.lastMessage?.text || 'নতুন কথোপকথন';

                return (
                  <button
                    key={norm}
                    type="button"
                    onClick={() => {
                      setSelectedPhone(norm);
                      setEditingName(false);
                      setSendError(null);
                      setSendNotice(null);
                    }}
                    className={`w-full text-left px-3.5 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#FFF9EC] border-l-4 border-l-[#0F766E]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-full bg-teal-50 text-[#0F766E] font-bold text-xs flex items-center justify-center shrink-0 border border-teal-100">
                      {(name || 'ক').slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 truncate flex items-center gap-1">
                          {isPinned && <Pin className="w-3 h-3 text-[#F2A007] shrink-0" />}
                          {name}
                        </span>
                        <span className="text-[11px] text-slate-400 shrink-0">
                          {formatTimeBn(conv.lastMessage?.timestamp)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-slate-500 truncate">{preview}</p>
                        {conv.unreadCount > 0 && (
                          <span className="px-1.5 py-0.5 min-w-[20px] text-center rounded-md bg-[#0F766E] text-white text-[10px] font-bold shrink-0">
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT PANE: Open Conversation */}
        <div
          className={`lg:col-span-8 flex flex-col bg-[#F8FAFC] ${
            activeConversation ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeConversation ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#FFF9EC] border border-amber-200/70 flex items-center justify-center text-[#0F766E]">
                <MessageSquare className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-slate-800">একটি কথোপকথন নির্বাচন করুন</p>
              <button
                type="button"
                onClick={() => setShowNewChatModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F766E] hover:bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                নতুন চ্যাট শুরু করুন
              </button>
            </div>
          ) : (
            <>
              {/* Conversation Header */}
              <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedPhone('')}
                    className="lg:hidden p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
                    aria-label="তালিকায় ফিরুন"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <div className="w-9 h-9 rounded-full bg-teal-50 text-[#0F766E] font-bold text-xs flex items-center justify-center shrink-0 border border-teal-100">
                    {(activeDisplayName || 'ক').slice(0, 1).toUpperCase()}
                  </div>

                  <div className="min-w-0">
                    {editingName ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={nameInput}
                          onChange={(e) => setNameInput(e.target.value)}
                          className="px-2 py-1 text-xs rounded-md border border-slate-300 focus:outline-hidden focus:border-[#0F766E]"
                          placeholder="কাস্টমারের নাম"
                        />
                        <button
                          type="button"
                          onClick={handleSaveNickname}
                          className="px-2 py-1 rounded-md bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                        >
                          সংরক্ষণ
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingName(false)}
                          className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-bold text-slate-900 truncate">{activeDisplayName}</p>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setNameInput(customNames[activeNorm] || activeConversation.customerName || '');
                              setEditingName(true);
                            }}
                            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                            title="নাম সম্পাদনা"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                    <p className="text-xs text-slate-500 font-mono truncate">
                      {formatPhoneDisplay(activeConversation.phoneNumber)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                      activeWindow.isActive
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    {activeWindow.isActive ? `২৪ ঘণ্টা চালু (${activeWindow.remainingHours} ঘ.)` : '২৪ ঘণ্টা বন্ধ'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleTogglePin(activeConversation.phoneNumber)}
                    className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                      pinnedChats.includes(activeNorm)
                        ? 'bg-[#FFF9EC] border-[#F2A007] text-[#B45309]'
                        : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                    }`}
                    title="পিন করুন"
                    aria-label="পিন করুন"
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Message Thread */}
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#FFF9EC]/40">
                {groupedMessages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    এই নম্বরে এখনো কোনো মেসেজ লগ নেই। নিচ থেকে প্রথম মেসেজ পাঠান।
                  </div>
                ) : (
                  groupedMessages.map((item) => {
                    if (item.kind === 'date') {
                      return (
                        <div key={item.key} className="flex justify-center my-2">
                          <span className="px-2.5 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-500">
                            {item.label}
                          </span>
                        </div>
                      );
                    }
                    const m = item.msg;
                    const isOutgoing = m.direction === 'outgoing';
                    return (
                      <div key={item.key} className={`flex ${isOutgoing ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs space-y-1.5 ${
                            isOutgoing
                              ? 'bg-[#0F766E] text-white rounded-br-sm'
                              : 'bg-white text-slate-900 border border-slate-200/90 rounded-bl-sm'
                          }`}
                        >
                          {m.mediaUrl && m.mediaType && (
                            <WhatsAppMediaCard
                              target={{
                                url: m.mediaUrl,
                                type: m.mediaType,
                                title: m.mediaCaption,
                                filename: m.filename,
                              }}
                              isIncoming={!isOutgoing}
                              onOpenModal={(target) => setMediaPreview(target)}
                            />
                          )}
                          {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                          <div
                            className={`flex items-center justify-end gap-1.5 text-[10px] ${
                              isOutgoing ? 'text-teal-100/90' : 'text-slate-400'
                            }`}
                          >
                            {m.deliveryMode === 'direct_link' && (
                              <span className="px-1.5 py-0.2 rounded bg-black/15 text-[9px] font-semibold">
                                wa.me
                              </span>
                            )}
                            <span>{formatTimeBn(m.timestamp)}</span>
                            {isOutgoing && renderStatusTick(m.status)}
                          </div>
                          {m.error && (
                            <p className="text-[11px] text-rose-200 bg-rose-950/30 rounded-md px-2 py-1">
                              {m.error}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer Area — Honest 24h Window Rule + Actual Delivery Mode */}
              <div className="p-3.5 bg-white border-t border-slate-200 space-y-2.5">
                {sendError && (
                  <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{sendError}</span>
                  </div>
                )}
                {sendNotice && (
                  <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 flex items-center gap-2">
                    <MailCheck className="w-4 h-4 shrink-0" />
                    <span>{sendNotice}</span>
                  </div>
                )}

                {connectionState.isMetaCloudActive && !activeWindow.isActive ? (
                  /* Outside 24h Customer Service Window on Meta Cloud API */
                  <div className="rounded-xl bg-[#FFF9EC] border border-amber-200 p-3 space-y-2.5">
                    <div className="flex items-start gap-2 text-xs text-amber-900">
                      <Clock className="w-4 h-4 text-[#F2A007] shrink-0 mt-0.5" />
                      <p className="leading-relaxed font-medium">{activeWindow.reasonBn}</p>
                    </div>

                    {approvedTemplates.length > 0 ? (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <select
                          value={selectedTemplateId}
                          onChange={(e) => setSelectedTemplateId(e.target.value as WhatsAppEventType)}
                          disabled={!canEdit}
                          className="flex-1 px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs font-medium text-slate-800 focus:outline-hidden focus:border-[#0F766E]"
                        >
                          <option value="">Meta অনুমোদিত টেমপ্লেট বেছে নিন...</option>
                          {approvedTemplates.map((tpl) => (
                            <option key={tpl.id} value={tpl.id}>
                              {tpl.banglaTitle || tpl.title}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={handleSendApprovedTemplate}
                          disabled={!canEdit || !selectedTemplateId || sending}
                          className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#0D9488] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {sending ? 'পাঠানো হচ্ছে...' : 'টেমপ্লেট পাঠান'}
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-xs text-slate-700">
                          এখনো কোনো টেমপ্লেট <strong>Meta অনুমোদিত</strong> হিসেবে চিহ্নিত নেই। চাইলে নিচে মেসেজ লিখে ডিরেক্ট লিংক (wa.me) দিয়ে পাঠাতে পারেন।
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            disabled={!canEdit}
                            placeholder="ডিরেক্ট লিংক (wa.me) দিয়ে পাঠানোর মেসেজ লিখুন..."
                            className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs focus:outline-hidden focus:border-[#0F766E]"
                          />
                          <button
                            type="button"
                            onClick={() => handleSendTextMessage('direct_link')}
                            disabled={!canEdit || !replyText.trim() || sending}
                            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            wa.me দিয়ে পাঠান
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Inside 24h Window OR Direct Link mode */
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendTextMessage();
                        }
                      }}
                      disabled={!canEdit || sending}
                      placeholder={
                        connectionState.isMetaCloudActive
                          ? 'উত্তর লিখুন...'
                          : 'মেসেজ লিখুন (ডিরেক্ট লিংক wa.me দিয়ে যাবে ও লগে থাকবে)...'
                      }
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm resize-none focus:outline-hidden focus:border-[#0F766E]"
                    />
                    <button
                      type="button"
                      onClick={() => handleSendTextMessage()}
                      disabled={!canEdit || !replyText.trim() || sending}
                      className="px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      {connectionState.isMetaCloudActive ? (
                        <Send className="w-4 h-4" />
                      ) : (
                        <ExternalLink className="w-4 h-4" />
                      )}
                      <span>{sending ? 'পাঠানো হচ্ছে...' : 'পাঠান'}</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* NEW CHAT MODAL */}
      {showNewChatModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">নতুন চ্যাট শুরু করুন</h3>
              <button
                type="button"
                onClick={() => {
                  setShowNewChatModal(false);
                  setNewChatError(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {newChatError && (
                <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {newChatError}
                </div>
              )}

              {/* Manual Phone Number Entry */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  যেকোনো ফোন নম্বর লিখুন
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="tel"
                    value={manualPhoneInput}
                    onChange={(e) => setManualPhoneInput(e.target.value)}
                    placeholder="017XXXXXXXX বা +880..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono focus:outline-hidden focus:border-[#0F766E]"
                  />
                  <input
                    type="text"
                    value={manualNameInput}
                    onChange={(e) => setManualNameInput(e.target.value)}
                    placeholder="নাম (ঐচ্ছিক)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-hidden focus:border-[#0F766E]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => openOrStartChat(manualPhoneInput, manualNameInput)}
                  className="w-full py-2 rounded-lg bg-[#0F766E] hover:bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
                >
                  এই নম্বরে চ্যাট খুলুন
                </button>
              </div>

              {/* Pick from Customers List */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  অথবা কাস্টমার তালিকা থেকে বাছুন
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={newChatSearch}
                    onChange={(e) => setNewChatSearch(e.target.value)}
                    placeholder="কাস্টমারের নাম বা ফোন..."
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-hidden focus:border-[#0F766E]"
                  />
                </div>
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {filteredCustomers.length === 0 ? (
                    <p className="p-4 text-center text-xs text-slate-500">কোনো কাস্টমার পাওয়া যায়নি।</p>
                  ) : (
                    filteredCustomers.map((cust) => (
                      <button
                        key={cust.id}
                        type="button"
                        onClick={() => openOrStartChat(cust.mobile || '', cust.name)}
                        className="w-full px-3 py-2.5 text-left hover:bg-[#FFF9EC] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="text-xs font-semibold text-slate-800 truncate">
                            {cust.name || 'কাস্টমার'}
                          </span>
                        </div>
                        <span className="text-xs font-mono text-[#0F766E] shrink-0">
                          {cust.mobile}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {mediaPreview && (
        <WhatsAppMediaPreviewModal target={mediaPreview} onClose={() => setMediaPreview(null)} />
      )}
    </div>
  );
};
