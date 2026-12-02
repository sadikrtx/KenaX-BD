import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Printer,
  X,
  FileText,
  Layers,
  PackageCheck,
  Tag,
  Receipt,
  Truck,
  Image as ImageIcon,
  Loader2,
  Check,
} from 'lucide-react';
import type {
  InvoicePrintTemplate,
  Order,
  OrderPrintDocumentType,
  SiteSettings,
} from '../../types/index.ts';
import {
  buildUnifiedPrintBodyHtml,
  executeUnifiedPrint,
  formatBanglaInt,
  getActivePrintTemplate,
  getUnifiedPrintCss,
  type HandoverManifestGroup,
} from '../../utils/orderPrintSystem.ts';
import { useHistoryModal } from '../../utils/navigationHistory.ts';
import { useLanguage } from '../../context/LanguageContext.tsx';

export interface SharedPrintModalProps {
  isOpen: boolean;
  initialDocumentType: OrderPrintDocumentType;
  orders: Order[];
  settings?: SiteSettings;
  handoverGroups?: HandoverManifestGroup[];
  handoverDateIso?: string;
  staffName?: string;
  allowTypeSwitch?: boolean;
  onClose: () => void;
}

const ORDER_DOC_TABS: Array<{
  id: OrderPrintDocumentType;
  labelBn: string;
  labelEn: string;
  shortBn: string;
  shortEn: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'invoice', labelBn: 'চালান (A4)', labelEn: 'Invoice (A4)', shortBn: 'চালান (A4)', shortEn: 'Invoice (A4)', icon: FileText },
  { id: 'half_invoice', labelBn: 'হাফ চালান', labelEn: 'Half Invoice', shortBn: 'হাফ চালান', shortEn: 'Half Invoice', icon: Layers },
  { id: 'packing_slip', labelBn: 'প্যাকিং স্লিপ', labelEn: 'Packing Slip', shortBn: 'প্যাকিং স্লিপ', shortEn: 'Packing Slip', icon: PackageCheck },
  { id: 'shipping_label', labelBn: 'শিপিং লেবেল', labelEn: 'Shipping Label', shortBn: 'শিপিং লেবেল', shortEn: 'Shipping Label', icon: Tag },
  { id: 'thermal_receipt', labelBn: 'রসিদ (80mm)', labelEn: 'Receipt (80mm)', shortBn: 'রসিদ (80mm)', shortEn: 'Receipt (80mm)', icon: Receipt },
];

const TEMPLATE_META: Record<InvoicePrintTemplate, { labelBn: string; labelEn: string }> = {
  classic: { labelBn: 'ক্লাসিক', labelEn: 'Classic' },
  brand: { labelBn: 'ব্র্যান্ড', labelEn: 'Brand' },
  minimal: { labelBn: 'মিনিমাল', labelEn: 'Minimal' },
};

function getDocumentHeaderTitle(docType: OrderPrintDocumentType, isBn: boolean): string {
  switch (docType) {
    case 'invoice':
      return isBn ? 'কাস্টমার চালান (A4)' : 'Customer Invoice (A4)';
    case 'half_invoice':
      return isBn ? 'হাফ চালান (২টি/A4)' : 'Half Invoice (2 per A4)';
    case 'packing_slip':
      return isBn ? 'প্যাকিং স্লিপ' : 'Packing Slip';
    case 'shipping_label':
      return isBn ? 'শিপিং লেবেল' : 'Shipping Label';
    case 'thermal_receipt':
      return isBn ? 'থার্মাল রসিদ (80mm POS)' : 'Thermal Receipt (80mm POS)';
    case 'handover_manifest':
      return isBn ? 'কুরিয়ার হ্যান্ডওভার ম্যানিফেস্ট (A4)' : 'Courier Handover Manifest (A4)';
  }
}

export const SharedPrintModal: React.FC<SharedPrintModalProps> = ({
  isOpen,
  initialDocumentType,
  orders,
  settings,
  handoverGroups,
  handoverDateIso,
  staffName,
  allowTypeSwitch,
  onClose,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';
  const [activeDocType, setActiveDocType] = useState<OrderPrintDocumentType>(initialDocumentType);
  const [templateOverride, setTemplateOverride] = useState<InvoicePrintTemplate | undefined>(
    undefined
  );
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [pngExported, setPngExported] = useState(false);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);

  useHistoryModal(isOpen, onClose, 'shared-print-preview-modal');

  useEffect(() => {
    if (isOpen) {
      setActiveDocType(initialDocumentType);
      setTemplateOverride(undefined);
      setPngExported(false);
    }
  }, [isOpen, initialDocumentType]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const activeTemplate = useMemo(
    () => getActivePrintTemplate(settings, templateOverride),
    [settings, templateOverride]
  );

  const supportsTemplateChoice =
    activeDocType === 'invoice' || activeDocType === 'half_invoice';

  const canSwitchTypes =
    allowTypeSwitch !== undefined
      ? allowTypeSwitch
      : initialDocumentType !== 'handover_manifest' && orders.length > 0;

  const printOptions = useMemo(
    () => ({
      documentType: activeDocType,
      orders,
      settings,
      templateOverride: supportsTemplateChoice ? activeTemplate : undefined,
      handoverGroups,
      handoverDateIso,
      staffName,
      language,
    }),
    [
      activeDocType,
      orders,
      settings,
      supportsTemplateChoice,
      activeTemplate,
      handoverGroups,
      handoverDateIso,
      staffName,
      language,
    ]
  );

  const previewHtml = useMemo(
    () => buildUnifiedPrintBodyHtml(printOptions),
    [printOptions]
  );

  const scopedCss = useMemo(() => {
    const baseCss = getUnifiedPrintCss(activeDocType);
    // Keep preview comfortable and crisp at 360px mobile screens without distorting real paper output
    const mobilePreviewGuard = `
      @media screen and (max-width: 560px) {
        .kx-print-root .kx-page-sheet { max-width: 100%; }
        .kx-print-root .kx-table { font-size: 11px; }
        .kx-print-root .kx-table th,
        .kx-print-root .kx-table td { padding: 5px 4px; word-break: break-word; }
        .kx-print-root .kx-barcode-wrap svg { max-width: 100%; height: auto; }
        .kx-print-root .kx-label-phone { font-size: 20px; }
        .kx-print-root .kx-label-name { font-size: 18px; }
      }
    `;
    return `${baseCss}\n${mobilePreviewGuard}`;
  }, [activeDocType]);

  const totalCountLabel = useMemo(() => {
    if (activeDocType === 'handover_manifest') {
      const count =
        handoverGroups && handoverGroups.length > 0
          ? handoverGroups.reduce((sum, g) => sum + g.rows.length, 0)
          : orders.length;
      return isBn ? `${formatBanglaInt(count)}টি পার্সেল` : `${count} Parcels`;
    }
    if (orders.length === 1) {
      return isBn ? `অর্ডার #${orders[0].id}` : `Order #${orders[0].id}`;
    }
    return isBn ? `${formatBanglaInt(orders.length)}টি অর্ডার` : `${orders.length} Orders`;
  }, [activeDocType, handoverGroups, orders, isBn]);

  const hasTestOrder = useMemo(() => {
    if (activeDocType === 'handover_manifest' && handoverGroups && handoverGroups.length > 0) {
      return handoverGroups.some((g) => g.rows.some((r) => Boolean(r.order.isTestOrder)));
    }
    return orders.some((o) => Boolean(o.isTestOrder));
  }, [activeDocType, handoverGroups, orders]);

  const buildDocumentTitle = () => {
    const singleId = orders.length === 1 ? `-${orders[0].id}` : `-batch-${orders.length}`;
    return `KenaX-${activeDocType}${activeDocType === 'handover_manifest' ? '' : singleId}`;
  };

  const handlePrint = () => {
    executeUnifiedPrint(printOptions, buildDocumentTitle());
  };

  const handleDownloadPng = async () => {
    const container = previewContainerRef.current;
    if (!container || isExportingPng) return;
    const sheetEl = container.querySelector('.kx-page-sheet') as HTMLElement | null;
    if (!sheetEl) return;

    setIsExportingPng(true);
    try {
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(sheetEl, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `${buildDocumentTitle()}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setPngExported(true);
      window.setTimeout(() => setPngExported(false), 2200);
    } catch {
      // Fallback: open print dialog so user can save as PDF cleanly
      handlePrint();
    } finally {
      setIsExportingPng(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[140] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-hidden print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={getDocumentHeaderTitle(activeDocType, isBn)}
    >
      <div className="w-full max-w-5xl bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-[#24324A] shadow-2xl flex flex-col max-h-[94vh] overflow-hidden">
        {/* Top Action Bar */}
        <div className="px-3.5 sm:px-5 py-3 border-b border-slate-200 dark:border-[#24324A] bg-white dark:bg-[#111827] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#0F766E]/10 dark:bg-teal-500/15 text-[#0F766E] dark:text-teal-300 flex items-center justify-center shrink-0">
              {activeDocType === 'handover_manifest' ? (
                <Truck className="w-4 h-4" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {getDocumentHeaderTitle(activeDocType, isBn)}
                </h3>
                {hasTestOrder && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-500/20 border border-rose-300 dark:border-rose-400/40 text-rose-800 dark:text-rose-200 text-[10px] font-black tracking-wider">
                    TEST
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{totalCountLabel}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {orders.length === 1 && activeDocType !== 'handover_manifest' && (
              <button
                type="button"
                disabled={isExportingPng}
                onClick={handleDownloadPng}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-[#334461] bg-white dark:bg-[#1A253A] hover:bg-slate-50 dark:hover:bg-[#22304A] text-slate-700 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isExportingPng ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : pngExported ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                )}
                <span className="hidden sm:inline">
                  {pngExported ? t('সেভ হয়েছে', 'Saved') : 'PNG'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="h-9 px-3.5 sm:px-4 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t('প্রিন্ট', 'Print')}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={t('বন্ধ করুন', 'Close')}
              className="h-9 w-9 rounded-xl border border-slate-200 dark:border-[#334461] bg-white dark:bg-[#1A253A] text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#22304A] hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Document Type Switcher + Template Preview Selector */}
        {(canSwitchTypes || supportsTemplateChoice) && (
          <div className="px-3.5 sm:px-5 py-2.5 border-b border-slate-200 dark:border-[#24324A] bg-slate-50/90 dark:bg-[#162033] flex flex-wrap items-center justify-between gap-2 shrink-0">
            {canSwitchTypes && (
              <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5 sm:pb-0">
                {ORDER_DOC_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeDocType === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveDocType(tab.id)}
                      className={`h-8 px-2.5 sm:px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-[#0F766E] text-white shadow-xs'
                          : 'bg-white dark:bg-[#1A253A] border border-slate-200 dark:border-[#334461] text-slate-700 dark:text-slate-200 hover:border-[#0F766E]/50 dark:hover:border-teal-400/50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{isBn ? tab.shortBn : tab.shortEn}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {supportsTemplateChoice && (
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hidden sm:inline">
                  {t('ডিজাইন:', 'Design:')}
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-[#334461] bg-white dark:bg-[#1A253A] p-0.5">
                  {(['classic', 'brand', 'minimal'] as InvoicePrintTemplate[]).map((tpl) => {
                    const selected = activeTemplate === tpl;
                    return (
                      <button
                        key={tpl}
                        type="button"
                        onClick={() => setTemplateOverride(tpl)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                          selected
                            ? 'bg-slate-900 dark:bg-[#0F766E] text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {isBn ? TEMPLATE_META[tpl].labelBn : TEMPLATE_META[tpl].labelEn}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Scoped Document Preview Canvas — ALWAYS crisp white paper inside kx-preserve-light */}
        <div className="flex-1 overflow-y-auto bg-slate-100/90 dark:bg-[#0B1120] p-2.5 sm:p-5">
          <style>{scopedCss}</style>
          <div
            ref={previewContainerRef}
            className="kx-preserve-light mx-auto w-full"
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
        </div>
      </div>
    </div>
  );
};
