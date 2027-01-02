import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  MessageCircle,
  RefreshCw,
  ShoppingBag,
  XCircle,
} from 'lucide-react';
import { fetchIntegrationsHub } from '../../../lib/integrationsApiClient';
import type { IntegrationPublicState } from '../../../lib/integrationCatalogue';

export interface WhatsAppCatalogStatusEvaluation {
  connected: boolean;
  statusLabelBn: 'সংযুক্ত' | 'সংযুক্ত নয়';
  reasonBn: string;
  guidanceBn: string;
  catalogId?: string;
  hasCatalogIntegration: boolean;
  hasWhatsAppIntegration: boolean;
}

export function evaluateWhatsAppCatalogStatus(
  integrations: IntegrationPublicState[] | null | undefined
): WhatsAppCatalogStatusEvaluation {
  const list = Array.isArray(integrations) ? integrations : [];
  const catalog = list.find((item) => item && item.id === 'meta_catalogue');
  const wa = list.find((item) => item && item.id === 'whatsapp');

  const catalogId = String(catalog?.publicConfig?.catalogId || '').trim();
  const hasCatalogIntegration = Boolean(
    catalog && !catalog.disconnected && catalog.status === 'connected' && catalogId
  );
  const hasWhatsAppIntegration = Boolean(
    wa &&
      !wa.disconnected &&
      (wa.status === 'connected' || wa.lastTestOk === true) &&
      wa.secretMeta?.accessToken?.configured &&
      wa.publicConfig?.phoneNumberId
  );

  if (hasCatalogIntegration && hasWhatsAppIntegration) {
    return {
      connected: true,
      statusLabelBn: 'সংযুক্ত',
      reasonBn: 'WhatsApp Business ও Meta ক্যাটালগ উভয়ই সংযুক্ত। পণ্যের কার্ড আসল ক্যাটালগ মেসেজ হিসেবে পাঠানো যাবে।',
      guidanceBn: 'ক্যাটালগ বা নম্বর পরিবর্তন করতে ইন্টিগ্রেশন সেটিংসে যান।',
      catalogId,
      hasCatalogIntegration: true,
      hasWhatsAppIntegration: true,
    };
  }

  let reasonBn = 'WhatsApp Business নম্বর ও Meta ক্যাটালগ এখনো সংযুক্ত নয়। ক্যাটালগ সংযুক্ত না থাকা পর্যন্ত প্রতিটি পণ্য একে একে ছবি কার্ড ও “অর্ডার করুন” বাটন হিসেবে যাবে।';
  if (hasCatalogIntegration && !hasWhatsAppIntegration) {
    reasonBn = 'Meta ক্যাটালগ আছে, কিন্তু WhatsApp Business নম্বর ও টোকেন এখনো যাচাই হয়নি।';
  } else if (!hasCatalogIntegration && hasWhatsAppIntegration) {
    reasonBn = 'WhatsApp সংযুক্ত আছে, কিন্তু Meta ক্যাটালগ আইডি এখনো যুক্ত করা হয়নি।';
  }

  return {
    connected: false,
    statusLabelBn: 'সংযুক্ত নয়',
    reasonBn,
    guidanceBn: 'এক ধাপে যুক্ত করুন: ইন্টিগ্রেশন সেটিংস খুলে Meta ক্যাটালগ ID এবং WhatsApp Business নম্বর ও টোকেন সংরক্ষণ করুন।',
    catalogId: catalogId || undefined,
    hasCatalogIntegration,
    hasWhatsAppIntegration,
  };
}

interface WhatsAppCatalogStatusCardProps {
  onNavigateToIntegration?: () => void;
  /** Optional preloaded integration list (used for deterministic rendering/tests). */
  integrationsOverride?: IntegrationPublicState[] | null;
}

export const WhatsAppCatalogStatusCard: React.FC<WhatsAppCatalogStatusCardProps> = ({
  onNavigateToIntegration,
  integrationsOverride,
}) => {
  const [loading, setLoading] = useState<boolean>(integrationsOverride === undefined);
  const [fetchError, setFetchError] = useState<boolean>(false);
  const [integrations, setIntegrations] = useState<IntegrationPublicState[]>(
    integrationsOverride || []
  );

  const loadStatus = async () => {
    setLoading(true);
    setFetchError(false);
    try {
      const snap = await fetchIntegrationsHub();
      if (snap && Array.isArray(snap.integrations)) {
        setIntegrations(snap.integrations);
      } else {
        setIntegrations([]);
        setFetchError(true);
      }
    } catch {
      setIntegrations([]);
      setFetchError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (integrationsOverride !== undefined) {
      setIntegrations(integrationsOverride || []);
      setLoading(false);
      setFetchError(false);
      return;
    }
    void loadStatus();
  }, [integrationsOverride]);

  const status = evaluateWhatsAppCatalogStatus(integrations);

  return (
    <section
      data-testid="whatsapp-catalog-status-card"
      aria-label="WhatsApp ক্যাটালগ স্ট্যাটাস"
      className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden"
    >
      <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 flex items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0">
            <MessageCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white leading-snug">
                WhatsApp ক্যাটালগ
              </h3>
              {loading ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>যাচাই হচ্ছে...</span>
                </span>
              ) : status.connected ? (
                <span
                  data-testid="whatsapp-catalog-status-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>সংযুক্ত</span>
                </span>
              ) : (
                <span
                  data-testid="whatsapp-catalog-status-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>সংযুক্ত নয়</span>
                </span>
              )}
            </div>

            <p className="text-[12.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
              {fetchError
                ? 'ক্যাটালগ সংযোগের তথ্য এখন লোড করা যায়নি — নিরাপদভাবে “সংযুক্ত নয়” হিসেবে দেখানো হচ্ছে।'
                : status.reasonBn}
            </p>

            {status.catalogId && (
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400 font-mono">
                Catalog ID: {status.catalogId}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 sm:pt-0.5">
          {integrationsOverride === undefined && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadStatus()}
              aria-label="স্ট্যাটাস রিফ্রেশ করুন"
              title="স্ট্যাটাস রিফ্রেশ করুন"
              className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          )}
          {onNavigateToIntegration && (
            <button
              type="button"
              data-testid="whatsapp-catalog-connect-btn"
              onClick={onNavigateToIntegration}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[12.5px] font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{status.connected ? 'ইন্টিগ্রেশন দেখুন' : 'ক্যাটালগ সংযুক্ত করুন'}</span>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
            </button>
          )}
        </div>
      </div>

      <div className="px-4 sm:px-5 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
        <p className="text-[12px] text-slate-600 dark:text-slate-400 leading-relaxed">
          {status.guidanceBn}
        </p>
      </div>
    </section>
  );
};
