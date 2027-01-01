import type {
  ChatBotConversation,
  ChatBotMessage,
  StaffUser,
  WhatsAppConversation,
  WhatsAppMessageRecord,
} from '../types';
import { getSafeWhatsAppMediaUrl } from '../components/admin/WhatsAppMediaViewer';
import { resolveConversationChannel } from './chatBotChannelHelpers';
import { canonicalizeBdPhone } from '../utils/phoneUtils';
import { dedupeConversationMessages } from './chatBotUnifiedSync';
import { getEngineMeta } from './aiEngineRegistry';
import { applyPersistentReadState } from './chatReadState';
import { isPreviewEnvironment } from '../utils/envHelper';
import {
  normalizeConversationProfilePicture,
  pickBestProfilePictureUrl,
  resolveConversationProfilePicture,
  resolveProfilePictureFromRecord,
} from './chatProfilePicture.ts';
import {
  parseInboxTimestampMs,
  sortInboxConversations,
} from './inboxSortFilterHelpers.ts';

function normalizePhoneKey(raw?: string): string {
  const canon = canonicalizeBdPhone(raw);
  if (canon) return canon;
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('880') && digits.length >= 13) return `0${digits.slice(3)}`;
  return digits;
}

function isMediaTypeAudio(msg: WhatsAppMessageRecord): boolean {
  const anyM = msg as WhatsAppMessageRecord & { type?: string; mediaMimeType?: string };
  const t = String(msg.messageType || anyM.type || '').toLowerCase();
  const mt = String(msg.mediaType || '').toLowerCase();
  const mime = String(anyM.mediaMimeType || '').toLowerCase();
  return t === 'audio' || t === 'voice' || mt === 'audio' || mt === 'voice' || mime.startsWith('audio/');
}

function isMediaTypeImage(msg: WhatsAppMessageRecord): boolean {
  const anyM = msg as WhatsAppMessageRecord & { type?: string; mediaMimeType?: string };
  const t = String(msg.messageType || anyM.type || '').toLowerCase();
  const mt = String(msg.mediaType || '').toLowerCase();
  const mime = String(anyM.mediaMimeType || '').toLowerCase();
  return t === 'image' || mt === 'image' || mime.startsWith('image/');
}

function resolveWaStaffAuthorName(
  msg: WhatsAppMessageRecord,
  staffList: StaffUser[] = []
): string | undefined {
  const rawStaff = String(msg.staffMember || '').trim();
  const staffId = String(msg.staffId || '').trim();
  if (staffId) {
    const matched = staffList.find((s) => s.id === staffId);
    if (matched?.name && matched.name.trim()) return matched.name.trim();
  }
  if (rawStaff && !/^(ai|bot|system|automated|সাপোর্ট টিম|support team)$/i.test(rawStaff)) {
    return rawStaff;
  }
  return undefined;
}

export function mapWhatsAppMessageToUnified(
  msg: WhatsAppMessageRecord,
  staffList: StaffUser[] = []
): ChatBotMessage {
  const isIncoming = msg.direction === 'incoming';
  const rawStaff = String(msg.staffMember || '').trim();
  const anyMsg = msg as WhatsAppMessageRecord & {
    type?: string;
    mediaId?: string;
    mediaMimeType?: string;
    message?: string;
    templateName?: string;
    wamid?: string;
    senderType?: string;
    aiEngine?: string;
    aiEngineLabel?: string;
    audioTranscript?: string;
    transcript?: string;
  };
  const looksLikeAi =
    !isIncoming &&
    (anyMsg.senderType === 'ai' ||
      Boolean(anyMsg.aiEngine) ||
      /^(ai|bot|auto_reply|xadik|gemini)$/i.test(rawStaff));

  const safeMediaUrl = getSafeWhatsAppMediaUrl(
    msg.mediaUrl,
    anyMsg.mediaId,
    anyMsg.mediaMimeType || msg.mediaType,
    msg.filename
  );
  const resolvedImage = isMediaTypeImage(msg) ? safeMediaUrl || undefined : undefined;
  const resolvedAudio = isMediaTypeAudio(msg) ? safeMediaUrl || undefined : undefined;
  const resolvedFile =
    !resolvedImage && !resolvedAudio && safeMediaUrl ? safeMediaUrl : undefined;

  const transcript = String(
    anyMsg.audioTranscript || anyMsg.transcript || msg.mediaCaption || ''
  ).trim();

  let displayText = String(msg.text || anyMsg.message || '').trim();
  if (!displayText && anyMsg.templateName) {
    displayText = anyMsg.templateName;
  }
  if (!displayText) {
    if (resolvedImage) displayText = '[ছবি]';
    else if (resolvedAudio) displayText = '[ভয়েস বার্তা]';
    else if (resolvedFile) displayText = msg.filename ? `[ফাইল] ${msg.filename}` : '[ফাইল]';
  }

  const aiMeta = anyMsg.aiEngine ? getEngineMeta(anyMsg.aiEngine) : null;
  const resolvedStaffName = !isIncoming && !looksLikeAi ? resolveWaStaffAuthorName(msg, staffList) : undefined;
  const resolvedType = msg.mediaType || msg.messageType || anyMsg.type;

  const msgAvatar = resolveProfilePictureFromRecord(msg);

  return {
    id: String(msg.id || `wa-msg-${Date.parse(msg.timestamp || '') || Date.now()}`),
    sender: isIncoming ? 'customer' : looksLikeAi ? 'bot' : 'staff',
    senderType: isIncoming ? 'customer' : looksLikeAi ? 'ai' : 'staff',
    text: displayText,
    timestamp: msg.timestamp || new Date().toISOString(),
    ...(msgAvatar ? { profilePictureUrl: msgAvatar } : {}),
    ...(resolvedStaffName ? { staffName: resolvedStaffName } : {}),
    ...(msg.staffId ? { staffId: msg.staffId } : {}),
    ...(looksLikeAi
      ? {
          aiEngine: anyMsg.aiEngine || 'kenax_default',
          aiEngineLabel: anyMsg.aiEngineLabel || aiMeta?.shortLabel || 'Built-in Gemini',
        }
      : {}),
    ...(resolvedImage ? { imageUrl: resolvedImage } : {}),
    ...(resolvedAudio ? { audioUrl: resolvedAudio } : {}),
    ...(resolvedFile ? { fileUrl: resolvedFile } : {}),
    ...(safeMediaUrl ? { mediaUrl: safeMediaUrl } : {}),
    ...(resolvedType ? { mediaType: resolvedType } : {}),
    ...(msg.filename ? { filename: msg.filename } : {}),
    ...(transcript ? { audioTranscript: transcript } : {}),
    ...(msg.mediaCaption ? { mediaCaption: msg.mediaCaption } : {}),
    messageType: msg.messageType || anyMsg.type,
    externalMessageId: anyMsg.wamid || msg.id,
    readStatus: msg.status === 'read' ? 'read' : msg.status === 'delivered' ? 'delivered' : 'sent',
    channel: 'whatsapp',
  };
}

export function convertWhatsAppConversationsToUnified(
  waConvs: WhatsAppConversation[],
  staffList: StaffUser[] = []
): ChatBotConversation[] {
  const out: ChatBotConversation[] = [];
  for (const wa of waConvs || []) {
    const canonPhone = normalizePhoneKey(wa.phoneNumber);
    if (!canonPhone && !(wa.messages || []).length) continue;

    const unifiedMsgs = dedupeConversationMessages(
      (wa.messages || []).map((m) => mapWhatsAppMessageToUnified(m, staffList))
    );
    const firstMsg = unifiedMsgs[0];
    const lastMsg = unifiedMsgs[unifiedMsgs.length - 1];
    const lastStaffMsg = [...unifiedMsgs]
      .reverse()
      .find((m) => m.sender === 'staff' || m.senderType === 'staff');
    const hasStaffTakeover = Boolean(lastStaffMsg && lastStaffMsg === lastMsg);

    const waAvatar = resolveConversationProfilePicture({
      ...(wa as unknown as Record<string, unknown>),
      messages: unifiedMsgs,
    });

    out.push(
      applyPersistentReadState(
        normalizeConversationProfilePicture({
          id: `wa-${canonPhone || wa.phoneNumber}`,
          visitorIp: canonPhone || wa.phoneNumber || 'whatsapp',
          customerPhone: canonPhone || wa.phoneNumber,
          customerName: wa.customerName || wa.phoneNumber || canonPhone,
          ...(waAvatar ? { profilePictureUrl: waAvatar } : {}),
          botId: 'whatsapp-cloud',
          botName: 'WhatsApp',
          outcome: 'inquiry',
          humanTakeover: hasStaffTakeover,
          aiEnabled: !hasStaffTakeover,
          ...(lastStaffMsg?.staffName ? { takenOverBy: lastStaffMsg.staffName } : {}),
          isPinned: Boolean(wa.isPinned),
          unreadCount: Number(wa.unreadCount || 0),
          channel: 'whatsapp',
          channelLabel: 'WhatsApp',
          sourceBot: 'whatsapp',
          sourceBotLabel: 'WhatsApp',
          messages: unifiedMsgs,
          sessionMemory: {},
          createdAt: firstMsg?.timestamp || new Date(0).toISOString(),
          updatedAt: lastMsg?.timestamp || new Date().toISOString(),
        })
      )
    );
  }
  return out;
}

export function mergeWhatsAppIntoUnifiedConversations(
  baseConvs: ChatBotConversation[],
  waConvs: WhatsAppConversation[],
  staffList: StaffUser[] = []
): ChatBotConversation[] {
  const convertedWa = convertWhatsAppConversationsToUnified(waConvs, staffList);
  const byId = new Map<string, ChatBotConversation>();
  const waByPhone = new Map<string, string>();

  for (const c of baseConvs || []) {
    byId.set(c.id, c);
    if (resolveConversationChannel(c) === 'whatsapp') {
      const pk = normalizePhoneKey(c.customerPhone || c.visitorIp);
      if (pk) waByPhone.set(pk, c.id);
    }
  }

  for (const wConv of convertedWa) {
    const pk = normalizePhoneKey(wConv.customerPhone || wConv.visitorIp);
    const existingId = (pk && waByPhone.get(pk)) || (byId.has(wConv.id) ? wConv.id : '');
    if (existingId && byId.has(existingId)) {
      const existing = byId.get(existingId)!;
      const mergedMsgs = dedupeConversationMessages([
        ...(existing.messages || []),
        ...(wConv.messages || []),
      ]);
      const latestTs =
        mergedMsgs[mergedMsgs.length - 1]?.timestamp ||
        (parseInboxTimestampMs(wConv.updatedAt) >= parseInboxTimestampMs(existing.updatedAt)
          ? wConv.updatedAt
          : existing.updatedAt);

      const mergedPic = pickBestProfilePictureUrl(existing, wConv, { messages: mergedMsgs });
      byId.set(
        existing.id,
        applyPersistentReadState(
          normalizeConversationProfilePicture(
            {
              ...existing,
              ...(mergedPic ? { profilePictureUrl: mergedPic } : {}),
              customerName:
                existing.customerName && existing.customerName !== existing.customerPhone
                  ? existing.customerName
                  : wConv.customerName || existing.customerName,
              customerPhone: existing.customerPhone || wConv.customerPhone,
              channel: 'whatsapp',
              channelLabel: 'WhatsApp',
              isPinned: Boolean(existing.isPinned || wConv.isPinned),
              unreadCount: Math.max(Number(existing.unreadCount || 0), Number(wConv.unreadCount || 0)),
              takenOverBy: existing.takenOverBy || wConv.takenOverBy,
              messages: mergedMsgs,
              mergedIds: Array.from(new Set([...(existing.mergedIds || []), existing.id, wConv.id])),
              updatedAt: latestTs,
            },
            wConv
          ),
          wConv
        )
      );
    } else {
      byId.set(wConv.id, applyPersistentReadState(wConv));
      if (pk) waByPhone.set(pk, wConv.id);
    }
  }

  return sortInboxConversations(
    Array.from(byId.values()).map((c) => applyPersistentReadState(c)),
    'newest'
  );
}

export function countUnreadUnifiedPlusWhatsApp(
  unifiedConvs: ChatBotConversation[],
  waConvs: WhatsAppConversation[]
): number {
  const merged = mergeWhatsAppIntoUnifiedConversations(unifiedConvs || [], waConvs || []);
  let total = 0;
  for (const c of merged) {
    if (!isPreviewEnvironment() && c.isTest) continue;
    if ((c.unreadCount || 0) > 0) {
      total += 1;
    }
  }
  return total;
}

export function syncEmptyFilteredSelection(
  filteredItems: ChatBotConversation[],
  activeConvId: string | null,
  isDesktop: boolean
): { nextActiveConvId: string | null; shouldClearMobile: boolean } {
  if (!filteredItems || filteredItems.length === 0) {
    return { nextActiveConvId: null, shouldClearMobile: true };
  }
  const activeStillVisible = activeConvId
    ? filteredItems.some(
        (c) => c.id === activeConvId || (Array.isArray(c.mergedIds) && c.mergedIds.includes(activeConvId))
      )
    : false;
  if (activeStillVisible) {
    return { nextActiveConvId: activeConvId, shouldClearMobile: false };
  }
  if (isDesktop) {
    return { nextActiveConvId: filteredItems[0].id, shouldClearMobile: false };
  }
  return { nextActiveConvId: null, shouldClearMobile: true };
}
