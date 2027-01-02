import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Send,
  ShoppingBag,
  Tag,
  X,
} from 'lucide-react';
import type {
  ChatOfferCardSnapshot,
  ChatProductCardSnapshot,
  Coupon,
  Product,
  SiteSettings,
} from '../../../types';
import {
  formatBanglaTaka,
  isProductManuallyOutOfStock,
  toProductCardSnapshot,
} from '../../../lib/chatBotProductCards';
import { buildStaffOfferItems } from '../../../lib/chatBotOfferCards';
import { MAX_STAFF_PRODUCT_CARDS } from '../../../lib/chatBotApiClient';
import { ChatOfferCard } from '../../chat/ChatOfferCard';
import { toBanglaDigits } from '../../../utils/formatters';

export interface StaffProductCardPickerProps {
  open: boolean;
  products: Product[];
  coupons?: Coupon[];
  siteSettings?: SiteSettings;
  channel?: string | null;
  channelSupported: boolean;
  loading?: boolean;
  catalogError?: string | null;
  sending?: boolean;
  sendError?: string | null;
  maxSelect?: number;
  selectedIds: string[];
  onSelectedIdsChange: (nextIds: string[]) => void;
  onClose: () => void;
  onSend: (selectedProducts: Product[], snapshots: ChatProductCardSnapshot[]) => void;
  onSendOffer?: (offer: ChatOfferCardSnapshot) => void;
  onSendOrderForm?: (product: Product) => void;
  onRetryLoadCatalog?: () => void;
}

const PickerProductThumb: React.FC<{ product: Product }> = ({ product }) => {
  const [triedFallback, setTriedFallback] = useState(false);
  const [failed, setFailed] = useState(false);

  const snapshot = useMemo(() => toProductCardSnapshot(product), [product]);
  const primaryUrl = snapshot?.image || '';
  const fallbackUrl = product.id
    ? `https://kenax-bd.sadikrtx3060.workers.dev/catalog-image/${encodeURIComponent(product.id)}/0`
    : '';
  const src = primaryUrl && !triedFallback ? primaryUrl : fallbackUrl;

  useEffect(() => {
    setTriedFallback(false);
    setFailed(false);
  }, [product.id, primaryUrl]);

  if (!src || failed) {
    return (
      <div className="w-11 h-11 rounded-lg bg-[#F1F5F9] dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 flex items-center justify-center shrink-0 text-[#94A3B8]">
        <Package className="w-4.5 h-4.5" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={product.name || 'পণ্য'}
      loading="lazy"
      onError={() => {
        if (primaryUrl && !triedFallback && fallbackUrl && fallbackUrl !== primaryUrl) {
          setTriedFallback(true);
        } else {
          setFailed(true);
        }
      }}
      className="w-11 h-11 rounded-lg object-cover bg-[#F1F5F9] dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 shrink-0"
    />
  );
};

function getProductDisplayPrice(product: Product): number {
  const raw = Number((product as any).price ?? (product as any).discountPrice ?? 0);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
}

export const StaffProductCardPicker: React.FC<StaffProductCardPickerProps> = ({
  open,
  products,
  coupons = [],
  siteSettings,
  channel = null,
  channelSupported,
  loading = false,
  catalogError = null,
  sending = false,
  sendError = null,
  maxSelect = MAX_STAFF_PRODUCT_CARDS,
  selectedIds,
  onSelectedIdsChange,
  onClose,
  onSend,
  onSendOffer,
  onSendOrderForm,
  onRetryLoadCatalog,
}) => {
  const [activeTab, setActiveTab] = useState<'products' | 'offers'>('products');
  const [selectedOfferId, setSelectedOfferId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(40);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setVisibleLimit(40);
  }, [searchQuery]);

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      setSelectedOfferId(null);
      setVisibleLimit(40);
      return;
    }
    if (!channelSupported || activeTab !== 'products') return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, channelSupported, activeTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, sending, onClose]);

  const activeCatalog = useMemo(() => {
    return (products || []).filter((p) => p && p.id && p.status !== 'draft');
  }, [products]);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of activeCatalog) {
      map.set(p.id, p);
    }
    return map;
  }, [activeCatalog]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeCatalog;
    return activeCatalog.filter((p) => {
      const hay = [
        p.name,
        (p as any).banglaName,
        p.sku,
        p.category,
        p.slug,
        p.id,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [activeCatalog, searchQuery]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedProducts = useMemo(
    () =>
      selectedIds
        .map((id) => productById.get(id))
        .filter((p): p is Product => Boolean(p)),
    [selectedIds, productById]
  );

  const offerItems = useMemo(
    () => buildStaffOfferItems(coupons, siteSettings),
    [coupons, siteSettings]
  );

  const selectedOfferItem = useMemo(
    () => offerItems.find((item) => item.id === selectedOfferId && item.sendable) || null,
    [offerItems, selectedOfferId]
  );

  const isMaxReached = selectedIds.length >= maxSelect;

  const toggleProduct = (id: string) => {
    if (sending) return;
    if (selectedSet.has(id)) {
      onSelectedIdsChange(selectedIds.filter((item) => item !== id));
      return;
    }
    if (selectedIds.length >= maxSelect) return;
    onSelectedIdsChange([...selectedIds, id]);
  };

  const handleConfirmSend = () => {
    if (sending || !channelSupported || selectedProducts.length === 0) return;
    const snapshots = selectedProducts
      .map((p) => toProductCardSnapshot(p))
      .filter((s): s is ChatProductCardSnapshot => Boolean(s));
    if (snapshots.length === 0) return;
    onSend(selectedProducts, snapshots);
  };

  const handleConfirmSendOffer = () => {
    if (sending || !channelSupported || !selectedOfferItem || !onSendOffer) return;
    onSendOffer(selectedOfferItem.snapshot);
  };

  if (!open) return null;

  return (
    <>
      {/* Backdrop (sheet scrim on mobile, subtle modal scrim on desktop) */}
      <div
        aria-hidden="true"
        onClick={() => {
          if (!sending) onClose();
        }}
        className="fixed inset-0 z-40 bg-slate-950/45 sm:bg-slate-950/30"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="পণ্য কার্ড পাঠান"
        data-testid="staff-product-picker"
        data-no-translate="true"
        className="fixed inset-x-0 bottom-0 z-50 max-h-[min(85dvh,calc(100dvh-1rem))] rounded-t-2xl sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:w-[440px] sm:max-w-[calc(100vw-2rem)] sm:max-h-[min(600px,calc(100dvh-2rem))] sm:rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Mobile grab bar */}
        <div className="pt-2 pb-0.5 flex justify-center sm:hidden shrink-0">
          <div className="w-10 h-1 rounded-full bg-[#CBD5E1] dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-4 py-3 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {activeTab === 'offers' ? (
              <Tag className="w-4 h-4 text-[#EA580C] shrink-0" />
            ) : (
              <ShoppingBag className="w-4 h-4 text-[#0F766E] shrink-0" />
            )}
            <h3 className="text-[14px] font-semibold text-[#0F172A] dark:text-white truncate">
              {activeTab === 'offers' ? 'অফার কার্ড পাঠান' : 'পণ্য কার্ড পাঠান'}
            </h3>
            {channelSupported && activeTab === 'products' && (
              <span
                data-testid="product-picker-count"
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums shrink-0 ${
                  selectedIds.length > 0
                    ? 'bg-[#0F766E]/10 text-[#0F766E] dark:bg-[#0F766E]/20 dark:text-teal-300'
                    : 'bg-[#F1F5F9] dark:bg-slate-800 text-[#64748B] dark:text-slate-400'
                }`}
              >
                {toBanglaDigits(selectedIds.length)}/{toBanglaDigits(maxSelect)}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-8 h-8 rounded-lg text-[#64748B] hover:text-[#0F172A] dark:hover:text-white hover:bg-[#F1F5F9] dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!channelSupported ? (
          <div className="px-5 py-8 flex flex-col items-center text-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-700 dark:text-amber-300">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-[14px] font-semibold text-[#0F172A] dark:text-white">
                এই চ্যানেলে কার্ড পাঠানো যাবে না
              </p>
              <p className="text-[12.5px] text-[#64748B] dark:text-slate-400 leading-relaxed max-w-[280px]">
                শুধুমাত্র Messenger, WhatsApp এবং ওয়েবসাইট চ্যাটে পণ্য বা অফার কার্ড পাঠানো যায়।
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="mt-1 h-9 px-4 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-700 text-[13px] font-medium text-[#334155] dark:text-slate-200 cursor-pointer transition-colors"
            >
              বন্ধ করুন
            </button>
          </div>
        ) : (
          <>
            {/* Tabs: পণ্য | অফার */}
            <div className="px-3.5 pt-2.5 pb-1.5 border-b border-[#EEF2F7] dark:border-slate-800 shrink-0">
              <div
                role="tablist"
                aria-label="কার্ডের ধরন"
                className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-slate-800/80"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'products'}
                  data-testid="picker-tab-products"
                  disabled={sending}
                  onClick={() => setActiveTab('products')}
                  className={`h-8 rounded-lg text-[12.5px] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    activeTab === 'products'
                      ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white font-semibold shadow-xs'
                      : 'text-[#64748B] dark:text-slate-400 font-medium hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>পণ্য</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'offers'}
                  data-testid="picker-tab-offers"
                  disabled={sending}
                  onClick={() => setActiveTab('offers')}
                  className={`h-8 rounded-lg text-[12.5px] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    activeTab === 'offers'
                      ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white font-semibold shadow-xs'
                      : 'text-[#64748B] dark:text-slate-400 font-medium hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  <Tag className="w-3.5 h-3.5" />
                  <span>অফার</span>
                </button>
              </div>
              {channel === 'whatsapp' && (
                <p
                  data-testid="whatsapp-picker-carousel-note"
                  className="mt-2 px-2.5 py-1.5 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 text-[11px] leading-snug text-emerald-800 dark:text-emerald-200"
                >
                  WhatsApp-এ ক্যারোসেল নেই — প্রতিটি পণ্য একে একে ছবি কার্ড ও “অর্ডার করুন” বাটন হিসেবে যাবে। ক্যাটালগ সংযুক্ত থাকলে আসল ক্যাটালগ প্রোডাক্ট মেসেজ যাবে।
                </p>
              )}
            </div>

            {activeTab === 'offers' ? (
              <>
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-2">
                  {offerItems.length === 0 ? (
                    <div
                      data-testid="offer-picker-empty"
                      className="px-4 py-10 flex flex-col items-center text-center gap-2"
                    >
                      <Tag className="w-6 h-6 text-[#94A3B8]" />
                      <p className="text-[13px] font-medium text-[#475569] dark:text-slate-300">
                        কোনো অফার বা কুপন পাওয়া যায়নি
                      </p>
                      <p className="text-[11.5px] text-[#64748B] dark:text-slate-400">
                        অফার ও কুপন সেকশন থেকে নতুন কুপন যোগ করুন।
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1.5" data-testid="offer-picker-list">
                        {offerItems.map((item) => {
                          const isSelected = selectedOfferId === item.id && item.sendable;
                          const isDisabled = sending || !item.sendable;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              disabled={isDisabled}
                              aria-pressed={isSelected}
                              data-testid={`offer-picker-row-${item.snapshot.couponCode || item.id}`}
                              onClick={() => {
                                if (!item.sendable || sending) return;
                                setSelectedOfferId((prev) => (prev === item.id ? null : item.id));
                              }}
                              className={`w-full px-3 py-2.5 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                                isSelected
                                  ? 'border-[#EA580C] bg-[#FFF7ED] dark:bg-orange-950/25'
                                  : isDisabled
                                    ? 'border-[#E5EAF1] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/50 opacity-60 cursor-not-allowed'
                                    : 'border-[#E5EAF1] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/70 cursor-pointer'
                              }`}
                            >
                              {item.snapshot.bannerImage ? (
                                <img
                                  src={item.snapshot.bannerImage}
                                  alt={item.snapshot.title}
                                  className="w-11 h-11 rounded-lg object-cover border border-[#E5EAF1] dark:border-slate-700 shrink-0"
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-lg bg-orange-50 dark:bg-orange-950/40 border border-orange-200/70 dark:border-orange-900/60 flex items-center justify-center text-[#EA580C] shrink-0">
                                  <Tag className="w-4.5 h-4.5" />
                                </div>
                              )}
                              <div className="flex-1 min-w-0">
                                <p className="text-[13px] font-semibold text-[#0F172A] dark:text-white truncate">
                                  {item.snapshot.title}
                                </p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px]">
                                  <span className="font-semibold text-[#C2410C] dark:text-orange-300">
                                    {item.snapshot.discountLabel}
                                  </span>
                                  <span className="font-mono text-[#475569] dark:text-slate-300">
                                    {item.snapshot.couponCode}
                                  </span>
                                  <span className="text-[#64748B] dark:text-slate-400">
                                    {item.snapshot.expiryLabel}
                                  </span>
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 ${
                                  item.sendable
                                    ? isSelected
                                      ? 'bg-[#EA580C] text-white'
                                      : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                    : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                }`}
                              >
                                {item.sendable ? (isSelected ? 'নির্বাচিত' : 'চালু') : item.statusLabelBn}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {selectedOfferItem && (
                        <div className="pt-2 space-y-1.5" data-testid="offer-picker-preview">
                          <p className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 px-0.5">
                            {channel === 'whatsapp'
                              ? 'WhatsApp কার্ড প্রিভিউ'
                              : channel === 'website'
                                ? 'ওয়েবসাইট কার্ড প্রিভিউ'
                                : 'Messenger কার্ড প্রিভিউ'}
                          </p>
                          <div className="flex justify-center">
                            <ChatOfferCard
                              card={selectedOfferItem.snapshot}
                              mode="preview"
                              channel={
                                channel === 'whatsapp'
                                  ? 'whatsapp'
                                  : channel === 'website'
                                    ? 'website'
                                    : 'messenger'
                              }
                            />
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {sendError && (
                  <div
                    role="alert"
                    data-testid="offer-picker-send-error"
                    className="px-3.5 py-2.5 bg-rose-50 dark:bg-rose-950/50 border-t border-rose-200 dark:border-rose-900/70 flex items-start justify-between gap-2 shrink-0"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <p className="text-[12px] font-medium text-rose-700 dark:text-rose-300 leading-snug">
                        {sendError}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={sending || !selectedOfferItem}
                      onClick={handleConfirmSendOffer}
                      className="text-[11.5px] font-semibold text-rose-700 dark:text-rose-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                    >
                      আবার চেষ্টা করুন
                    </button>
                  </div>
                )}

                <div
                  data-testid="offer-picker-footer"
                  className="sticky bottom-0 z-10 px-3.5 py-2.5 sm:py-3 border-t border-[#EEF2F7] dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-end gap-2 shrink-0"
                >
                  <button
                    type="button"
                    disabled={sending}
                    onClick={onClose}
                    className="h-9 px-3.5 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-700 text-[12.5px] font-medium text-[#475569] dark:text-slate-200 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                  >
                    বাতিল
                  </button>
                  <button
                    type="button"
                    data-testid="offer-picker-send-btn"
                    disabled={sending || !selectedOfferItem || !onSendOffer}
                    onClick={handleConfirmSendOffer}
                    className={`h-9 px-4 rounded-xl text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      selectedOfferItem && !sending && onSendOffer
                        ? 'bg-[#EA580C] hover:bg-[#C2410C] text-white cursor-pointer'
                        : 'bg-[#E2E8F0] dark:bg-slate-800 text-[#94A3B8] cursor-not-allowed'
                    }`}
                  >
                    {sending ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>পাঠানো হচ্ছে...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>অফার কার্ড পাঠান</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <>
            {/* Search */}
            <div className="px-3.5 py-2.5 border-b border-[#EEF2F7] dark:border-slate-800 shrink-0">
              <div className="relative flex items-center">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  data-testid="product-picker-search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="পণ্য খুঁজুন..."
                  className="w-full h-9 pl-9 pr-8 rounded-xl bg-[#F8FAFC] dark:bg-slate-950/70 border border-[#E5EAF1] dark:border-slate-700 text-[13px] text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:bg-white dark:focus:bg-slate-950 focus:border-[#0F766E]/55"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="খোঁজ মুছুন"
                    className="absolute right-2 w-6 h-6 rounded-md text-[#94A3B8] hover:text-[#334155] dark:hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[11px] text-[#64748B] dark:text-slate-400">
                দাম শুধু আপনার দেখার জন্য — গ্রাহকের কার্ডে দাম দেখাবে না · সর্বোচ্চ {toBanglaDigits(maxSelect)}টি পণ্য
              </p>
            </div>

            {/* Selected tray */}
            {selectedProducts.length > 0 && (
              <div
                data-testid="product-picker-selected-tray"
                className="px-3.5 py-2 border-b border-[#EEF2F7] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/40 shrink-0"
              >
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {selectedProducts.map((p) => (
                    <span
                      key={p.id}
                      className="inline-flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-lg bg-white dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 text-[11.5px] font-medium text-[#0F172A] dark:text-slate-100 shrink-0 max-w-[160px]"
                    >
                      <span className="truncate">{p.name}</span>
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => toggleProduct(p.id)}
                        aria-label={`${p.name} বাদ দিন`}
                        className="w-4 h-4 rounded text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                {isMaxReached && (
                  <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    সর্বোচ্চ {toBanglaDigits(maxSelect)}টি পণ্য নির্বাচন করা হয়েছে
                  </p>
                )}
              </div>
            )}

            {/* Catalog List */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-[#F1F5F9] dark:divide-slate-800/80">
              {loading && activeCatalog.length === 0 ? (
                <div className="p-3.5 space-y-2.5" data-testid="product-picker-loading">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="flex items-center gap-3 animate-pulse">
                      <div className="w-11 h-11 rounded-lg bg-[#E2E8F0] dark:bg-slate-800 shrink-0" />
                      <div className="flex-1 space-y-1.5 min-w-0">
                        <div className="h-3.5 w-3/4 rounded bg-[#E2E8F0] dark:bg-slate-800" />
                        <div className="h-3 w-1/3 rounded bg-[#F1F5F9] dark:bg-slate-800/70" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : catalogError && activeCatalog.length === 0 ? (
                <div
                  className="px-4 py-8 flex flex-col items-center text-center gap-2.5"
                  data-testid="product-picker-catalog-error"
                >
                  <AlertCircle className="w-6 h-6 text-rose-500" />
                  <p className="text-[13px] font-medium text-[#0F172A] dark:text-white">
                    {catalogError}
                  </p>
                  {onRetryLoadCatalog && (
                    <button
                      type="button"
                      onClick={onRetryLoadCatalog}
                      className="h-8 px-3 rounded-lg border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] text-[12px] font-medium text-[#0F766E] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>আবার চেষ্টা করুন</span>
                    </button>
                  )}
                </div>
              ) : filteredProducts.length === 0 ? (
                <div
                  className="px-4 py-10 flex flex-col items-center text-center gap-2"
                  data-testid="product-picker-empty"
                >
                  <Package className="w-6 h-6 text-[#94A3B8]" />
                  <p className="text-[13px] font-medium text-[#475569] dark:text-slate-300">
                    কোনো পণ্য পাওয়া যায়নি
                  </p>
                </div>
              ) : (
                filteredProducts.slice(0, visibleLimit).map((product) => {
                  const isSelected = selectedSet.has(product.id);
                  const outOfStock = isProductManuallyOutOfStock(product);
                  const disabled = sending || (!isSelected && isMaxReached);
                  const price = getProductDisplayPrice(product);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleProduct(product.id)}
                      data-testid={`product-picker-row-${product.id}`}
                      aria-pressed={isSelected}
                      className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors ${
                        isSelected
                          ? 'bg-[#0F766E]/[0.06] dark:bg-[#0F766E]/15'
                          : disabled
                            ? 'opacity-50 cursor-not-allowed'
                            : 'hover:bg-[#F8FAFC] dark:hover:bg-slate-800/70 cursor-pointer'
                      }`}
                    >
                      <PickerProductThumb product={product} />
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium text-[#0F172A] dark:text-white truncate leading-snug">
                          {product.name}
                        </p>
                        <div className="mt-1 flex items-center gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                              outOfStock
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                outOfStock ? 'bg-rose-500' : 'bg-emerald-500'
                              }`}
                            />
                            {outOfStock ? 'স্টক শেষ' : 'ইন স্টক'}
                          </span>
                          {price > 0 && (
                            <span className="text-[11.5px] font-semibold text-[#475569] dark:text-slate-300 tabular-nums">
                              {formatBanglaTaka(price)}
                            </span>
                          )}
                        </div>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-[#0F766E] border-[#0F766E] text-white'
                            : 'border-[#CBD5E1] dark:border-slate-600 bg-white dark:bg-slate-900'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.75]" />}
                      </span>
                    </button>
                  );
                })
              )}
              {!loading && !catalogError && filteredProducts.length > visibleLimit && (
                <div className="px-3.5 py-2.5 flex justify-center border-t border-[#E5EAF1] dark:border-slate-800">
                  <button
                    type="button"
                    data-testid="product-picker-load-more"
                    onClick={() => setVisibleLimit((prev) => prev + 40)}
                    className="h-8 px-4 rounded-lg border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[12px] font-semibold text-[#334155] dark:text-slate-200 cursor-pointer"
                  >
                    আরো দেখুন ({toBanglaDigits(filteredProducts.length - visibleLimit)})
                  </button>
                </div>
              )}
            </div>

            {/* Inline send error banner (preserves selection) */}
            {sendError && (
              <div
                role="alert"
                data-testid="product-picker-send-error"
                className="px-3.5 py-2.5 bg-rose-50 dark:bg-rose-950/50 border-t border-rose-200 dark:border-rose-900/70 flex items-start justify-between gap-2 shrink-0"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <p className="text-[12px] font-medium text-rose-700 dark:text-rose-300 leading-snug">
                    {sendError}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={sending || selectedProducts.length === 0}
                  onClick={handleConfirmSend}
                  className="text-[11.5px] font-semibold text-rose-700 dark:text-rose-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                >
                  আবার চেষ্টা করুন
                </button>
              </div>
            )}

            {/* Footer */}
            <div
              data-testid="product-picker-footer"
              className="sticky bottom-0 z-10 px-3 py-2.5 sm:px-3.5 sm:py-3 border-t border-[#EEF2F7] dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 shrink-0"
            >
              {onSendOrderForm && (
                <button
                  type="button"
                  data-testid="product-picker-send-order-form-btn"
                  disabled={sending || selectedProducts.length !== 1}
                  title={
                    selectedProducts.length === 1
                      ? 'নির্বাচিত পণ্যের অর্ডার ফর্ম পাঠান'
                      : 'অর্ডার ফর্ম পাঠাতে ঠিক ১টি পণ্য নির্বাচন করুন'
                  }
                  onClick={() => {
                    if (!sending && selectedProducts.length === 1) {
                      onSendOrderForm(selectedProducts[0]);
                    }
                  }}
                  className={`h-9 px-2.5 sm:px-3 rounded-xl border text-[11.5px] sm:text-[12px] font-semibold inline-flex items-center gap-1 mr-auto whitespace-nowrap transition-colors ${
                    selectedProducts.length === 1 && !sending
                      ? 'border-[#0F766E] bg-[#0F766E]/[0.06] text-[#0F766E] dark:text-teal-300 hover:bg-[#0F766E]/12 cursor-pointer'
                      : 'border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/60 text-[#94A3B8] cursor-not-allowed'
                  }`}
                >
                  <span>অর্ডার ফর্ম পাঠান</span>
                </button>
              )}
              <button
                type="button"
                disabled={sending}
                onClick={onClose}
                className="h-9 px-3 sm:px-3.5 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-700 text-[12px] sm:text-[12.5px] font-medium text-[#475569] dark:text-slate-200 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                বাতিল
              </button>
              <button
                type="button"
                data-testid="product-picker-send-btn"
                disabled={sending || selectedProducts.length === 0}
                onClick={handleConfirmSend}
                className={`h-9 px-3 sm:px-4 rounded-xl text-[12px] sm:text-[12.5px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  selectedProducts.length > 0 && !sending
                    ? 'bg-[#B23A55] hover:bg-[#992F47] text-white cursor-pointer'
                    : 'bg-[#E2E8F0] dark:bg-slate-800 text-[#94A3B8] cursor-not-allowed'
                }`}
              >
                {sending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>পাঠানো হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {selectedProducts.length > 0
                        ? `কার্ড পাঠান (${toBanglaDigits(selectedProducts.length)})`
                        : 'কার্ড পাঠান'}
                    </span>
                  </>
                )}
              </button>
            </div>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
};
