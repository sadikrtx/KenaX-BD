import type { ChatBotMessage } from '../types';

export interface MediaAttachmentCandidate {
  type?: string;
  url?: string;
  originalUrl?: string;
  persistedUrl?: string;
  stableUrl?: string;
  permanentUrl?: string;
  cachedUrl?: string;
  persisted?: boolean;
  mediaId?: string;
  mimeType?: string;
  filename?: string;
  duration?: number;
  width?: number;
  height?: number;
  caption?: string;
}

export type ExtendedMediaMessage = ChatBotMessage & {
  voiceUrl?: string;
  persistedAudioUrl?: string;
  stableAudioUrl?: string;
  permanentAudioUrl?: string;
  cachedAudioUrl?: string;
  originalAudioUrl?: string;
  persistedImageUrl?: string;
  stableImageUrl?: string;
  permanentImageUrl?: string;
  cachedImageUrl?: string;
  originalImageUrl?: string;
  mediaPersistedUrl?: string;
  commentAttachmentUrl?: string;
  commentAttachmentType?: string;
  duration?: number;
  audioDuration?: number;
  durationSec?: number;
  transcriptError?: string;
  transcriptStatus?: string;
  transcriptPending?: boolean;
  transcriptAttempts?: number;
  attachments?: MediaAttachmentCandidate[];
  mediaId?: string;
  mimeType?: string;
};

export interface ResolvedPhotoItem {
  id: string;
  candidates: string[];
  originalUrl?: string;
  caption?: string;
  width?: number;
  height?: number;
  filename?: string;
}

export interface ResolvedVoiceState {
  hasVoice: boolean;
  candidates: string[];
  originalUrl?: string;
  durationSec?: number;
  mimeType?: string;
  filename?: string;
  transcriptText: string;
  transcriptStatus: 'ready' | 'pending' | 'failed' | 'none';
}

export interface MessagePreviewMedia {
  kind: 'voice' | 'photo' | 'none';
  labelBn: string;
  cleanText: string;
}

const AUDIO_EXT_RE = /\.(ogg|opus|mp3|m4a|wav|aac|webm)(\?|#|$)/i;
const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|gif|bmp|avif)(\?|#|$)/i;

const PHOTO_PLACEHOLDER_RE = /^\s*(\[?\s*(ছবি|সংযুক্ত\s*ছবি|ইমেজ|photo|image|attachment)\s*\]?)\s*$/i;
const VOICE_PLACEHOLDER_RE = /^\s*(\[?\s*(ভয়েস(\s*(বার্তা|মেসেজ|নোট))?|অডিও|voice(\s*(message|note))?|audio)\s*\]?)\s*$/i;
const RAW_URL_RE = /https?:\/\/\S+/gi;

function cleanStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function isUsableUrl(raw?: string): boolean {
  const s = cleanStr(raw);
  if (!s) return false;
  return (
    s.startsWith('https://') ||
    s.startsWith('http://') ||
    s.startsWith('data:') ||
    s.startsWith('blob:') ||
    s.startsWith('/api/') ||
    s.startsWith('/')
  );
}

function isPersistedMediaPath(url: string): boolean {
  return (
    url.includes('/api/chat-media/') ||
    url.includes('/api/whatsapp/media/') ||
    url.includes('/api/whatsapp/media-cache/')
  );
}

/**
 * Normalizes a media URL for browser playback/display.
 * - Worker persisted `/api/chat-media/:id` URLs, data:, blob:, and normal https:// pass straight through.
 * - Messenger `fbcdn.net` / `fbsbx.com` URLs are NOT blindly rewritten through the WhatsApp auth proxy.
 * - Only WhatsApp-channel Meta Graph/lookaside URLs or numeric mediaIds use `/api/whatsapp/media-proxy`.
 */
export function resolveDirectOrProxyMediaUrl(
  rawUrl?: string,
  opts?: { channel?: string; mediaId?: string; mimeType?: string; filename?: string }
): string {
  const url = cleanStr(rawUrl);
  const channel = cleanStr(opts?.channel).toLowerCase();
  const isWhatsApp = channel === 'whatsapp';

  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  if (url.includes('/api/chat-media/')) return url;

  if (
    url.startsWith('/api/whatsapp/media/') ||
    url.startsWith('/api/whatsapp/media-cache/') ||
    url.startsWith('/api/whatsapp/media-proxy')
  ) {
    return url;
  }

  if (isWhatsApp) {
    if (
      url.includes('lookaside.fbsbx.com') ||
      url.includes('graph.facebook.com') ||
      url.includes('fbsbx.com') ||
      url.includes('fbcdn.net')
    ) {
      const params = new URLSearchParams();
      params.set('url', url);
      if (opts?.filename) params.set('filename', opts.filename);
      return `/api/whatsapp/media-proxy?${params.toString()}`;
    }
    const id = cleanStr(opts?.mediaId);
    if (id && (!url || url.length < 15 || /^[0-9]+$/.test(url))) {
      const ext =
        opts?.filename?.split('.').pop() ||
        (opts?.mimeType?.includes('audio') || opts?.mimeType?.includes('ogg') ? 'ogg' : 'jpg');
      return `/api/whatsapp/media/${id}.${ext}`;
    }
  }

  return isUsableUrl(url) ? url : '';
}

function pushUnique(list: string[], url?: string, opts?: { channel?: string; mediaId?: string; mimeType?: string; filename?: string }) {
  const resolved = resolveDirectOrProxyMediaUrl(url, opts);
  if (resolved && !list.includes(resolved)) {
    list.push(resolved);
  }
}

function isAudioAttachment(att: MediaAttachmentCandidate): boolean {
  const t = cleanStr(att.type).toLowerCase();
  const m = cleanStr(att.mimeType).toLowerCase();
  const u = cleanStr(att.url || att.originalUrl);
  return (
    t === 'audio' ||
    t === 'voice' ||
    t.startsWith('audio/') ||
    m.startsWith('audio/') ||
    u.startsWith('data:audio/') ||
    AUDIO_EXT_RE.test(u)
  );
}

function isImageAttachment(att: MediaAttachmentCandidate): boolean {
  const t = cleanStr(att.type).toLowerCase();
  const m = cleanStr(att.mimeType).toLowerCase();
  const u = cleanStr(att.url || att.originalUrl);
  return (
    t === 'image' ||
    t === 'photo' ||
    t.startsWith('image/') ||
    m.startsWith('image/') ||
    u.startsWith('data:image/') ||
    IMAGE_EXT_RE.test(u)
  );
}

export function resolveMessageVoice(
  rawMsg: ChatBotMessage,
  channel?: string
): ResolvedVoiceState {
  const msg = rawMsg as ExtendedMediaMessage;
  const opts = { channel, mediaId: msg.mediaId, mimeType: msg.mimeType, filename: msg.filename };
  const atts = Array.isArray(msg.attachments) ? msg.attachments.filter(Boolean) : [];
  const audioAtts = atts.filter(isAudioAttachment);

  const candidates: string[] = [];
  // 1. Explicit stable/persisted URL fields first
  pushUnique(candidates, msg.persistedAudioUrl, opts);
  pushUnique(candidates, msg.stableAudioUrl, opts);
  pushUnique(candidates, msg.permanentAudioUrl, opts);
  pushUnique(candidates, msg.cachedAudioUrl, opts);
  if (cleanStr(msg.mediaType).toLowerCase().includes('audio') || cleanStr(msg.mediaType).toLowerCase().includes('voice')) {
    pushUnique(candidates, msg.mediaPersistedUrl, opts);
  }
  // 2. Persisted attachments
  for (const a of audioAtts) {
    pushUnique(candidates, a.persistedUrl, opts);
    pushUnique(candidates, a.stableUrl, opts);
    pushUnique(candidates, a.permanentUrl, opts);
    pushUnique(candidates, a.cachedUrl, opts);
    if (a.persisted && a.url) pushUnique(candidates, a.url, { channel, mediaId: a.mediaId, mimeType: a.mimeType, filename: a.filename });
    if (a.url && isPersistedMediaPath(a.url)) pushUnique(candidates, a.url, { channel, mediaId: a.mediaId, mimeType: a.mimeType, filename: a.filename });
  }
  // 3. Top-level audioUrl / voiceUrl
  pushUnique(candidates, msg.audioUrl, opts);
  pushUnique(candidates, msg.voiceUrl, opts);
  // 4. mediaUrl when audio/voice
  const mediaUrl = cleanStr(msg.mediaUrl);
  if (
    mediaUrl &&
    (cleanStr(msg.mediaType).toLowerCase().includes('audio') ||
      cleanStr(msg.mediaType).toLowerCase().includes('voice') ||
      mediaUrl.startsWith('data:audio/') ||
      AUDIO_EXT_RE.test(mediaUrl))
  ) {
    pushUnique(candidates, mediaUrl, opts);
  }
  // 5. Fallback non-persisted attachment URLs & originalUrl
  for (const a of audioAtts) {
    pushUnique(candidates, a.url, { channel, mediaId: a.mediaId, mimeType: a.mimeType, filename: a.filename });
    pushUnique(candidates, a.originalUrl, { channel, mediaId: a.mediaId, mimeType: a.mimeType, filename: a.filename });
  }
  pushUnique(candidates, msg.originalAudioUrl, opts);

  // Transcript extraction (keep spoken language verbatim; never translate)
  const rawTranscript = cleanStr(msg.audioTranscript || msg.transcript);
  let transcriptText = rawTranscript;
  if (!transcriptText && /^\s*\[ভয়েস\s*বার্তা\]\s*\n+/i.test(String(msg.text || ''))) {
    transcriptText = String(msg.text || '')
      .replace(/^\s*\[ভয়েস\s*বার্তা\]\s*\n+/i, '')
      .trim();
  }

  let transcriptStatus: ResolvedVoiceState['transcriptStatus'] = 'none';
  if (transcriptText) {
    transcriptStatus = 'ready';
  } else if (cleanStr(msg.transcriptError) || cleanStr(msg.transcriptStatus).toLowerCase() === 'failed') {
    transcriptStatus = 'failed';
  } else if (msg.transcriptPending || cleanStr(msg.transcriptStatus).toLowerCase() === 'pending') {
    transcriptStatus = 'pending';
  }

  const msgTypeLow = cleanStr(msg.messageType).toLowerCase();
  const hasVoice =
    candidates.length > 0 ||
    audioAtts.length > 0 ||
    Boolean(transcriptText) ||
    Boolean(cleanStr(msg.transcriptError)) ||
    msgTypeLow === 'audio' ||
    msgTypeLow === 'voice' ||
    VOICE_PLACEHOLDER_RE.test(cleanStr(msg.text)) ||
    /^\s*\[ভয়েস\s*বার্তা\]/i.test(String(msg.text || ''));

  const rawDuration = Number(
    msg.duration ?? msg.audioDuration ?? msg.durationSec ?? audioAtts[0]?.duration
  );
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : undefined;

  const originalUrl =
    cleanStr(msg.originalAudioUrl) ||
    cleanStr(audioAtts[0]?.originalUrl) ||
    candidates[0] ||
    undefined;

  return {
    hasVoice,
    candidates,
    originalUrl,
    durationSec,
    mimeType: cleanStr(msg.mimeType || audioAtts[0]?.mimeType) || undefined,
    filename: cleanStr(msg.filename || audioAtts[0]?.filename) || undefined,
    transcriptText,
    transcriptStatus,
  };
}

export function resolveMessagePhotos(
  rawMsg: ChatBotMessage,
  channel?: string
): ResolvedPhotoItem[] {
  const msg = rawMsg as ExtendedMediaMessage;
  const opts = { channel, mediaId: msg.mediaId, mimeType: msg.mimeType, filename: msg.filename };
  const atts = Array.isArray(msg.attachments) ? msg.attachments.filter(Boolean) : [];
  const imageAtts = atts.filter(isImageAttachment);

  const items: ResolvedPhotoItem[] = [];
  const seenPrimary = new Set<string>();

  // If multiple image attachments exist, keep each as its own photo item in lightbox order
  if (imageAtts.length > 0) {
    imageAtts.forEach((a, idx) => {
      const candidates: string[] = [];
      const aOpts = { channel, mediaId: a.mediaId, mimeType: a.mimeType, filename: a.filename };
      if (idx === 0) {
        pushUnique(candidates, msg.persistedImageUrl, opts);
        pushUnique(candidates, msg.stableImageUrl, opts);
        pushUnique(candidates, msg.permanentImageUrl, opts);
        pushUnique(candidates, msg.cachedImageUrl, opts);
      }
      pushUnique(candidates, a.persistedUrl, aOpts);
      pushUnique(candidates, a.stableUrl, aOpts);
      pushUnique(candidates, a.permanentUrl, aOpts);
      pushUnique(candidates, a.cachedUrl, aOpts);
      if (a.persisted && a.url) pushUnique(candidates, a.url, aOpts);
      if (a.url && isPersistedMediaPath(a.url)) pushUnique(candidates, a.url, aOpts);
      if (idx === 0) {
        pushUnique(candidates, msg.imageUrl, opts);
        pushUnique(candidates, msg.commentAttachmentUrl, opts);
      }
      pushUnique(candidates, a.url, aOpts);
      pushUnique(candidates, a.originalUrl, aOpts);
      if (idx === 0) {
        pushUnique(candidates, msg.originalImageUrl, opts);
      }
      const key = candidates[0] || `empty-${msg.id}-${idx}`;
      if (seenPrimary.has(key)) return;
      seenPrimary.add(key);
      items.push({
        id: `${msg.id}-img-${idx}`,
        candidates,
        originalUrl: cleanStr(a.originalUrl) || (idx === 0 ? cleanStr(msg.originalImageUrl) : '') || candidates[0] || undefined,
        caption: cleanStr(a.caption || msg.mediaCaption) || undefined,
        width: Number.isFinite(Number(a.width)) && Number(a.width) > 0 ? Number(a.width) : undefined,
        height: Number.isFinite(Number(a.height)) && Number(a.height) > 0 ? Number(a.height) : undefined,
        filename: cleanStr(a.filename || msg.filename) || undefined,
      });
    });
    return items;
  }

  // Single top-level photo fields
  const candidates: string[] = [];
  pushUnique(candidates, msg.persistedImageUrl, opts);
  pushUnique(candidates, msg.stableImageUrl, opts);
  pushUnique(candidates, msg.permanentImageUrl, opts);
  pushUnique(candidates, msg.cachedImageUrl, opts);
  if (cleanStr(msg.mediaType).toLowerCase().includes('image') || cleanStr(msg.mediaType).toLowerCase().includes('photo')) {
    pushUnique(candidates, msg.mediaPersistedUrl, opts);
  }
  pushUnique(candidates, msg.imageUrl, opts);
  pushUnique(candidates, msg.commentAttachmentUrl, opts);
  const mediaUrl = cleanStr(msg.mediaUrl);
  if (
    mediaUrl &&
    (cleanStr(msg.mediaType).toLowerCase().includes('image') ||
      cleanStr(msg.mediaType).toLowerCase().includes('photo') ||
      mediaUrl.startsWith('data:image/') ||
      IMAGE_EXT_RE.test(mediaUrl))
  ) {
    pushUnique(candidates, mediaUrl, opts);
  }
  pushUnique(candidates, msg.originalImageUrl, opts);

  const msgTypeLow = cleanStr(msg.messageType).toLowerCase();
  const isPhotoPlaceholder =
    msgTypeLow === 'image' ||
    msgTypeLow === 'photo' ||
    PHOTO_PLACEHOLDER_RE.test(cleanStr(msg.text));

  if (candidates.length > 0 || isPhotoPlaceholder) {
    items.push({
      id: `${msg.id}-img-0`,
      candidates,
      originalUrl: cleanStr(msg.originalImageUrl) || candidates[0] || undefined,
      caption: cleanStr(msg.mediaCaption) || undefined,
      filename: cleanStr(msg.filename) || undefined,
    });
  }

  return items;
}

/**
 * Strips redundant placeholder strings (`[ছবি]`, `সংযুক্ত ছবি`, `[ভয়েস বার্তা]`)
 * when a media component is already rendered, while keeping genuine captions/text intact.
 */
export function stripMediaPlaceholderText(
  rawText: string | undefined,
  hasVoice: boolean,
  hasPhoto: boolean,
  transcriptText?: string
): string {
  const txt = String(rawText || '').trim();
  if (!txt) return '';
  if (hasPhoto && PHOTO_PLACEHOLDER_RE.test(txt)) return '';
  if (hasVoice) {
    if (VOICE_PLACEHOLDER_RE.test(txt)) return '';
    if (/^\s*\[ভয়েস\s*বার্তা\]\s*\n+/i.test(txt)) {
      const rest = txt.replace(/^\s*\[ভয়েস\s*বার্তা\]\s*\n+/i, '').trim();
      if (!rest || (transcriptText && rest === transcriptText.trim())) return '';
      return rest;
    }
    if (transcriptText && txt === transcriptText.trim()) return '';
  }
  return txt;
}

export function formatMediaDuration(secs?: number | null): string {
  if (typeof secs !== 'number' || !Number.isFinite(secs) || secs <= 0) {
    return '--:--';
  }
  const total = Math.floor(secs);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function formatMediaElapsed(secs?: number | null): string {
  if (typeof secs !== 'number' || !Number.isFinite(secs) || secs < 0) {
    return '0:00';
  }
  const total = Math.floor(secs);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/**
 * Safe one-line preview for the conversation list. Never emits raw URLs.
 */
export function resolveMessagePreviewMedia(
  msg?: ChatBotMessage | null,
  channel?: string
): MessagePreviewMedia {
  if (!msg) return { kind: 'none', labelBn: '', cleanText: 'কোনো মেসেজ নেই' };
  const voice = resolveMessageVoice(msg, channel);
  const photos = resolveMessagePhotos(msg, channel);
  const stripped = stripMediaPlaceholderText(
    msg.text,
    voice.hasVoice,
    photos.length > 0,
    voice.transcriptText
  )
    .replace(/\*\*/g, '')
    .replace(RAW_URL_RE, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (voice.hasVoice) {
    return {
      kind: 'voice',
      labelBn: 'ভয়েস মেসেজ',
      cleanText: voice.transcriptText
        ? voice.transcriptText.replace(/\s+/g, ' ').trim()
        : stripped || 'ভয়েস মেসেজ',
    };
  }
  if (photos.length > 0) {
    return {
      kind: 'photo',
      labelBn: 'ছবি',
      cleanText: stripped || 'ছবি',
    };
  }
  return {
    kind: 'none',
    labelBn: '',
    cleanText: stripped || 'মেসেজ',
  };
}
