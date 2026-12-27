import React, { useEffect, useRef, useState } from 'react';

export type TurnstilePurpose = 'checkout' | 'login' | 'register';

export interface TurnstileConfigResponse {
  enabled: boolean;
  siteKey: string;
  forms?: {
    checkout?: boolean;
    login?: boolean;
    register?: boolean;
  };
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement | string,
        options: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          size?: 'normal' | 'compact' | 'flexible';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset?: (widgetId?: string) => void;
      remove?: (widgetId?: string) => void;
    };
  }
}

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="challenges.cloudflare.com/turnstile"]'
    );
    if (existing) {
      if (window.turnstile) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Turnstile')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Turnstile'));
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export async function verifyTurnstileToken(
  token: string
): Promise<{ ok: boolean; bypassed?: boolean; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const resp = await fetch('/api/security/turnstile/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: controller.signal,
    });
    const json = await resp.json().catch(() => ({}));
    if (resp.ok && json?.ok) {
      return { ok: true, bypassed: Boolean(json?.bypassed) };
    }
    return {
      ok: false,
      error: json?.error || 'নিরাপত্তা যাচাই ব্যর্থ হয়েছে — আবার চেষ্টা করুন।',
    };
  } catch {
    return {
      ok: false,
      error: 'নিরাপত্তা যাচাই সার্ভারে সংযোগ ব্যর্থ হয়েছে।',
    };
  } finally {
    clearTimeout(timer);
  }
}

interface TurnstileWidgetProps {
  purpose: TurnstilePurpose;
  theme?: 'light' | 'dark';
  onTokenChange: (token: string) => void;
  onRequiredChange?: (required: boolean) => void;
  resetSignal?: number;
  className?: string;
}

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({
  purpose,
  theme = 'light',
  onTokenChange,
  onRequiredChange,
  resetSignal = 0,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onTokenChange);
  const onRequiredRef = useRef(onRequiredChange);
  onTokenRef.current = onTokenChange;
  onRequiredRef.current = onRequiredChange;

  const [siteKey, setSiteKey] = useState<string>('');
  const [active, setActive] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/security/turnstile/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg: TurnstileConfigResponse | null) => {
        if (cancelled) return;
        const formEnabled = Boolean(cfg?.forms?.[purpose]);
        const isOn = Boolean(cfg?.enabled && cfg?.siteKey && formEnabled);
        setActive(isOn);
        setSiteKey(isOn ? String(cfg?.siteKey || '') : '');
        onRequiredRef.current?.(isOn);
        if (!isOn) {
          onTokenRef.current('');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setActive(false);
        setSiteKey('');
        onRequiredRef.current?.(false);
      });

    return () => {
      cancelled = true;
    };
  }, [purpose]);

  useEffect(() => {
    if (!active || !siteKey || !containerRef.current) return;
    let cancelled = false;

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        if (widgetIdRef.current && window.turnstile.remove) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {}
        }
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme,
          size: 'flexible',
          callback: (token: string) => onTokenRef.current(token),
          'expired-callback': () => onTokenRef.current(''),
          'error-callback': () => onTokenRef.current(''),
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }
    };
  }, [active, siteKey, theme]);

  useEffect(() => {
    if (!resetSignal || !active) return;
    onTokenRef.current('');
    if (widgetIdRef.current && window.turnstile?.reset) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {}
    }
  }, [resetSignal, active]);

  if (!active || !siteKey) return null;

  return (
    <div className={`w-full overflow-x-auto py-1 ${className}`}>
      <div ref={containerRef} className="min-h-[65px] flex items-center justify-center" />
    </div>
  );
};

export default TurnstileWidget;
