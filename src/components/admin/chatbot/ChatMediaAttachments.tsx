import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  ImageOff,
  Loader2,
  MicOff,
  Pause,
  Play,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatMediaDuration,
  formatMediaElapsed,
  type ResolvedPhotoItem,
  type ResolvedVoiceState,
} from '../../../lib/chatMediaHelpers';

const STOP_ALL_AUDIO_EVENT = 'kenax-stop-chat-voice-playback';
let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioId: string | null = null;

export function stopAllChatVoicePlayback(): void {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
    } catch {}
    activeAudioEl = null;
    activeAudioId = null;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(STOP_ALL_AUDIO_EVENT));
  }
}

export interface ChatLightboxState {
  photos: ResolvedPhotoItem[];
  index: number;
  senderName: string;
  timestampLabel: string;
  isCustomer: boolean;
}

export const ChatMediaUnavailableCard: React.FC<{
  kind: 'voice' | 'photo';
  timestampLabel?: string;
  className?: string;
}> = ({ kind, timestampLabel, className = '' }) => {
  const isVoice = kind === 'voice';
  return (
    <div
      data-testid={isVoice ? 'chat-voice-unavailable' : 'chat-photo-unavailable'}
      className={`rounded-2xl border border-dashed border-slate-300/90 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/55 px-3.5 py-3 flex items-center gap-3 font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] ${className}`}
    >
      <div className="w-9 h-9 rounded-xl bg-slate-200/75 dark:bg-slate-700/75 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0">
        {isVoice ? <MicOff className="w-4 h-4" /> : <ImageOff className="w-4 h-4" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-slate-600 dark:text-slate-300 leading-snug">
          {isVoice
            ? 'ভয়েস মেসেজটি এখন আর পাওয়া যাচ্ছে না'
            : 'ছবিটি এখন আর পাওয়া যাচ্ছে না'}
        </p>
        {timestampLabel && (
          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums">
            {timestampLabel}
          </p>
        )}
      </div>
    </div>
  );
};

export const ChatVoiceMessagePlayer: React.FC<{
  id: string;
  voice: ResolvedVoiceState;
  isCustomer: boolean;
  timestampLabel?: string;
  className?: string;
}> = ({ id, voice, isCustomer, timestampLabel, className = '' }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isUnavailable, setIsUnavailable] = useState(voice.candidates.length === 0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(voice.durationSec || 0);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);

  const currentSrc = voice.candidates[candidateIdx] || '';

  const clearStallTimer = () => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  };

  // Reset state if candidate URL list changes (e.g. fresh persisted URL arrives on poll)
  const candidatesKey = voice.candidates.join('|');
  useEffect(() => {
    setCandidateIdx(0);
    setIsUnavailable(voice.candidates.length === 0);
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(voice.durationSec || 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidatesKey, voice.durationSec]);

  const advanceOrFail = () => {
    clearStallTimer();
    setIsPlaying(false);
    setIsBuffering(false);
    if (activeAudioId === id) {
      activeAudioEl = null;
      activeAudioId = null;
    }
    setCandidateIdx((prev) => {
      if (prev + 1 < voice.candidates.length) {
        return prev + 1;
      }
      setIsUnavailable(true);
      return prev;
    });
  };

  // Listen to global stop event (fired when another track starts or thread changes)
  useEffect(() => {
    const onStopAll = () => {
      if (activeAudioId === id) return;
      const el = audioRef.current;
      if (el && !el.paused) {
        try {
          el.pause();
        } catch {}
      }
      setIsPlaying(false);
      setIsBuffering(false);
      clearStallTimer();
    };
    window.addEventListener(STOP_ALL_AUDIO_EVENT, onStopAll);
    return () => {
      window.removeEventListener(STOP_ALL_AUDIO_EVENT, onStopAll);
      clearStallTimer();
      const el = audioRef.current;
      if (el) {
        try {
          el.pause();
        } catch {}
      }
      if (activeAudioId === id) {
        activeAudioEl = null;
        activeAudioId = null;
      }
    };
  }, [id]);

  // Wire audio element events
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentSrc || isUnavailable) return;

    const handleLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      } else if (audio.duration === Infinity) {
        // Discover real duration for Opus/OGG streams without hanging
        const onSeeked = () => {
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            setDuration(audio.duration);
          }
          try {
            audio.currentTime = 0;
          } catch {}
        };
        audio.addEventListener('seeked', onSeeked, { once: true });
        try {
          audio.currentTime = 1e10;
        } catch {}
      }
    };

    const handleCanPlay = () => {
      clearStallTimer();
      setIsBuffering(false);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };

    const handleWaiting = () => {
      if (isPlaying) setIsBuffering(true);
    };

    const handleTimeUpdate = () => {
      setCurrentTime(audio.currentTime || 0);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };

    const handleEnded = () => {
      clearStallTimer();
      setIsPlaying(false);
      setIsBuffering(false);
      setCurrentTime(0);
      if (activeAudioId === id) {
        activeAudioEl = null;
        activeAudioId = null;
      }
    };

    const handleError = () => {
      advanceOrFail();
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('canplay', handleCanPlay);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    return () => {
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('canplay', handleCanPlay);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSrc, isUnavailable, id, isPlaying]);

  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !currentSrc || isUnavailable) return;

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      setIsBuffering(false);
      clearStallTimer();
      if (activeAudioId === id) {
        activeAudioEl = null;
        activeAudioId = null;
      }
      return;
    }

    // Pause any other playing voice note globally first
    if (activeAudioEl && activeAudioEl !== audio) {
      try {
        activeAudioEl.pause();
      } catch {}
    }
    activeAudioEl = audio;
    activeAudioId = id;
    window.dispatchEvent(new CustomEvent(STOP_ALL_AUDIO_EVENT));

    audio.playbackRate = playbackRate;
    setIsBuffering(true);
    clearStallTimer();
    // Never hang indefinitely on a dead/stalled signed URL
    stallTimerRef.current = window.setTimeout(() => {
      if (audio.readyState < 2) {
        advanceOrFail();
      }
    }, 8000);

    audio
      .play()
      .then(() => {
        clearStallTimer();
        setIsBuffering(false);
        setIsPlaying(true);
      })
      .catch(() => {
        advanceOrFail();
      });
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(e.target.value);
    if (!Number.isFinite(next)) return;
    setCurrentTime(next);
    if (audioRef.current) {
      try {
        audioRef.current.currentTime = next;
      } catch {}
    }
  };

  const handleCycleSpeed = () => {
    const order: Array<1 | 1.5 | 2> = [1, 1.5, 2];
    const next = order[(order.indexOf(playbackRate) + 1) % order.length];
    setPlaybackRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div className={`w-full min-w-[232px] max-w-[320px] space-y-2 ${className}`}>
      {isUnavailable ? (
        <ChatMediaUnavailableCard kind="voice" timestampLabel={timestampLabel} />
      ) : (
        <div
          data-testid="chat-voice-player"
          className={`rounded-2xl px-3 py-2.5 border flex items-center gap-2.5 transition-colors ${
            isCustomer
              ? 'bg-[#FFF9F4] dark:bg-slate-800/80 border-[#F2DFCE] dark:border-slate-700'
              : 'bg-white dark:bg-slate-800/90 border-[#EFE0D2] dark:border-slate-700'
          }`}
        >
          {/* No crossOrigin attribute: Messenger CDN & Worker media must play cleanly without CORS blocks */}
          <audio ref={audioRef} src={currentSrc} preload="metadata" />

          <button
            type="button"
            onClick={handleTogglePlay}
            data-testid="chat-voice-play-btn"
            aria-label={isPlaying ? 'ভয়েস বিরতি দিন' : 'ভয়েস চালান'}
            className="w-10 h-10 rounded-full shrink-0 flex items-center justify-center text-white bg-gradient-to-br from-[#F97316] via-[#EA580C] to-[#D9480F] hover:from-[#FB923C] hover:to-[#C2410C] shadow-[0_3px_10px_rgba(234,88,12,0.28)] active:scale-95 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/55 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-slate-900"
          >
            {isBuffering ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <div className="flex-1 min-w-0 flex flex-col gap-1.5">
            {/* Clean honest slim progress track with scrubber (no fake random waveform heights) */}
            <div className="relative h-5 flex items-center">
              <div className="w-full h-1.5 rounded-full bg-slate-200/90 dark:bg-slate-700 overflow-hidden pointer-events-none">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#F97316] to-[#EA580C] transition-[width] duration-100"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={duration > 0 ? duration : 0}
                step={0.1}
                value={duration > 0 ? Math.min(currentTime, duration) : 0}
                disabled={duration <= 0}
                onChange={handleSeek}
                aria-label="ভয়েস সময় পরিবর্তন করুন"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] font-['Plus_Jakarta_Sans','Hind_Siliguri',system-ui,sans-serif] text-[#64748B] dark:text-slate-400 tabular-nums leading-none">
              <span>
                {formatMediaElapsed(currentTime)} / {formatMediaDuration(duration)}
              </span>
              <button
                type="button"
                onClick={handleCycleSpeed}
                data-testid="chat-voice-speed-btn"
                aria-label={`প্লেব্যাক গতি পরিবর্তন করুন (বর্তমান ${playbackRate}x)`}
                className="px-1.5 py-0.5 rounded-md bg-white/90 dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-600 text-[10.5px] font-semibold text-[#475569] dark:text-slate-200 hover:border-[#EA580C]/50 hover:text-[#EA580C] transition-colors cursor-pointer"
              >
                {playbackRate}x
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transcript stays readable directly below player EVEN IF audio expired */}
      {voice.transcriptStatus === 'ready' && voice.transcriptText && (
        <blockquote
          data-testid="chat-voice-transcript"
          className="rounded-xl bg-slate-50/90 dark:bg-slate-800/55 border-l-2 border-[#EA580C]/70 px-3 py-2 font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] text-[13.5px] leading-[1.55] text-[#334155] dark:text-slate-200 whitespace-pre-wrap break-words"
        >
          {voice.transcriptText}
        </blockquote>
      )}
      {voice.transcriptStatus === 'pending' && (
        <p className="px-2 text-[12px] font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] text-slate-400 dark:text-slate-500">
          ট্রান্সক্রিপ্ট তৈরি হচ্ছে…
        </p>
      )}
      {voice.transcriptStatus === 'failed' && (
        <p className="px-2 text-[12px] font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] text-slate-400 dark:text-slate-500">
          ট্রান্সক্রিপ্ট তৈরি করা যায়নি
        </p>
      )}
    </div>
  );
};

const ChatPhotoThumbnailItem: React.FC<{
  photo: ResolvedPhotoItem;
  isCustomer: boolean;
  timestampLabel?: string;
  compactGrid?: boolean;
  onOpen: () => void;
  onImageLoaded?: () => void;
}> = ({ photo, isCustomer, timestampLabel, compactGrid = false, onOpen, onImageLoaded }) => {
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(photo.candidates.length === 0);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const candidatesKey = photo.candidates.join('|');
  useEffect(() => {
    setCandidateIdx(0);
    setFailed(photo.candidates.length === 0);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidatesKey]);

  const currentSrc = photo.candidates[candidateIdx] || '';

  if (failed || !currentSrc) {
    return <ChatMediaUnavailableCard kind="photo" timestampLabel={timestampLabel} />;
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="chat-photo-thumbnail"
      aria-label="ছবি বড় করে দেখুন"
      className={`group relative flex items-center justify-center rounded-2xl overflow-hidden border border-[#E5EAF1] dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800/80 shadow-[0_2px_8px_rgba(15,23,42,0.06)] hover:shadow-[0_6px_16px_rgba(15,23,42,0.12)] transition-shadow cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/50 ${
        compactGrid
          ? 'w-full aspect-square max-h-[168px]'
          : `w-auto max-w-[min(280px,72vw)] sm:max-w-[320px] max-h-[360px] ${
              loaded ? 'min-w-[84px] min-h-[72px]' : 'w-[220px] sm:w-[248px] h-[176px]'
            }`
      }`}
    >
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-slate-100 via-slate-200/70 to-slate-100 dark:from-slate-800 dark:via-slate-700/60 dark:to-slate-800 animate-pulse"
        />
      )}
      <img
        ref={imgRef}
        src={currentSrc}
        alt={isCustomer ? 'ক্রেতার পাঠানো ছবি' : 'পাঠানো ছবি'}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => {
          setLoaded(true);
          onImageLoaded?.();
        }}
        onError={() => {
          if (candidateIdx + 1 < photo.candidates.length) {
            setCandidateIdx((prev) => prev + 1);
            setLoaded(false);
          } else {
            setFailed(true);
          }
        }}
        className={`${
          compactGrid
            ? 'w-full h-full object-contain'
            : 'block w-auto h-auto max-w-full max-h-[360px] object-contain'
        } transition-all duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
      />
    </button>
  );
};

export const ChatPhotoAttachmentGrid: React.FC<{
  photos: ResolvedPhotoItem[];
  isCustomer: boolean;
  timestampLabel?: string;
  onOpenLightbox: (index: number) => void;
  onImageLoaded?: () => void;
}> = ({ photos, isCustomer, timestampLabel, onOpenLightbox, onImageLoaded }) => {
  if (!photos.length) return null;
  if (photos.length === 1) {
    return (
      <div className="space-y-1">
        <ChatPhotoThumbnailItem
          photo={photos[0]}
          isCustomer={isCustomer}
          timestampLabel={timestampLabel}
          onOpen={() => onOpenLightbox(0)}
          onImageLoaded={onImageLoaded}
        />
        {photos[0].caption && (
          <p className="text-[12px] text-[#64748B] dark:text-slate-400 font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] px-0.5">
            {photos[0].caption}
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-1.5 w-full max-w-[min(320px,78vw)]">
      {photos.map((photo, idx) => (
        <ChatPhotoThumbnailItem
          key={photo.id}
          photo={photo}
          isCustomer={isCustomer}
          timestampLabel={timestampLabel}
          compactGrid
          onOpen={() => onOpenLightbox(idx)}
          onImageLoaded={onImageLoaded}
        />
      ))}
    </div>
  );
};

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
