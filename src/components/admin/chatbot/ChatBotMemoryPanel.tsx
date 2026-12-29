import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  ExternalLink,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  Phone,
  RefreshCw,
  Save,
  Search,
  Store,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type {
  AiBrainConfig,
  ChatBotCustomerMemory,
  ChatBotRetentionConfig,
  Order,
  SiteSettings,
} from '../../../types';
import {
  fetchChatBotMemories,
  forgetCustomerMemoryApi,
  syncChatBotMemoryFromOrdersApi,
  updateCustomerMemoryNoteApi,
} from '../../../lib/chatBotApiClient';
import { getUnifiedDeliverySettings } from '../../../utils/deliveryZoneHelper';
import { canonicalizeBdPhone } from '../../../utils/phoneUtils';
import { mergeDuplicateCustomerMemories } from '../../../lib/chatBotUnifiedSync';

interface ChatBotMemoryPanelProps {
  retention: ChatBotRetentionConfig;
  orders?: Order[];
  siteSettings?: SiteSettings;
  activeBrain?: AiBrainConfig;
  onNavigateToStoreSettings?: () => void;
  onRetentionUpdated?: (next: ChatBotRetentionConfig) => void;
}

const BN_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function toAsciiDigits(raw: string): string {
  return String(raw || '').replace(/[০-৯]/g, (c) => BN_DIGIT_MAP[c] || c);
}

function normalizePhone11(raw: string): string {
  const canon = canonicalizeBdPhone(raw);
  if (canon) return canon;
  const digits = toAsciiDigits(raw).replace(/\D/g, '');
  if (!digits) return '';
  let n = digits;
  if (digits.startsWith('8801') && digits.length >= 13) n = '0' + digits.slice(3, 13);
  else if (digits.startsWith('1') && digits.length === 10) n = '0' + digits;
  else if (digits.length > 11) n = digits.slice(-11);
  return /^01[3-9]\d{8}$/.test(n) ? n : digits;
}

export function maskPhoneForList(raw: string): string {
  const p = normalizePhone11(raw);
  if (p.length >= 5) {
    return `${p.slice(0, 3)}••••${p.slice(-2)}`;
  }
  return raw || '—';
}

function formatDateBn(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('bn-BD', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getInitials(name?: string): string {
  const clean = String(name || '').trim();
  if (!clean || clean === 'ক্রেতা') return 'ক';
  return clean.slice(0, 1).toUpperCase();
}

export const ChatBotMemoryPanel: React.FC<ChatBotMemoryPanelProps> = ({
  orders = [],
  siteSettings,
  activeBrain,
  onNavigateToStoreSettings,
}) => {
  const [memories, setMemories] = useState<ChatBotCustomerMemory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [confirmForgetCustomer, setConfirmForgetCustomer] = useState<ChatBotCustomerMemory | null>(null);
  const [deletingPhone, setDeletingPhone] = useState<string | null>(null);
  const [lastBackfillCount, setLastBackfillCount] = useState<number>(0);
  const [xadikActive, setXadikActive] = useState<boolean>(activeBrain?.provider === 'xadik_ai');
  const [sourceLabel, setSourceLabel] = useState<string>(
    activeBrain?.provider === 'xadik_ai' ? 'XADIK AI merchant থেকে' : ''
  );
  const [isStale, setIsStale] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [showFullPhone, setShowFullPhone] = useState(false);

  useEffect(() => {
    setShowFullPhone(false);
  }, [selectedPhone]);

  const autoBackfillSigRef = useRef<string>('');

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((cur) => (cur?.text === text ? null : cur));
    }, 4000);
  }, []);

  const loadMemories = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchChatBotMemories(false);
      let loaded = Array.isArray(res.memories) ? res.memories : [];
      const resXadikActive =
        typeof res.xadikActive === 'boolean' ? res.xadikActive : activeBrain?.provider === 'xadik_ai';
      setXadikActive(resXadikActive);
      setSourceLabel(typeof res.sourceLabel === 'string' ? res.sourceLabel : '');
      setIsStale(Boolean(res.isStale));
      setLastSyncedAt(typeof res.lastSyncedAt === 'string' ? res.lastSyncedAt : null);
      if (typeof res.lastBackfillCount === 'number' && res.lastBackfillCount > 0) {
        setLastBackfillCount(res.lastBackfillCount);
      }

      // When XADIK AI is active, XADIK merchant is the single source of truth — do not mix in local order backfill
      const orderSig = `${orders.length}:${orders[0]?.id || ''}`;
      const needsOrderBackfill =
        !resXadikActive &&
        orders.length > 0 &&
        (!res.backfilledAt || loaded.length === 0) &&
        autoBackfillSigRef.current !== orderSig;

      if (needsOrderBackfill) {
        autoBackfillSigRef.current = orderSig;
        const synced = await syncChatBotMemoryFromOrdersApi(orders).catch(() => null);
        if (synced && Array.isArray(synced.memories)) {
          loaded = synced.memories;
          if (typeof synced.newlyCreatedCount === 'number' && synced.newlyCreatedCount > 0) {
            setLastBackfillCount(synced.newlyCreatedCount);
          } else if (typeof synced.lastBackfillCount === 'number' && synced.lastBackfillCount > 0) {
            setLastBackfillCount(synced.lastBackfillCount);
          }
          if (typeof synced.xadikActive === 'boolean') {
            setXadikActive(synced.xadikActive);
          }
        }
      }

      const mergedLoaded = mergeDuplicateCustomerMemories(loaded);
      setMemories(mergedLoaded);
      setSelectedPhone((prev) => {
        if (prev && mergedLoaded.some((m) => m.phone === prev)) return prev;
        return mergedLoaded[0]?.phone || null;
      });
    } catch (err: any) {
      setLoadError(err?.message || 'কাস্টমার মেমরি লোড করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setLoading(false);
    }
  }, [orders, activeBrain?.provider]);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories]);

  useEffect(() => {
    setXadikActive(activeBrain?.provider === 'xadik_ai');
  }, [activeBrain?.provider]);

  const selectedCustomer = useMemo(
    () => memories.find((m) => m.phone === selectedPhone) || null,
    [memories, selectedPhone]
  );

  useEffect(() => {
    setNoteDraft(selectedCustomer?.notes || '');
  }, [selectedCustomer?.phone, selectedCustomer?.notes]);

  const filteredMemories = useMemo(() => {
    const q = toAsciiDigits(search).trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    const qCanon = canonicalizeBdPhone(search);
    if (!q) return memories;
    return memories.filter((m) => {
      const phoneCanon = canonicalizeBdPhone(m.phone);
      const phoneAscii = phoneCanon || normalizePhone11(m.phone);
      const hay = [
        m.name,
        m.phone,
        phoneCanon,
        m.address,
        m.area,
        m.district,
        m.notes,
        ...(m.productsBought || []),
        ...(m.pastOrderIds || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return (
        hay.includes(q) ||
        (Boolean(qCanon) && phoneCanon === qCanon) ||
        (qDigits.length >= 2 && phoneAscii.includes(qDigits))
      );
    });
  }, [memories, search]);

  const liveDelivery = useMemo(() => getUnifiedDeliverySettings(siteSettings), [siteSettings]);

  const handleManualSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await syncChatBotMemoryFromOrdersApi(orders, { force: true });
      const mergedSynced = Array.isArray(res.memories)
        ? mergeDuplicateCustomerMemories(res.memories)
        : [];
      if (Array.isArray(res.memories)) {
        setMemories(mergedSynced);
        setSelectedPhone((prev) => {
          if (prev && mergedSynced.some((m) => m.phone === prev)) return prev;
          return mergedSynced[0]?.phone || null;
        });
      }
      if (typeof res.xadikActive === 'boolean') {
        setXadikActive(res.xadikActive);
      }
      const created = Number(res.newlyCreatedCount || 0);
      if (created > 0) setLastBackfillCount(created);
      showToast(
        'ok',
        created > 0
          ? `নতুন ${created} জন ক্রেতার মেমরি যুক্ত হয়েছে (মোট ${mergedSynced.length} জন)।`
          : `মেমরি হালনাগাদ হয়েছে — মোট ${mergedSynced.length} জন ক্রেতা সংরক্ষিত।`
      );
    } catch (err: any) {
      showToast('err', err?.message || 'মেমরি সিঙ্ক করা যায়নি');
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveNote = async () => {
    if (!selectedCustomer || savingNote) return;
    setSavingNote(true);
    try {
      const res = await updateCustomerMemoryNoteApi(selectedCustomer.phone, {
        notes: noteDraft.trim(),
      });
      if (res.memory) {
        setMemories((prev) => prev.map((m) => (m.phone === res.memory!.phone ? res.memory! : m)));
      } else {
        setMemories((prev) =>
          prev.map((m) =>
            m.phone === selectedCustomer.phone
              ? { ...m, notes: noteDraft.trim(), updatedAt: new Date().toISOString() }
              : m
          )
        );
      }
      showToast(
        'ok',
        xadikActive && res.xadikSync?.synced
          ? 'নোট সংরক্ষিত ও XADIK AI-তে sync হয়েছে।'
          : 'নোট সংরক্ষিত হয়েছে (শুধু KenaX-এ)।'
      );
    } catch (err: any) {
      showToast('err', err?.message || 'নোট সংরক্ষণ ব্যর্থ হয়েছে');
    } finally {
      setSavingNote(false);
    }
  };

  const handleConfirmForget = async () => {
    const target = confirmForgetCustomer;
    if (!target || deletingPhone) return;
    setDeletingPhone(target.phone);
    try {
      const ok = await forgetCustomerMemoryApi(target.phone);
      if (!ok) throw new Error('Delete failed');
      const remaining = memories.filter((m) => m.phone !== target.phone);
      setMemories(remaining);
      if (selectedPhone === target.phone) {
        setSelectedPhone(remaining[0]?.phone || null);
        setMobileDrawerOpen(false);
      }
      setConfirmForgetCustomer(null);
      showToast('ok', `${target.name || 'ক্রেতা'}-এর মেমরি মুছে ফেলা হয়েছে। তাঁর অর্ডার ও চ্যাট অক্ষত আছে।`);
    } catch {
      showToast('err', 'কাস্টমার মেমরি মুছে ফেলা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setDeletingPhone(null);
    }
  };

  const handleSelectCustomer = (cust: ChatBotCustomerMemory) => {
    setSelectedPhone(cust.phone);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileDrawerOpen(true);
    }
  };

  const handleCopyPhone = (phone: string) => {
    if (!navigator?.clipboard) return;
    navigator.clipboard.writeText(phone).then(() => {
      setCopiedPhone(true);
      window.setTimeout(() => setCopiedPhone(false), 1800);
    }).catch(() => {});
  };

  const renderSyncLabel = (m: ChatBotCustomerMemory) => {
    const isSyncedToXadik = xadikActive && m.syncStatus === 'synced';
    return (
      <span
        className={`text-[12px] font-medium ${
          isSyncedToXadik ? 'text-[#0F766E]' : 'text-slate-500'
        }`}
      >
        {isSyncedToXadik ? 'XADIK-এ sync হয়েছে' : 'শুধু KenaX-এ'}
      </span>
    );
  };

  const renderDetailContent = (cust: ChatBotCustomerMemory, isDrawer = false) => {
    const orderCount = cust.totalOrders || cust.orderCount || cust.pastOrderIds?.length || 0;
    const historyList = Array.isArray(cust.orderHistory) && cust.orderHistory.length > 0
      ? cust.orderHistory
      : (cust.pastOrderIds || []).map((oid) => ({
          orderId: oid,
          date: cust.lastOrderDate || cust.lastSeenAt,
          totalAmount: 0,
          items: [] as Array<{ name: string; quantity: number; price: number; variant?: string }>,
        }));

    return (
      <div className="space-y-4">
        {/* Identity Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-[#0F766E]/10 text-[#0F766E] font-bold text-base flex items-center justify-center shrink-0">
              {getInitials(cust.name)}
            </div>
            <div className="min-w-0">
              <h4 className="text-base font-bold text-slate-900 truncate">
                {cust.name || 'নাম অজানা ক্রেতা'}
              </h4>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 tabular-nums">
                  <Phone className="w-3.5 h-3.5 text-[#0F766E]" />
                  {showFullPhone ? cust.phone : maskPhoneForList(cust.phone)}
                </span>
                <button
                  type="button"
                  onClick={() => setShowFullPhone((v) => !v)}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-slate-500 hover:text-[#0F766E] cursor-pointer"
                  aria-label={showFullPhone ? 'নম্বর লুকান' : 'সম্পূর্ণ নম্বর দেখুন'}
                >
                  {showFullPhone ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  {showFullPhone ? 'লুকান' : 'দেখান'}
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyPhone(cust.phone)}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  aria-label="নম্বর কপি করুন"
                >
                  {copiedPhone ? (
                    <>
                      <Check className="w-3 h-3 text-[#0F766E]" />
                      কপি হয়েছে
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      কপি
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
          {isDrawer && (
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              className="w-11 h-11 rounded-2xl border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 shrink-0 cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Summary Metrics & Sync Status */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-slate-50 border border-slate-100 px-3.5 py-2.5">
            <div className="text-[12px] text-slate-500">মোট অর্ডার</div>
            <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
              {orderCount}টি অর্ডার
            </div>
          </div>
          <div className="rounded-2xl bg-slate-50 border border-slate-100 px-3.5 py-2.5">
            <div className="text-[12px] text-slate-500">শেষ অর্ডার / চ্যাট</div>
            <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
              {formatDateBn(cust.lastOrderDate || cust.lastSeenAt)}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs px-1">
          <span className="text-slate-500">সিঙ্ক অবস্থা</span>
          {renderSyncLabel(cust)}
        </div>

        {/* Saved Address */}
        <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4 sm:p-5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <MapPin className="w-3.5 h-3.5 text-[#0F766E]" />
            সংরক্ষিত ঠিকানা
          </div>
          <p className="text-xs text-slate-700 leading-relaxed">
            {cust.address || [cust.area, cust.district].filter(Boolean).join(', ') || 'এখনো ঠিকানা সংরক্ষিত হয়নি'}
          </p>
          {(cust.area || cust.district) && cust.address && (
            <p className="text-[12px] text-slate-500">
              এলাকা: {[cust.area, cust.district].filter(Boolean).join(', ')}
            </p>
          )}
        </div>

        {/* Bought Products & Variants */}
        {((cust.productsBought && cust.productsBought.length > 0) ||
          (cust.preferredVariants && cust.preferredVariants.length > 0)) && (
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-[#0F766E]" />
              কেনা পণ্য ও ভ্যারিয়েন্ট
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              {(cust.productsBought || []).join(', ')}
              {cust.preferredVariants && cust.preferredVariants.length > 0
                ? ` (${cust.preferredVariants.join(', ')})`
                : ''}
            </p>
          </div>
        )}

        {/* Order History */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-700">অর্ডার ইতিহাস</div>
          {historyList.length === 0 ? (
            <p className="text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2">
              এই নম্বরটি চ্যাট থেকে সংরক্ষিত হয়েছে; এখনো অর্ডার যুক্ত হয়নি।
            </p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {historyList.map((ord) => (
                <div
                  key={ord.orderId}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 tabular-nums">#{ord.orderId}</span>
                    <div className="flex items-center gap-2 text-[12px] text-slate-500 tabular-nums">
                      {ord.totalAmount > 0 && (
                        <span className="font-semibold text-slate-800">৳{ord.totalAmount.toLocaleString()}</span>
                      )}
                      <span>{formatDateBn(ord.date)}</span>
                    </div>
                  </div>
                  {ord.items && ord.items.length > 0 && (
                    <div className="text-[12px] text-slate-600">
                      {ord.items
                        .map(
                          (it) =>
                            `${it.name}${it.variant ? ` (${it.variant})` : ''} × ${it.quantity}`
                        )
                        .join(' • ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Editable Owner Note */}
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Edit3 className="w-3.5 h-3.5 text-[#0F766E]" />
            বটের শেখানো নোট / পছন্দ (সম্পাদনাযোগ্য)
          </label>
          <textarea
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            rows={3}
            placeholder="যেমন: এই customer সবসময় COD চায় বা সন্ধ্যায় কল করতে বলেছেন"
            className="w-full rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E]"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleSaveNote}
              disabled={savingNote || noteDraft === (cust.notes || '')}
              className="min-h-[44px] px-4 rounded-2xl bg-[#0F766E] hover:bg-[#0D625B] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {savingNote ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              নোট সংরক্ষণ করুন
            </button>
            <button
              type="button"
              onClick={() => setConfirmForgetCustomer(cust)}
              className="min-h-[44px] px-3.5 rounded-2xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              ভুলে যাও
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Notice Toast */}
      {notice && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold border ${
            notice.type === 'ok'
              ? 'bg-[#0F766E]/10 border-[#0F766E]/25 text-[#0F766E]'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {notice.text}
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="rounded-2xl px-4 py-3 text-xs font-medium border bg-rose-50 border-rose-200 text-rose-800 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadMemories()}
            className="h-8 px-3 rounded-lg bg-white border border-rose-300 text-rose-700 font-semibold hover:bg-rose-100 cursor-pointer inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            আবার চেষ্টা করুন
          </button>
        </div>
      )}

      {/* Clean Header + Instant Search */}
      <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">মেমরি</h2>
              {sourceLabel && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-semibold border ${
                    xadikActive
                      ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                      : 'bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  {sourceLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600">
              {xadikActive
                ? 'XADIK AI সক্রিয় থাকায় এখানে XADIK merchant-এর ক্রেতা মেমরি দেখানো হচ্ছে।'
                : 'বট কীভাবে আপনার ক্রেতা, দোকানের লাইভ তথ্য ও চলতি চ্যাটের প্রসঙ্গ মনে রাখে তা এখানে দেখুন ও নিয়ন্ত্রণ করুন।'}
            </p>
            <p className="text-[12px] text-slate-500">
              শুধু কাস্টমার মেমরি শেষ অ্যাক্টিভিটি থেকে ৯০ দিন পর্যন্ত থাকে। সেশন মেমরি চ্যাট বন্ধ হলেই মুছে যায় এবং দোকানের দাম/ডেলিভারি সবসময় লাইভ পড়া হয়।
            </p>
          </div>
          {!xadikActive && (
            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncing}
              className="min-h-[44px] px-4 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
            >
              {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E]" /> : <RefreshCw className="w-3.5 h-3.5 text-[#0F766E]" />}
              অর্ডার ও চ্যাট থেকে রিফ্রেশ
            </button>
          )}
        </div>

        {isStale && (
          <div
            role="status"
            className="rounded-2xl border border-[#F2A007]/40 bg-[#FFF9EC] px-3.5 py-2.5 text-xs text-amber-900"
          >
            সর্বশেষ সিঙ্ক করা XADIK মেমরি দেখানো হচ্ছে — সংযোগ অফলাইন বা পুরোনো।
            {lastSyncedAt ? ` (শেষ সিঙ্ক: ${new Date(lastSyncedAt).toLocaleString('bn-BD')})` : ''}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="যেমন: 01XXXXXXXXX বা ক্রেতার নাম"
              className="w-full h-11 pl-10 pr-4 rounded-2xl border border-slate-200 bg-slate-50/50 focus:bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] tabular-nums"
            />
          </div>
          <div className="text-xs text-slate-600 tabular-nums shrink-0">
            মোট সংরক্ষিত ক্রেতা: <span className="font-bold text-slate-900">{memories.length}</span> জন
          </div>
        </div>

        {lastBackfillCount > 0 && memories.length > 0 && (
          <p className="text-[12px] text-[#0F766E] font-medium tabular-nums">
            আগের অর্ডার ও চ্যাট থেকে {lastBackfillCount} জন ক্রেতার মেমরি নিরাপদভাবে যুক্ত হয়েছে (কোনো অর্ডার বা চ্যাট পরিবর্তন করা হয়নি)।
          </p>
        )}
      </div>

      {/* Section 1: Customer Memory List + Detail Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm font-bold text-slate-900">
              ১. কাস্টমার মেমরি (ফোন নম্বর অনুযায়ী)
            </h3>
            <span className="text-[12px] text-slate-500">তালিকায় ফোন নম্বর গোপন রাখা হয়েছে</span>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center">
              <Loader2 className="w-5 h-5 animate-spin text-[#0F766E] mx-auto mb-2" />
              <p className="text-xs text-slate-500">কাস্টমার মেমরি লোড হচ্ছে...</p>
            </div>
          ) : filteredMemories.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-2">
              <User className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">
                {search ? 'খোঁজ অনুযায়ী কোনো ক্রেতা পাওয়া যায়নি' : 'এখনো কোনো কাস্টমার মেমরি নেই'}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                {search
                  ? 'অন্য নাম বা ১১-সংখ্যার মোবাইল নম্বর দিয়ে খুঁজে দেখুন।'
                  : 'বৈধ ১১-সংখ্যার মোবাইল নম্বরসহ নতুন অর্ডার এলে বা ক্রেতা চ্যাটে নম্বর দিলে এখানে স্বয়ংক্রিয়ভাবে তাঁর মেমরি তৈরি হবে।'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredMemories.map((m) => {
                const isSelected = m.phone === selectedPhone;
                const orderCount = m.totalOrders || m.orderCount || m.pastOrderIds?.length || 0;
                return (
                  <button
                    key={m.phone}
                    type="button"
                    onClick={() => handleSelectCustomer(m)}
                    className={`w-full text-left rounded-2xl p-4 border transition-colors cursor-pointer min-h-[68px] ${
                      isSelected
                        ? 'bg-[#FFF9EC] border-[#F2A007] shadow-xs'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-full font-bold text-sm flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-[#0F766E] text-white'
                              : 'bg-[#0F766E]/10 text-[#0F766E]'
                          }`}
                        >
                          {getInitials(m.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-slate-900 truncate">
                              {m.name || 'ক্রেতা'}
                            </span>
                            <span className="text-xs font-medium text-slate-600 tabular-nums">
                              {maskPhoneForList(m.phone)}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 truncate mt-0.5">
                            {[m.area, m.district].filter(Boolean).join(', ') ||
                              m.address ||
                              'ঠিকানা এখনো নেই'}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0 space-y-0.5">
                        <div className="text-xs font-bold text-slate-900 tabular-nums">
                          {orderCount} অর্ডার
                        </div>
                        <div className="text-[12px] text-slate-500 tabular-nums">
                          {formatDateBn(m.lastOrderDate || m.lastSeenAt)}
                        </div>
                        <div>{renderSyncLabel(m)}</div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop Detail Panel */}
        <div className="hidden lg:block lg:col-span-5 lg:sticky lg:top-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs">
            {selectedCustomer ? (
              renderDetailContent(selectedCustomer, false)
            ) : (
              <div className="py-12 text-center space-y-2">
                <User className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-xs text-slate-500">
                  বিস্তারিত দেখতে বাম পাশের তালিকা থেকে একজন ক্রেতা নির্বাচন করুন।
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Section 2: Shop Memory (Live Read-Only Strip) */}
      <div className="rounded-2xl bg-[#FFF9EC] border border-[#F2A007]/35 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-[#0F766E]" />
            <h3 className="text-sm font-bold text-slate-900">
              ২. শপ মেমরি (সবসময় স্টোর থেকে লাইভ পড়া হয়)
            </h3>
          </div>
          {onNavigateToStoreSettings && (
            <button
              type="button"
              onClick={onNavigateToStoreSettings}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer self-start sm:self-auto"
            >
              সেটিংসে পরিবর্তন করুন
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-2xl bg-white border border-[#F2A007]/25 px-3.5 py-2.5">
            <div className="text-[12px] text-slate-500">ঢাকার ভিতরে ডেলিভারি</div>
            <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
              ৳{liveDelivery.insideDhakaFee}
            </div>
          </div>
          <div className="rounded-2xl bg-white border border-[#F2A007]/25 px-3.5 py-2.5">
            <div className="text-[12px] text-slate-500">ঢাকার বাইরে ডেলিভারি</div>
            <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
              ৳{liveDelivery.outsideDhakaFee}
            </div>
          </div>
          <div className="rounded-2xl bg-white border border-[#F2A007]/25 px-3.5 py-2.5">
            <div className="text-[12px] text-slate-500">ফ্রি ডেলিভারি শর্ত</div>
            <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
              {liveDelivery.isFreeDeliveryEnabled
                ? `৳${liveDelivery.freeDeliveryThreshold.toLocaleString()}+ অর্ডারে`
                : 'চালু নেই'}
            </div>
          </div>
          <div className="rounded-2xl bg-white border border-[#F2A007]/25 px-3.5 py-2.5">
            <div className="text-[12px] text-slate-500">পেমেন্ট ও রিটার্ন নীতি</div>
            <div className="text-xs font-semibold text-slate-800 mt-0.5">
              COD চালু • ডেলিভারির সময় যাচাই ও রিটার্ন
            </div>
          </div>
        </div>
      </div>

      {/* Section 3: Compact Session Memory Example Card */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div className="space-y-1">
            <h3 className="text-xs font-bold text-slate-900">
              ৩. সেশন মেমরি (শুধু চালু থাকা চ্যাটের ভেতর কাজ করে)
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              উদাহরণ: ক্রেতা বললো <span className="font-semibold text-slate-900">“লালটা নিবো”</span>, তারপর লিখলো{' '}
              <span className="font-semibold text-slate-900">“দাম কত?”</span> — বট বুঝে নেয় সে লাল পণ্যটির দাম জানতে চাইছে এবং স্টোরের লাইভ দাম বলে। চ্যাট শেষ হলেই এটি মুছে যায়।
            </p>
          </div>
        </div>
      </div>

      {/* Mobile Bottom Sheet Detail Drawer (<1024px) */}
      {mobileDrawerOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end bg-slate-950/50">
          <div
            className="flex-1"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="bg-white rounded-t-2xl max-h-[86vh] overflow-y-auto p-5 shadow-2xl border-t border-slate-200">
            {renderDetailContent(selectedCustomer, true)}
          </div>
        </div>
      )}

      {/* Forget Memory Confirmation Modal (no browser confirm) */}
      {confirmForgetCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              কাস্টমার মেমরি মুছে ফেলবেন?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              <span className="font-semibold text-slate-900">
                {confirmForgetCustomer.name || 'ক্রেতা'} ({confirmForgetCustomer.phone})
              </span>
              -এর সংরক্ষিত মেমরি ও নোট মুছে যাবে এবং বট পরবর্তীতে তাঁকে নতুন ক্রেতা হিসেবে দেখবে। তাঁর কোনো অর্ডার বা ইনবক্স চ্যাট মুছবে না।
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmForgetCustomer(null)}
                disabled={Boolean(deletingPhone)}
                className="min-h-[44px] px-4 rounded-2xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmForget}
                disabled={Boolean(deletingPhone)}
                className="min-h-[44px] px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {deletingPhone ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                হ্যাঁ, মেমরি মুছে ফেলুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
