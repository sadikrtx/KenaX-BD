import React, { useState, useEffect, useRef } from 'react';
import {
  Wrench,
  Clock,
  Phone,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import type { SiteSettings } from '../types/index.ts';
import { KenaXLogo } from './KenaXLogo.tsx';
import {
  migrateMaintenanceSettings,
  computeMaintenanceCountdown,
  formatMaintenanceBanglaDateTime,
  getMaintenanceStoreProfileContact,
} from '../utils/maintenanceEngine.ts';
import { saveSettingsToDB, getSettingsFromDB } from '../lib/firebase.ts';

interface MaintenanceModalProps {
  siteSettings: SiteSettings;
  onOpenAdminLogin?: () => void;
  onUpdateSettings?: (newSettings: SiteSettings) => Promise<void> | void;
  /** True when rendered inside the Admin Tab preview or confirmation thumbnail (disables visit counting, auto-reopen reload, and noindex tampering) */
  isPreview?: boolean;
  /** Override settings during unsaved admin preview */
  previewMaintenanceOverride?: Partial<SiteSettings['maintenanceMode']>;
  /** Compact thumbnail scale for Turn-ON confirmation dialog */
  isThumbnail?: boolean;
  /** Force mobile single-column layout when inside Admin 360px preview */
  previewForceMobile?: boolean;
  /** Optional callback when auto-reopen detects maintenance turned off */
  onAutoReopenDetected?: () => void;
}

export const MaintenanceModal: React.FC<MaintenanceModalProps> = ({
  siteSettings,
  isPreview = false,
  previewMaintenanceOverride,
  isThumbnail = false,
  previewForceMobile = false,
  onAutoReopenDetected,
}) => {
  const mergedRaw = {
    ...(siteSettings.maintenanceMode || {}),
    ...(previewMaintenanceOverride || {}),
  };
  const { after: maintenance } = migrateMaintenanceSettings(mergedRaw);

  const title = maintenance.title?.trim() || 'দোকানে কিছুক্ষণ রক্ষণাবেক্ষণের কাজ চলছে';
  const message =
    maintenance.message?.trim() ||
    maintenance.bengaliMessage?.trim() ||
    'আপনাদের আরও ভালো অভিজ্ঞতা দিতে আমরা দোকানে সংক্ষিপ্ত কাজ করছি। খুব শীঘ্রই আমরা আবার ফিরছি — আমাদের সাথে থাকার জন্য ধন্যবাদ।';

  const targetReturnIso =
    maintenance.expectedReturnAt?.trim() ||
    maintenance.scheduleEnd?.trim() ||
    '';

  const contact = getMaintenanceStoreProfileContact(siteSettings);

  // Live countdown ticker (ticks every 1 second when a return date-time is set)
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    if (!targetReturnIso) return;
    const interval = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(interval);
  }, [targetReturnIso]);

  const countdown = computeMaintenanceCountdown(targetReturnIso, now);

  // AA8. NOINDEX: the maintenance page carries a noindex directive while served, so search engines do not index it.
  useEffect(() => {
    if (isPreview || isThumbnail) return;
    let robotsMeta = document.querySelector(
      'meta[name="robots"]'
    ) as HTMLMetaElement | null;
    const prevContent = robotsMeta ? robotsMeta.getAttribute('content') : null;
    const createdByUs = !robotsMeta;

    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.setAttribute('name', 'robots');
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.setAttribute('content', 'noindex, nofollow');

    return () => {
      if (!robotsMeta) return;
      if (createdByUs) {
        robotsMeta.remove();
      } else if (prevContent !== null) {
        robotsMeta.setAttribute('content', prevContent);
      } else {
        robotsMeta.removeAttribute('content');
      }
    };
  }, [isPreview, isThumbnail]);

  // AA6. VISIT COUNTER: while maintenance is on, count how many visitors reached the maintenance page
  const visitRecordedRef = useRef(false);
  useEffect(() => {
    if (isPreview || isThumbnail || visitRecordedRef.current) return;
    visitRecordedRef.current = true;

    const sessionKey = `kenax_maint_visit_${
      maintenance.activatedAt || 'active'
    }`;
    try {
      if (sessionStorage.getItem(sessionKey)) {
        return;
      }
      sessionStorage.setItem(sessionKey, '1');
    } catch {
      // ignore storage errors
    }

    const nextCount = (maintenance.currentSessionVisitCount || 0) + 1;
    saveSettingsToDB({
      maintenanceMode: {
        ...maintenance,
        currentSessionVisitCount: nextCount,
      },
    }).catch(() => {});
  }, [isPreview, isThumbnail, maintenance]);

  // AA7. AUTO-REOPEN: the customer maintenance page checks the state quietly and reloads into the store by itself the moment maintenance turns off
  useEffect(() => {
    if (isPreview || isThumbnail) return;

    const checkIfTurnedOff = async () => {
      try {
        // 1. Check if scheduled end time has already passed
        if (maintenance.scheduleEnd) {
          const endMs = new Date(maintenance.scheduleEnd).getTime();
          if (Number.isFinite(endMs) && Date.now() >= endMs) {
            onAutoReopenDetected?.();
            window.location.reload();
            return;
          }
        }
        // 2. Quietly poll stored settings from DB in case realtime listener was delayed
        const fresh = await getSettingsFromDB();
        if (fresh && fresh.maintenanceMode && !fresh.maintenanceMode.enabled) {
          onAutoReopenDetected?.();
          window.location.reload();
        }
      } catch {
        // quiet check — never show error codes
      }
    };

    const pollTimer = setInterval(checkIfTurnedOff, 6000);
    return () => clearInterval(pollTimer);
  }, [isPreview, isThumbnail, maintenance.scheduleEnd, onAutoReopenDetected]);

  const customLogoUrl =
    siteSettings.customLogoUrl || siteSettings.customLogo || '';

  const cardContent = (
    <div
      data-testid="customer-maintenance-card"
      className={`w-full bg-white border border-[#EDE7DD] text-[#1B1B1B] shadow-[0_12px_40px_-12px_rgba(27,27,27,0.1)] ${
        isThumbnail
          ? 'rounded-2xl p-4 space-y-3 text-center'
          : isPreview
          ? previewForceMobile
            ? 'rounded-2xl p-5 flex flex-col justify-center space-y-4 text-center'
            : 'max-w-lg rounded-3xl p-6 sm:p-9 flex flex-col justify-center space-y-5 text-center'
          : 'min-h-screen sm:min-h-0 sm:max-w-lg sm:rounded-3xl p-5 sm:p-10 flex flex-col justify-center space-y-6 text-center'
      }`}
    >
      {/* Store Logo (from Store Profile) */}
      <div className="flex justify-center">
        {customLogoUrl ? (
          <img
            src={customLogoUrl}
            alt={siteSettings.siteName || 'KenaX BD'}
            className={`${
              isThumbnail ? 'h-7' : previewForceMobile ? 'h-9' : 'h-10 sm:h-12'
            } w-auto object-contain`}
          />
        ) : (
          <KenaXLogo size={isThumbnail ? 'sm' : 'md'} />
        )}
      </div>

      {/* One gentle icon/illustration */}
      <div className="flex justify-center">
        <div
          className={`${
            isThumbnail
              ? 'w-10 h-10 rounded-xl'
              : previewForceMobile
              ? 'w-14 h-14 rounded-2xl'
              : 'w-16 h-16 sm:w-20 sm:h-20 rounded-2xl'
          } bg-[#FFF9EC] border border-[#F2A007]/30 text-[#0F766E] flex items-center justify-center shadow-xs`}
        >
          <Wrench
            className={
              isThumbnail
                ? 'w-5 h-5 text-[#F2A007]'
                : previewForceMobile
                ? 'w-7 h-7 text-[#F2A007]'
                : 'w-8 h-8 sm:w-9 sm:h-9 text-[#F2A007]'
            }
          />
        </div>
      </div>

      {/* Owner's শিরোনাম and বার্তা */}
      <div className={isThumbnail ? 'space-y-1' : 'space-y-2.5'}>
        <h1
          data-testid="maintenance-customer-title"
          className={`font-bold text-[#1B1B1B] leading-snug tracking-tight break-words ${
            isThumbnail
              ? 'text-sm'
              : previewForceMobile
              ? 'text-lg'
              : 'text-xl sm:text-2xl'
          }`}
        >
          {title}
        </h1>
        <p
          data-testid="maintenance-customer-message"
          className={`text-[#5C5A57] leading-relaxed max-w-md mx-auto break-words ${
            isThumbnail
              ? 'text-xs line-clamp-2'
              : previewForceMobile
              ? 'text-xs leading-relaxed'
              : 'text-sm sm:text-base'
          }`}
        >
          {message}
        </p>
      </div>

      {/* Expected Return Time + Live Countdown when set */}
      {targetReturnIso && (
        <div
          data-testid="maintenance-countdown-box"
          className={`rounded-2xl bg-[#FFF9EC] border border-[#F2A007]/40 ${
            isThumbnail ? 'p-2.5 space-y-1' : 'p-3.5 sm:p-4 space-y-1.5'
          }`}
        >
          <div className="inline-flex flex-wrap items-center justify-center gap-1.5 text-xs font-bold text-[#92400E]">
            <Clock className="w-3.5 h-3.5 text-[#F2A007] shrink-0" />
            <span>
              আশা করা যায় ফিরবে: {formatMaintenanceBanglaDateTime(targetReturnIso)}
            </span>
          </div>
          {countdown.hasTarget && !countdown.isExpired && (
            <div
              data-testid="maintenance-live-countdown"
              className={`font-extrabold text-[#0F766E] tracking-tight ${
                isThumbnail ? 'text-xs' : 'text-sm sm:text-base'
              }`}
            >
              বাকি সময়: {countdown.formattedBn}
            </div>
          )}
        </div>
      )}

      {/* Two Big Buttons — কল করুন and WhatsApp (Store Profile numbers, wa.me link, never auto-sends) */}
      <div
        className={`grid ${
          previewForceMobile ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
        } ${isThumbnail ? 'gap-2 pt-1' : 'gap-2.5 sm:gap-3 pt-1'}`}
      >
        <a
          data-testid="maintenance-call-btn"
          href={contact.telHref}
          onClick={(e) => {
            if (isPreview || isThumbnail) e.preventDefault();
          }}
          className={`w-full rounded-2xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold flex items-center justify-center gap-2.5 transition-colors shadow-xs ${
            isThumbnail
              ? 'py-2 px-3 text-xs min-h-[36px]'
              : 'py-3.5 px-5 text-sm sm:text-base min-h-[48px]'
          }`}
        >
          <Phone className={isThumbnail ? 'w-3.5 h-3.5 shrink-0' : 'w-4 h-4 shrink-0'} />
          <span>কল করুন</span>
        </a>

        <a
          data-testid="maintenance-whatsapp-btn"
          href={contact.waMeHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            if (isPreview || isThumbnail) e.preventDefault();
          }}
          className={`w-full rounded-2xl bg-[#ECFDF5] hover:bg-[#D1FAE5] text-[#065F46] border border-[#A7F3D0] font-bold flex items-center justify-center gap-2.5 transition-colors ${
            isThumbnail
              ? 'py-2 px-3 text-xs min-h-[36px]'
              : 'py-3.5 px-5 text-sm sm:text-base min-h-[48px]'
          }`}
        >
          <MessageCircle
            className={isThumbnail ? 'w-3.5 h-3.5 shrink-0' : 'w-4 h-4 shrink-0'}
          />
          <span>WhatsApp</span>
        </a>
      </div>

      {/* "আবার চেষ্টা করুন" button reloads */}
      {!isThumbnail && (
        <div className="pt-1">
          <button
            type="button"
            data-testid="maintenance-retry-btn"
            onClick={() => {
              if (!isPreview) {
                window.location.reload();
              }
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#FAF6F0] hover:bg-[#EDE7DD]/70 text-[#1B1B1B] border border-[#EDE7DD] text-xs sm:text-sm font-bold transition-colors cursor-pointer min-h-[44px]"
          >
            <RefreshCw className="w-4 h-4 text-[#0F766E]" />
            <span>আবার চেষ্টা করুন</span>
          </button>
        </div>
      )}
    </div>
  );

  // When rendered inside Admin preview or Turn-ON confirmation thumbnail
  if (isPreview || isThumbnail) {
    return (
      <div
        className={`w-full bg-[#FAF6F0] flex items-center justify-center ${
          isThumbnail ? 'p-2 rounded-2xl' : previewForceMobile ? 'p-3' : 'p-4 sm:p-8 rounded-2xl'
        }`}
      >
        {cardContent}
      </div>
    );
  }

  // Full customer page: desktop = centred card on a soft backdrop; mobile = full-screen, stacked, large tap targets, nothing clipped at 360px
  return (
    <div
      id="maintenance-mode-overlay"
      data-testid="storefront-maintenance-fullpage"
      className="fixed inset-0 z-[99999] bg-[#FAF6F0] text-[#1B1B1B] flex items-stretch sm:items-center justify-center p-0 sm:p-6 overflow-y-auto"
    >
      {cardContent}
    </div>
  );
};
