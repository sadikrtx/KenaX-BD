import React from 'react';
import {
  APP_ENV,
  ENV_BADGE_LABEL,
  IS_PRODUCTION_ENV,
  IS_TEST_ENV,
  TEST_BANNER_TEXT_BN,
} from '../lib/appEnv.ts';

/**
 * Slim fixed TEST environment top bar (Marigold #F2A007 background, dark slate bold text).
 * - Renders ONLY when APP_ENV === 'test' (NEVER rendered in production).
 * - Renders an identical-height spacer in normal document flow so it NEVER overlaps
 *   the Storefront header, Admin header, Landing Page header, or page content.
 * - Height: 36px on mobile (h-9), 32px on desktop (md:h-8), single-line at 360px.
 */
export const TestEnvironmentBanner: React.FC = () => {
  if (!IS_TEST_ENV) return null;

  return (
    <>
      <div
        data-testid="test-environment-banner"
        data-app-env={APP_ENV}
        role="status"
        aria-live="polite"
        className="fixed top-0 left-0 right-0 z-[200] h-9 md:h-8 bg-[#F2A007] border-b border-amber-700/25 flex items-center justify-center px-2 select-none print:hidden"
      >
        <span className="text-[11px] sm:text-xs font-extrabold text-slate-900 tracking-tight whitespace-nowrap leading-none">
          {TEST_BANNER_TEXT_BN}
        </span>
      </div>
      <div
        aria-hidden="true"
        data-testid="test-environment-banner-spacer"
        className="h-9 md:h-8 w-full shrink-0 print:hidden"
      />
    </>
  );
};

interface EnvironmentBadgeProps {
  className?: string;
  testId?: string;
}

/**
 * Compact environment pill badge shown in Admin Header (and Sidebar brand) on both
 * mobile and desktop in identical position and size:
 * - test: amber pill "TEST"
 * - production: green pill "LIVE"
 */
export const EnvironmentBadge: React.FC<EnvironmentBadgeProps> = ({
  className = '',
  testId = 'admin-env-badge',
}) => {
  return (
    <span
      data-testid={testId}
      data-app-env={APP_ENV}
      title={
        IS_PRODUCTION_ENV
          ? 'Production Environment (kenaxbd.web.app)'
          : 'Test Environment (gen-lang-client-0077501500)'
      }
      className={`inline-flex items-center justify-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold tracking-wider uppercase leading-none whitespace-nowrap shrink-0 select-none ${
        IS_PRODUCTION_ENV
          ? 'bg-emerald-600 text-white border border-emerald-700'
          : 'bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-400/40'
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
          IS_PRODUCTION_ENV ? 'bg-emerald-200' : 'bg-amber-500'
        }`}
      />
      {ENV_BADGE_LABEL}
    </span>
  );
};
