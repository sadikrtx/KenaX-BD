import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ChatMediaUnavailableCard,
  type ChatLightboxState,
} from './ChatMediaAttachments';

export const ChatPhotoLightboxModal: React.FC<{
  state: ChatLightboxState | null;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
}> = ({ state, onClose, onChangeIndex }) => {
  const [zoom, setZoom] = useState(1);
  const [imgFailed, setImgFailed] = useState(false);
  const [candidateIdx, setCandidateIdx] = useState(0);

  const photo = state ? state.photos[state.index] : undefined;
  const hasMultiple = Boolean(state && state.photos.length > 1);
  const currentSrc = photo ? photo.candidates[candidateIdx] || '' : '';

  useEffect(() => {
    setZoom(1);
    setImgFailed(!photo || photo.candidates.length === 0);
    setCandidateIdx(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.index, photo?.id]);

  useEffect(() => {
    if (!state) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (hasMultiple && e.key === 'ArrowLeft') {
        onChangeIndex((state.index - 1 + state.photos.length) % state.photos.length);
      } else if (hasMultiple && e.key === 'ArrowRight') {
        onChangeIndex((state.index + 1) % state.photos.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, hasMultiple, onClose, onChangeIndex]);

  if (!state || !photo) return null;

  const downloadableUrl = photo.originalUrl || currentSrc || '';

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ছবি প্রিভিউ"
      data-testid="chat-photo-lightbox"
      onClick={onClose}
      className="fixed inset-0 z-[9999] bg-black/88 backdrop-blur-sm flex flex-col justify-between p-3 sm:p-5 select-none"
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between gap-3 text-white shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif]">
          <p className="text-[14px] font-semibold truncate">{state.senderName}</p>
          <p className="text-[11.5px] text-white/70 tabular-nums">{state.timestampLabel}</p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!imgFailed && (
            <>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                aria-label="ছোট করুন"
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                aria-label="বড় করুন"
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </>
          )}
          {downloadableUrl && !imgFailed && (
            <a
              href={downloadableUrl}
              target="_blank"
              rel="noopener noreferrer"
              download={photo.filename || true}
              aria-label="মূল ছবি খুলুন বা ডাউনলোড করুন"
              title="মূল ছবি খুলুন"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              {downloadableUrl.startsWith('data:') ? (
                <Download className="w-4 h-4" />
              ) : (
                <ExternalLink className="w-4 h-4" />
              )}
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            data-testid="chat-lightbox-close-btn"
            aria-label="বন্ধ করুন"
            className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors ml-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Center Image */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-auto py-3 px-2 sm:px-6">
        {hasMultiple && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChangeIndex((state.index - 1 + state.photos.length) % state.photos.length);
            }}
            aria-label="আগের ছবি"
            className="absolute left-1 sm:left-3 z-10 w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <div
          className="flex items-center justify-center max-w-full max-h-full"
          onClick={(e) => e.stopPropagation()}
        >
          {imgFailed || !currentSrc ? (
            <ChatMediaUnavailableCard
              kind="photo"
              timestampLabel={state.timestampLabel}
              className="max-w-xs"
            />
          ) : (
            <img
              src={currentSrc}
              alt={state.isCustomer ? 'ক্রেতার পাঠানো ছবি' : 'পাঠানো ছবি'}
              referrerPolicy="no-referrer"
              onError={() => {
                if (candidateIdx + 1 < photo.candidates.length) {
                  setCandidateIdx((prev) => prev + 1);
                } else {
                  setImgFailed(true);
                }
              }}
              style={{ transform: `scale(${zoom})` }}
              className="max-h-[calc(100dvh-140px)] max-w-[calc(100vw-32px)] sm:max-w-[calc(100vw-88px)] object-contain rounded-xl transition-transform duration-200 shadow-2xl"
            />
          )}
        </div>

        {hasMultiple && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChangeIndex((state.index + 1) % state.photos.length);
            }}
            aria-label="পরের ছবি"
            className="absolute right-1 sm:right-3 z-10 w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Caption / Counter */}
      <div
        className="text-center text-white/80 text-[12px] font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] min-h-[18px] shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {photo.caption || (hasMultiple ? `${state.index + 1} / ${state.photos.length}` : '')}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};

export default ChatPhotoLightboxModal;
