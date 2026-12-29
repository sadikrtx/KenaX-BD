import React, { useEffect, useState } from 'react';
import {
  INTEGRATIONS_UPDATED_EVENT,
  fetchStorefrontXadikWidgetConfig,
} from '../lib/integrationsApiClient.ts';

const SCRIPT_ELEMENT_ID = 'kenax-xadik-widget-script';
const STYLE_ELEMENT_ID = 'kenax-xadik-widget-offset-style';
const WIDGET_SCRIPT_SRC = 'https://xadik-ai.web.app/widget.js';

function cleanupXadikWidgetDom(): void {
  if (typeof document === 'undefined') return;
  const existingScript = document.getElementById(SCRIPT_ELEMENT_ID);
  if (existingScript) existingScript.remove();

  const existingStyle = document.getElementById(STYLE_ELEMENT_ID);
  if (existingStyle) existingStyle.remove();

  // Remove any DOM elements injected by the external XADIK widget script
  const injectedSelectors = [
    '[id^="xadik"]',
    '[class*="xadik-widget"]',
    '[data-xadik-widget]',
    'iframe[src*="xadik-ai"]',
  ];
  for (const selector of injectedSelectors) {
    document.querySelectorAll(selector).forEach((el) => {
      if (el.id !== SCRIPT_ELEMENT_ID && el.id !== STYLE_ELEMENT_ID) {
        el.remove();
      }
    });
  }
}

export const StorefrontXadikWidget: React.FC = () => {
  const [config, setConfig] = useState<{ enabled: boolean; widgetId: string }>({
    enabled: false,
    widgetId: '',
  });

  useEffect(() => {
    let active = true;
    const syncConfig = async () => {
      try {
        const res = await fetchStorefrontXadikWidgetConfig();
        if (!active) return;
        setConfig({
          enabled: Boolean(res.enabled && res.widgetId && res.isActiveBrain !== false && !res.botOff),
          widgetId: res.widgetId || '',
        });
      } catch {
        // Keep current state silently on transient network error
      }
    };

    syncConfig();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, syncConfig);
    return () => {
      active = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, syncConfig);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const validId = /^[a-zA-Z0-9_-]{3,80}$/.test(config.widgetId) ? config.widgetId : '';
    if (!config.enabled || !validId) {
      cleanupXadikWidgetDom();
      return;
    }

    // Keep mobile floating launcher cleanly above MobileBottomNav (60px) and product sticky bar
    let styleEl = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ELEMENT_ID;
      styleEl.textContent = `
        @media (max-width: 767px) {
          #xadik-widget,
          #xadik-ai-widget,
          [id^="xadik-widget"],
          [class*="xadik-widget"],
          [data-xadik-widget] {
            bottom: calc(84px + var(--kenax-sticky-bar-offset, 0px)) !important;
            right: 14px !important;
            z-index: 45 !important;
          }
        }
      `;
      document.head.appendChild(styleEl);
    }

    const existingScript = document.getElementById(SCRIPT_ELEMENT_ID) as HTMLScriptElement | null;
    if (existingScript && existingScript.getAttribute('data-widget-id') === validId) {
      return;
    }

    cleanupXadikWidgetDom();
    document.head.appendChild(styleEl);

    const script = document.createElement('script');
    script.id = SCRIPT_ELEMENT_ID;
    script.src = WIDGET_SCRIPT_SRC;
    script.async = true;
    script.setAttribute('data-widget-id', validId);
    script.setAttribute('data-store-id', validId);
    script.setAttribute('data-app-id', validId);
    document.body.appendChild(script);

    return () => {
      cleanupXadikWidgetDom();
    };
  }, [config.enabled, config.widgetId]);

  return null;
};
