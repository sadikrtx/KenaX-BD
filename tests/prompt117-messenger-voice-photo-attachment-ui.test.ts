import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { ChatBotMessage } from '../src/types';
import {
  formatMediaDuration,
  formatMediaElapsed,
  resolveDirectOrProxyMediaUrl,
  resolveMessagePhotos,
  resolveMessagePreviewMedia,
  resolveMessageVoice,
  stripMediaPlaceholderText,
  type ExtendedMediaMessage,
} from '../src/lib/chatMediaHelpers.ts';

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeMsg(overrides: Partial<ExtendedMediaMessage>): ChatBotMessage {
  return {
    id: 'msg-1',
    sender: 'customer',
    text: '',
    timestamp: '2026-12-31T10:15:00.000Z',
    ...overrides,
  } as ChatBotMessage;
}

function run() {
  // 1. Messenger CDN & Worker /api/chat-media/ URLs MUST NOT be rewritten through WhatsApp proxy
  assert.equal(
    resolveDirectOrProxyMediaUrl('https://kenax-bd.sadikrtx3060.workers.dev/api/chat-media/abc123', {
      channel: 'messenger',
    }),
    'https://kenax-bd.sadikrtx3060.workers.dev/api/chat-media/abc123'
  );
  assert.equal(
    resolveDirectOrProxyMediaUrl('https://scontent.fbcdn.net/v/t1.15752-9/photo.jpg?oh=123', {
      channel: 'messenger',
    }),
    'https://scontent.fbcdn.net/v/t1.15752-9/photo.jpg?oh=123'
  );
  assert.match(
    resolveDirectOrProxyMediaUrl('https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1', {
      channel: 'whatsapp',
    }),
    /^\/api\/whatsapp\/media-proxy\?/
  );

  // 2. Voice URL fallback priority: persisted/stable first -> attachments persisted -> audioUrl -> originalUrl
  const voiceMsg = makeMsg({
    id: 'v-1',
    audioUrl: 'https://cdn.fbsbx.com/expired.mp4',
    persistedAudioUrl: 'https://kenax-bd.sadikrtx3060.workers.dev/api/chat-media/voice-99',
    attachments: [
      {
        type: 'audio',
        url: 'https://kenax-bd.sadikrtx3060.workers.dev/api/chat-media/voice-99',
        originalUrl: 'https://cdn.fbsbx.com/orig.mp4',
        persisted: true,
        duration: 23,
      },
    ],
    transcript: 'Vai eitar dam koto?',
    text: '[ভয়েস বার্তা]\nVai eitar dam koto?',
  });
  const resolvedVoice = resolveMessageVoice(voiceMsg, 'messenger');
  assert.equal(resolvedVoice.hasVoice, true);
  assert.equal(
    resolvedVoice.candidates[0],
    'https://kenax-bd.sadikrtx3060.workers.dev/api/chat-media/voice-99'
  );
  assert.ok(resolvedVoice.candidates.includes('https://cdn.fbsbx.com/expired.mp4'));
  assert.ok(resolvedVoice.candidates.includes('https://cdn.fbsbx.com/orig.mp4'));
  assert.equal(resolvedVoice.durationSec, 23);
  assert.equal(resolvedVoice.transcriptStatus, 'ready');
  assert.equal(resolvedVoice.transcriptText, 'Vai eitar dam koto?', 'Banglish transcript kept verbatim');

  // 3. Expired voice (no URL candidates) still shows transcript cleanly
  const expiredVoiceWithTranscript = makeMsg({
    id: 'v-expired',
    audioUrl: '',
    transcript: 'ভাই এই ঘড়িটা স্টকে আছে?',
    text: '[ভয়েস বার্তা]\nভাই এই ঘড়িটা স্টকে আছে?',
  });
  const resExp = resolveMessageVoice(expiredVoiceWithTranscript, 'messenger');
  assert.equal(resExp.hasVoice, true);
  assert.equal(resExp.candidates.length, 0);
  assert.equal(resExp.transcriptStatus, 'ready');
  assert.equal(resExp.transcriptText, 'ভাই এই ঘড়িটা স্টকে আছে?');
  assert.equal(
    stripMediaPlaceholderText(expiredVoiceWithTranscript.text, true, false, resExp.transcriptText),
    '',
    'duplicate [ভয়েস বার্তা] transcript text must be stripped'
  );

  // 4. Transcript pending / failed honest states
  const pendingTr = resolveMessageVoice(makeMsg({ audioUrl: 'https://example.com/a.mp3', transcriptPending: true }), 'messenger');
  assert.equal(pendingTr.transcriptStatus, 'pending');
  const failedTr = resolveMessageVoice(makeMsg({ audioUrl: 'https://example.com/a.mp3', transcriptError: 'timeout' }), 'messenger');
  assert.equal(failedTr.transcriptStatus, 'failed');

  // 5. Photo resolution: persisted first, multi-photo grouping preserved, placeholder stripped
  const multiPhotoMsg = makeMsg({
    id: 'p-multi',
    text: 'সংযুক্ত ছবি',
    attachments: [
      {
        type: 'image',
        url: 'https://kenax-bd.sadikrtx3060.workers.dev/api/chat-media/img-1',
        originalUrl: 'https://scontent.fbcdn.net/img-1.jpg',
        persisted: true,
      },
      {
        type: 'image',
        url: 'https://kenax-bd.sadikrtx3060.workers.dev/api/chat-media/img-2',
        originalUrl: 'https://scontent.fbcdn.net/img-2.jpg',
        persisted: true,
      },
    ],
  });
  const photos = resolveMessagePhotos(multiPhotoMsg, 'messenger');
  assert.equal(photos.length, 2);
  assert.equal(photos[0].candidates[0], 'https://kenax-bd.sadikrtx3060.workers.dev/api/chat-media/img-1');
  assert.equal(photos[0].candidates[1], 'https://scontent.fbcdn.net/img-1.jpg');
  assert.equal(stripMediaPlaceholderText('সংযুক্ত ছবি', false, true), '', 'photo-only placeholder must not render empty text bubble');
  assert.equal(stripMediaPlaceholderText('এই মডেলটা লাগবে', false, true), 'এই মডেলটা লাগবে', 'real caption stays intact');

  // 6. Photo placeholder with no URL still surfaces unavailable card
  const missingPhoto = resolveMessagePhotos(makeMsg({ id: 'p-empty', text: '[ছবি]' }), 'messenger');
  assert.equal(missingPhoto.length, 1);
  assert.equal(missingPhoto[0].candidates.length, 0);

  // 7. Honest duration formatting
  assert.equal(formatMediaDuration(undefined), '--:--');
  assert.equal(formatMediaDuration(0), '--:--');
  assert.equal(formatMediaDuration(23), '0:23');
  assert.equal(formatMediaDuration(75), '1:15');
  assert.equal(formatMediaElapsed(7), '0:07');

  // 8. List preview clean labels with zero raw URL leaks
  const vp = resolveMessagePreviewMedia(makeMsg({ audioUrl: 'https://cdn.example.com/secret.ogg' }), 'messenger');
  assert.equal(vp.kind, 'voice');
  assert.equal(vp.cleanText, 'ভয়েস মেসেজ');
  const pp = resolveMessagePreviewMedia(makeMsg({ imageUrl: 'https://cdn.example.com/img.jpg', text: 'https://cdn.example.com/img.jpg' }), 'messenger');
  assert.equal(pp.kind, 'photo');
  assert.equal(pp.cleanText, 'ছবি');
  assert.doesNotMatch(pp.cleanText, /https?:\/\//);

  // 9. Static component verification
  const mediaUiSrc = readText('src/components/admin/chatbot/ChatMediaAttachments.tsx');
  assert.doesNotMatch(mediaUiSrc, /crossOrigin="anonymous"/i, 'audio must not force crossOrigin anonymous');
  assert.doesNotMatch(mediaUiSrc, /Math\.random\(/, 'must not use fake random waveform heights');
  assert.match(mediaUiSrc, /ভয়েস মেসেজটি এখন আর পাওয়া যাচ্ছে না/);
  assert.match(mediaUiSrc, /ছবিটি এখন আর পাওয়া যাচ্ছে না/);
  assert.match(mediaUiSrc, /ট্রান্সক্রিপ্ট তৈরি হচ্ছে…/);
  assert.match(mediaUiSrc, /ট্রান্সক্রিপ্ট তৈরি করা যায়নি/);
  assert.match(mediaUiSrc, /ক্রেতার পাঠানো ছবি/);
  assert.match(mediaUiSrc, /w-10 h-10 rounded-full/);
  assert.match(mediaUiSrc, /from-\[#F97316\]/);
  assert.match(mediaUiSrc, /ArrowLeft/);
  assert.match(mediaUiSrc, /ArrowRight/);
  assert.match(mediaUiSrc, /Escape/);
  assert.match(mediaUiSrc, /8000/);

  const panelSrc = readText('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  const rowPrimitivesSrc = readText('src/components/admin/chatbot/InboxSortAndRowPrimitives.tsx');
  const combinedInboxSrc = `${panelSrc}\n${rowPrimitivesSrc}`;
  assert.match(panelSrc, /ChatVoiceMessagePlayer/);
  assert.match(panelSrc, /ChatPhotoAttachmentGrid/);
  assert.match(panelSrc, /ChatPhotoLightboxModal/);
  assert.match(panelSrc, /stopAllChatVoicePlayback/);
  assert.match(combinedInboxSrc, /preview\.mediaKind === 'voice'/);
  assert.match(combinedInboxSrc, /preview\.mediaKind === 'photo'/);

  // Ensure storefront chat untouched (still uses ChatProductCardRow storefront mode)
  const customerChatSrc = readText('src/components/CustomerFloatingChat.tsx');
  assert.doesNotMatch(customerChatSrc, /ChatMediaAttachments/);

  // Ensure quick replies untouched
  const quickRepliesSrc = readText('src/lib/chatQuickReplies.ts');
  assert.match(quickRepliesSrc, /৮০ টাকা/);
  assert.match(quickRepliesSrc, /১৩০ টাকা/);

  console.log('Prompt 117 Messenger voice & photo attachment UI tests PASSED');
}

run();
