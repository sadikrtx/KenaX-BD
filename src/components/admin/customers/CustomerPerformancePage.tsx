import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  MessageCircle,
  PhoneCall,
  StickyNote,
  Download,
  Printer,
  LayoutDashboard,
  TrendingUp,
  Wallet,
  Globe,
  Receipt,
  ShoppingBag,
  Truck,
  ShieldAlert,
  Star,
  History,
  MapPin,
  Mail,
  Calendar,
  Award,
  UserCheck,
  UserRound,
  Package,
  Ticket,
  RotateCcw,
  PackageX,
  Wrench,
  CheckCircle2,
  XCircle,
  Clock,
  Send,
  ExternalLink,
} from 'lucide-react';
import type {
  CustomerRecord,
  CustomerStaffNote,
  Order,
  Product,
  Review,
  StaffUser,
  StockLog,
  UserRole,
} from '../../../types';
import { useLanguage } from '../../../context/LanguageContext';
import { getOptimizedImageUrl } from '../../../utils/imageOptimizer';
import {
  CustomerPerformanceTab,
  buildDownloadableCustomerReportHtml,
  computeCustomerPerformance,
  findCustomerIdentity,
  getOrderRawPhone,
  getWhatsAppPhoneDigits,
  resolveCustomerIdentities,
} from './customerIdentityEngine';
import {
  HorizontalMetricBars,
  MonthlySpendGraph,
  OrdersTrendGraph,
  SoftDonutChart,
} from './CustomerPerformanceCharts';
import { CustomerNotesDrawer } from './CustomerNotesDrawer';
import {
  formatPerfDate,
  formatPerfDateTime,
  formatPerfDecimal,
  formatPerfNumber,
  formatPerfTaka,
  getStatusLabelAndTone,
  maskPhoneBangla,
} from '../products/productPerformanceEngine';
import {
  getCurrentNavId,
  loadNavViewSnapshot,
  saveNavViewSnapshot,
  useHistoryModal,
} from '../../../utils/navigationHistory';
import { formatCustomerEmailDisplay } from '../../../utils/customerEmailPlaceholder';

interface CustomerPerformancePageProps {
  customerKey: string | null;
  customers: CustomerRecord[];
  orders: Order[];
  products: Product[];
  reviews: Review[];
  stockLogs: StockLog[];
  staffNotes: CustomerStaffNote[];
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  currentAuthUid?: string | null;
  onBackToCustomers: () => void;
  onNavigateToOrder: (orderId: string) => void;
  onNavigateToProduct?: (productId: string) => void;
  onEditCustomer?: (customerId: string, updatedData: Partial<CustomerRecord>) => void;
  onAddStaffNote: (payload: {
    identityKey: string;
    normalizedPhone?: string;
    customerEmail?: string;
    text: string;
  }) => Promise<void>;
  onUpdateStaffNote: (noteId: string, text: string) => Promise<void>;
  onDeleteStaffNote: (noteId: string) => Promise<void>;
}

interface TabDef {
  id: CustomerPerformanceTab;
  bn: string;
  en: string;
  icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
  iconTint: string;
}

const CUSTOMER_TABS: TabDef[] = [
  {
    id: 'overview',
    bn: 'ওভারভিউ',
    en: 'Overview',
    icon: LayoutDashboard,
    activeClass: 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs',
    iconTint: 'text-[#0F766E] dark:text-teal-400',
  },
  {
    id: 'spending',
    bn: 'খরচ বিশ্লেষণ',
    en: 'Spending',
    icon: TrendingUp,
    activeClass: 'bg-indigo-600 text-white border-indigo-600 shadow-xs',
    iconTint: 'text-indigo-600 dark:text-indigo-400',
  },
  {
    id: 'payments',
    bn: 'পেমেন্ট ও ফাইন্যান্স',
    en: 'Payments',
    icon: Wallet,
    activeClass: 'bg-emerald-600 text-white border-emerald-600 shadow-xs',
    iconTint: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    id: 'landing-pages',
    bn: 'ল্যান্ডিং পেজ',
    en: 'Landing Pages',
    icon: Globe,
    activeClass: 'bg-sky-600 text-white border-sky-600 shadow-xs',
    iconTint: 'text-sky-600 dark:text-sky-400',
  },
  {
    id: 'orders',
    bn: 'অর্ডার ইতিহাস',
    en: 'Orders',
    icon: Receipt,
    activeClass: 'bg-violet-600 text-white border-violet-600 shadow-xs',
    iconTint: 'text-violet-600 dark:text-violet-400',
  },
  {
    id: 'products',
    bn: 'কেনা পণ্য',
    en: 'Products',
    icon: ShoppingBag,
    activeClass: 'bg-amber-600 text-white border-amber-600 shadow-xs',
    iconTint: 'text-amber-600 dark:text-amber-400',
  },
  {
    id: 'delivery',
    bn: 'ডেলিভারি ইতিহাস',
    en: 'Deliveries',
    icon: Truck,
    activeClass: 'bg-cyan-600 text-white border-cyan-600 shadow-xs',
    iconTint: 'text-cyan-600 dark:text-cyan-400',
  },
  {
    id: 'returns-issues',
    bn: 'রিটার্ন ও সমস্যা',
    en: 'Returns & Issues',
    icon: ShieldAlert,
    activeClass: 'bg-rose-600 text-white border-rose-600 shadow-xs',
    iconTint: 'text-rose-600 dark:text-rose-400',
  },
  {
    id: 'reviews',
    bn: 'রিভিউ',
    en: 'Reviews',
    icon: Star,
    activeClass: 'bg-orange-600 text-white border-orange-600 shadow-xs',
    iconTint: 'text-orange-600 dark:text-orange-400',
  },
  {
    id: 'timeline',
    bn: 'টাইমলাইন',
    en: 'Timeline',
    icon: History,
    activeClass: 'bg-slate-700 text-white border-slate-700 shadow-xs',
    iconTint: 'text-slate-600 dark:text-slate-300',
  },
];

export const CustomerPerformancePage: React.FC<CustomerPerformancePageProps> = ({
  customerKey,
  customers,
  orders,
  products,
  reviews,
  stockLogs,
  staffNotes,
  currentRole,
  currentStaff,
  currentAuthUid,
  onBackToCustomers,
  onNavigateToOrder,
  onNavigateToProduct,
  onEditCustomer,
  onAddStaffNote,
  onUpdateStaffNote,
  onDeleteStaffNote,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const [activeTab, setActiveTab] = useState<CustomerPerformanceTab>(() => {
    const snap = loadNavViewSnapshot(getCurrentNavId());
    if (snap?.ptab && CUSTOMER_TABS.some((t) => t.id === snap.ptab)) {
      return snap.ptab as CustomerPerformanceTab;
    }
    return 'overview';
  });
  const [isNotesOpen, setIsNotesOpen] = useState(false);

  useHistoryModal(isNotesOpen, () => setIsNotesOpen(false), 'customer-perf-notes-drawer');

  useEffect(() => {
    saveNavViewSnapshot(getCurrentNavId(), { ptab: activeTab });
  }, [activeTab]);

  const identities = useMemo(
    () => resolveCustomerIdentities(customers, orders),
    [customers, orders]
  );

  const identity = useMemo(
    () => findCustomerIdentity(identities, customerKey),
    [identities, customerKey]
  );

  const perf = useMemo(() => {
    if (!identity) return null;
    return computeCustomerPerformance({
      identity,
      products,
      reviews,
      stockLogs,
      staffNotes,
      isBn,
    });
  }, [identity, products, reviews, stockLogs, staffNotes, isBn]);

  if (!identity || !perf) {
    return (
      <div className="min-h-[60vh] bg-[#FFF9EC] dark:bg-slate-950 p-4 sm:p-6">
        <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/50 text-[#0F766E] mx-auto flex items-center justify-center">
            <UserRound className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {isBn ? 'গ্রাহকের প্রোফাইল পাওয়া যায়নি' : 'Customer profile not found'}
          </h2>
          <button
            type="button"
            onClick={onBackToCustomers}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isBn ? 'গ্রাহক তালিকায় ফিরুন' : 'Back to Customers'}</span>
          </button>
        </div>
      </div>
    );
  }

  const waDigits = getWhatsAppPhoneDigits(identity.primaryPhone);
  const waHref = waDigits ? `https://wa.me/${waDigits}` : undefined;
  const telHref = identity.primaryPhone ? `tel:${identity.primaryPhone}` : undefined;
  const totalNotesCount = perf.staffNotes.length + perf.customerOwnNotes.length;

  const handleDownloadReport = () => {
    const html = buildDownloadableCustomerReportHtml(perf, isBn);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = (identity.primaryPhone || identity.displayName || 'customer')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 40);
    a.href = url;
    a.download = `KenaX_Customer_${safeName}_${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrintReport = () => {
    window.print();
  };

  const tabCountFor = (id: CustomerPerformanceTab): number | null => {
    switch (id) {
      case 'orders':
        return perf.totalOrders;
      case 'products':
        return perf.purchasedProducts.length;
      case 'delivery':
        return perf.deliveries.length;
      case 'landing-pages':
        return perf.landingPageOrdersTotal;
      case 'returns-issues':
        return perf.totalIssuesCount;
      case 'reviews':
        return perf.reviews.length;
      case 'timeline':
        return perf.timeline.length;
      default:
        return null;
    }
  };

  const avatarInitial = (identity.displayName || 'C').trim().charAt(0).toUpperCase();

  return (
    <div className="min-h-full bg-[#FFF9EC] dark:bg-slate-950 -m-3 sm:-m-6 p-3 sm:p-6">
      {/* ====================================================================
       * INTERACTIVE SCREEN VIEW (Hidden on Print)
       * ================================================================== */}
      <div className="max-w-7xl mx-auto space-y-5 print:hidden">
        {/* TOP HEADER CARD */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-4">
          {/* Top Row: Back + Identity + Action Icons */}
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <button
                type="button"
                onClick={onBackToCustomers}
                aria-label={isBn ? 'গ্রাহক তালিকায় ফিরুন' : 'Back to Customers'}
                className="p-2 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0F766E] hover:text-[#0F766E] transition-colors shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>

              {/* Avatar Initial */}
              <div
                className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center text-lg sm:text-xl font-bold shrink-0 ${
                  identity.isAccount
                    ? 'bg-teal-50 dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 border border-teal-200 dark:border-teal-800'
                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                }`}
              >
                {avatarInitial}
              </div>

              {/* Identity Metadata */}
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight truncate">
                    {identity.displayName}
                  </h1>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold border ${
                      identity.isAccount
                        ? 'bg-teal-50 dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 border-teal-200 dark:border-teal-800'
                        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                    }`}
                  >
                    {identity.isAccount ? (
                      <UserCheck className="w-3 h-3" />
                    ) : (
                      <UserRound className="w-3 h-3" />
                    )}
                    <span>
                      {identity.isAccount
                        ? isBn
                          ? 'অ্যাকাউন্ট'
                          : 'Account'
                        : isBn
                        ? 'গেস্ট'
                        : 'Guest'}
                    </span>
                  </span>
                  {identity.isBlocked && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                      {isBn ? 'ব্লকড' : 'Blocked'}
                    </span>
                  )}
                </div>

                {/* Names Used / Aliases (when multiple names exist on this phone/identity) */}
                {identity.namesUsed.length > 1 && (
                  <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold">
                      {isBn ? 'আরও নাম:' : 'Also known as:'}
                    </span>
                    <span className="font-medium">
                      {identity.namesUsed.slice(1).join(' · ')}
                    </span>
                  </div>
                )}

                {/* Contact, Email, District, First Order Date */}
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  {identity.primaryPhone && (
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-100">
                      <PhoneCall className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{maskPhoneBangla(identity.primaryPhone, isBn)}</span>
                    </span>
                  )}
                  {identity.alternatePhones.length > 0 && (
                    <span className="text-slate-500 dark:text-slate-400">
                      {isBn ? 'বিকল্প:' : 'Alt:'}{' '}
                      {identity.alternatePhones
                        .map((p) => maskPhoneBangla(p, isBn))
                        .join(', ')}
                    </span>
                  )}
                  {(() => {
                    const emailDisplay = formatCustomerEmailDisplay(identity.email, isBn);
                    return (
                      <span
                        className={`inline-flex items-center gap-1 min-w-0 ${
                          emailDisplay.isPlaceholder ? 'text-slate-400 italic' : ''
                        }`}
                      >
                        <Mail className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span className="truncate max-w-[220px]">{emailDisplay.text}</span>
                      </span>
                    );
                  })()}
                  {(identity.primaryDistrict || identity.primaryAddress) && (
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span className="truncate max-w-[260px]">
                        {identity.primaryDistrict || identity.primaryAddress}
                      </span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                    <Calendar className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                    <span>
                      {isBn ? 'প্রথম অর্ডার:' : 'First order:'}{' '}
                      {formatPerfDate(identity.firstOrderDate, isBn)}
                    </span>
                  </span>
                </div>

                {/* H6: Manual Tag Selector on Detail/Performance View */}
                {identity.primaryAccount && onEditCustomer && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {(
                      [
                        {
                          value: 'vip',
                          label: 'VIP',
                          activeCls: 'bg-[#F2A007] text-white border-[#F2A007]',
                          idleCls: 'bg-[#FFF5D6] text-[#9A6300] border-[#F2A007]/40 hover:opacity-90',
                        },
                        {
                          value: 'regular',
                          label: isBn ? 'নিয়মিত' : 'Regular',
                          activeCls: 'bg-[#0F766E] text-white border-[#0F766E]',
                          idleCls: 'bg-teal-50 text-[#0F766E] border-teal-200 hover:bg-teal-100',
                        },
                        {
                          value: 'caution',
                          label: isBn ? 'সতর্ক' : 'Caution',
                          activeCls: 'bg-[#B91C1C] text-white border-[#B91C1C]',
                          idleCls: 'bg-red-50 text-[#B91C1C] border-red-200 hover:bg-red-100',
                        },
                      ] as const
                    ).map((tagOpt) => {
                      const currentTag =
                        identity.primaryAccount?.manualTag ||
                        identity.accountRecords.find((a) => a.manualTag)?.manualTag ||
                        '';
                      const isActive = currentTag === tagOpt.value;
                      return (
                        <button
                          key={tagOpt.value}
                          type="button"
                          onClick={() => {
                            if (!identity.primaryAccount) return;
                            onEditCustomer(identity.primaryAccount.id, {
                              manualTag: isActive ? '' : tagOpt.value,
                            });
                          }}
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                            isActive ? tagOpt.activeCls : tagOpt.idleCls
                          }`}
                        >
                          {tagOpt.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Clean Unique Icon Action Buttons */}
            <div className="flex items-center flex-wrap gap-2 shrink-0">
              {waHref && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="WhatsApp"
                  aria-label="WhatsApp"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                </a>
              )}

              {telHref && (
                <a
                  href={telHref}
                  title={isBn ? 'কল করুন' : 'Call'}
                  aria-label={isBn ? 'কল করুন' : 'Call'}
                  className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-600 hover:text-white hover:border-sky-600 transition-colors"
                >
                  <PhoneCall className="w-4 h-4" />
                </a>
              )}

              <button
                type="button"
                onClick={() => setIsNotesOpen(true)}
                title={isBn ? 'নোটস' : 'Notes'}
                aria-label={isBn ? 'নোটস' : 'Notes'}
                className="relative inline-flex items-center justify-center h-10 px-3 gap-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-500 hover:text-white hover:border-amber-500 transition-colors cursor-pointer"
              >
                <StickyNote className="w-4 h-4" />
                {totalNotesCount > 0 && (
                  <span className="text-xs font-bold tabular-nums">
                    {formatPerfNumber(totalNotesCount, isBn)}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadReport}
                title={isBn ? 'রিপোর্ট ডাউনলোড' : 'Download Report'}
                aria-label={isBn ? 'রিপোর্ট ডাউনলোড' : 'Download Report'}
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600 hover:text-white hover:border-indigo-600 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handlePrintReport}
                title={isBn ? 'প্রিন্ট রিপোর্ট' : 'Print Report'}
                aria-label={isBn ? 'প্রিন্ট রিপোর্ট' : 'Print Report'}
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-[#0F766E] dark:text-teal-300 hover:bg-[#0F766E] hover:text-white hover:border-[#0F766E] transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* SCROLLABLE TAB BAR (Distinct Soft Accents + Unique Icons) */}
        <nav
          aria-label={isBn ? 'গ্রাহক পারফরম্যান্স ট্যাব' : 'Customer performance tabs'}
          className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-none"
        >
          {CUSTOMER_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const badgeCount = tabCountFor(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  isActive
                    ? tab.activeClass
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-[#EAE0C8] dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : tab.iconTint}`} />
                <span>{isBn ? tab.bn : tab.en}</span>
                {badgeCount !== null && badgeCount > 0 && (
                  <span
                    className={`text-[11px] font-bold tabular-nums px-1.5 py-0.2 rounded-md ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {formatPerfNumber(badgeCount, isBn)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* ====================================================================
         * TAB 1: ওভারভিউ (OVERVIEW)
         * ================================================================== */}
        {activeTab === 'overview' && (
          <div className="space-y-5">
            {/* Honest Repeat-Buyer Badge (strictly at 3+ delivered orders) */}
            {perf.isRepeatBuyer && (
              <div className="bg-gradient-to-r from-teal-50 via-[#FFF9EC] to-amber-50 dark:from-teal-950/40 dark:via-slate-900 dark:to-amber-950/30 rounded-2xl border border-teal-200/80 dark:border-teal-800/60 px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                    <Award className="w-4 h-4" />
                  </div>
                  <span className="text-xs sm:text-sm font-bold text-[#0F766E] dark:text-teal-300">
                    {isBn ? 'রিপিট ক্রেতা' : 'Repeat Buyer'}
                  </span>
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                  {formatPerfNumber(perf.deliveredCount, isBn)}{' '}
                  {isBn ? 'টি সফল ডেলিভারি' : 'delivered orders'}
                </span>
              </div>
            )}

            {/* EXACT 11 OVERVIEW STATS */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
              {[
                {
                  label: isBn ? 'মোট অর্ডার' : 'Total Orders',
                  value: formatPerfNumber(perf.totalOrders, isBn),
                  tone: 'bg-white dark:bg-slate-900 border-[#EAE0C8] dark:border-slate-800 text-slate-900 dark:text-white',
                },
                {
                  label: isBn ? 'ডেলিভার্ড' : 'Delivered',
                  value: formatPerfNumber(perf.deliveredCount, isBn),
                  tone: 'bg-teal-50/75 dark:bg-teal-950/30 border-teal-200/80 dark:border-teal-900/60 text-[#0F766E] dark:text-teal-300',
                },
                {
                  label: isBn ? 'অপেক্ষমাণ' : 'Pending',
                  value: formatPerfNumber(perf.pendingCount, isBn),
                  tone: 'bg-amber-50/75 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-900/60 text-amber-800 dark:text-amber-300',
                },
                {
                  label: isBn ? 'কনফার্মড' : 'Confirmed',
                  value: formatPerfNumber(perf.confirmedCount, isBn),
                  tone: 'bg-indigo-50/75 dark:bg-indigo-950/30 border-indigo-200/80 dark:border-indigo-900/60 text-indigo-700 dark:text-indigo-300',
                },
                {
                  label: isBn ? 'বাতিল' : 'Cancelled',
                  value: formatPerfNumber(perf.cancelledCount, isBn),
                  tone: 'bg-rose-50/75 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-900/60 text-rose-700 dark:text-rose-300',
                },
                {
                  label: isBn ? 'রিটার্ন' : 'Returned',
                  value: formatPerfNumber(perf.returnedCount, isBn),
                  tone: 'bg-orange-50/75 dark:bg-orange-950/30 border-orange-200/80 dark:border-orange-900/60 text-orange-700 dark:text-orange-300',
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`rounded-2xl border p-3.5 space-y-1 ${item.tone}`}
                >
                  <div className="text-[11px] font-semibold opacity-80">{item.label}</div>
                  <div className="text-xl font-bold tabular-nums">{item.value}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {[
                {
                  label: isBn ? 'মোট খরচ' : 'Total Spend',
                  value: formatPerfTaka(perf.totalSpend, isBn),
                  accent: 'text-[#0F766E] dark:text-teal-300',
                  bg: 'bg-white dark:bg-slate-900 border-teal-200/70 dark:border-slate-800',
                },
                {
                  label: isBn ? 'গড় অর্ডার মূল্য' : 'Average Order Value',
                  value: formatPerfTaka(perf.averageOrderValue, isBn),
                  accent: 'text-indigo-700 dark:text-indigo-300',
                  bg: 'bg-white dark:bg-slate-900 border-indigo-200/70 dark:border-slate-800',
                },
                {
                  label: isBn ? 'লাইফটাইম ভ্যালু' : 'Lifetime Value',
                  value: formatPerfTaka(perf.lifetimeValue, isBn),
                  accent: 'text-emerald-700 dark:text-emerald-300',
                  bg: 'bg-white dark:bg-slate-900 border-emerald-200/70 dark:border-slate-800',
                },
                {
                  label: isBn ? 'প্রথম ক্রয়' : 'First Purchase',
                  value: formatPerfDate(perf.firstPurchaseDate, isBn),
                  accent: 'text-sky-700 dark:text-sky-300',
                  bg: 'bg-white dark:bg-slate-900 border-sky-200/70 dark:border-slate-800',
                },
                {
                  label: isBn ? 'সর্বশেষ ক্রয়' : 'Last Purchase',
                  value: formatPerfDate(perf.lastPurchaseDate, isBn),
                  accent: 'text-violet-700 dark:text-violet-300',
                  bg: 'bg-white dark:bg-slate-900 border-violet-200/70 dark:border-slate-800',
                },
              ].map((stat) => (
                <div key={stat.label} className={`rounded-2xl border p-4 space-y-1 ${stat.bg}`}>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {stat.label}
                  </div>
                  <div className={`text-lg font-bold tabular-nums ${stat.accent}`}>
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Charts Row: Orders Over Time + Order Status Donut */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isBn ? 'সময় অনুযায়ী অর্ডার' : 'Orders Over Time'}
                </h2>
                <OrdersTrendGraph data={perf.ordersOverTime} isBn={isBn} />
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isBn ? 'অর্ডার অবস্থা অনুপাত' : 'Order Status Share'}
                </h2>
                <SoftDonutChart
                  slices={perf.statusSlices.map((s, idx) => ({
                    id: `status-${idx}-${s.label}`,
                    label: s.label,
                    value: s.value,
                    color: s.color,
                  }))}
                  centerLabel={isBn ? 'অর্ডার' : 'Orders'}
                  valueMode="number"
                  isBn={isBn}
                  emptyText={isBn ? 'এখনও কোনো অর্ডার নেই' : 'No orders yet'}
                />
              </div>
            </div>

            {/* Addresses Used + Recent Orders */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Customer Address & Addresses Used List */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-amber-600" />
                    <span>{isBn ? 'ব্যবহৃত ঠিকানাসমূহ' : 'Addresses Used'}</span>
                  </h2>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">
                    {formatPerfNumber(identity.addressesUsed.length, isBn)}
                  </span>
                </div>

                {identity.addressesUsed.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    {isBn ? 'কোনো ঠিকানা সংরক্ষিত নেই' : 'No addresses recorded'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {identity.addressesUsed.map((addr, idx) => (
                      <div
                        key={addr.key}
                        className="p-3 rounded-xl bg-[#FFF9EC]/65 dark:bg-slate-800/60 border border-[#EAE0C8]/80 dark:border-slate-700/70 space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-relaxed">
                            {addr.fullAddress}
                          </p>
                          {idx === 0 && (
                            <span className="text-[10px] font-bold text-[#0F766E] dark:text-teal-300 shrink-0">
                              {isBn ? 'সর্বশেষ' : 'Latest'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>
                            {[addr.district, addr.division].filter(Boolean).join(' · ') || '—'}
                          </span>
                          <span>
                            {addr.usageCount > 0
                              ? `${formatPerfNumber(addr.usageCount, isBn)} ${isBn ? 'বার' : 'orders'}`
                              : isBn
                              ? 'সেভড'
                              : 'Saved'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent Orders */}
              <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isBn ? 'সাম্প্রতিক অর্ডার' : 'Recent Orders'}
                  </h2>
                  {perf.totalOrders > perf.recentOrders.length && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('orders')}
                      className="text-xs font-semibold text-[#0F766E] dark:text-teal-300 hover:underline cursor-pointer"
                    >
                      {isBn ? 'সব দেখুন' : 'View all'}
                    </button>
                  )}
                </div>

                {perf.recentOrders.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    {isBn ? 'এখনও কোনো অর্ডার নেই' : 'No orders yet'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                          <th className="py-2.5 pr-3">{isBn ? 'অর্ডার' : 'Order'}</th>
                          <th className="py-2.5 px-3">{isBn ? 'তারিখ' : 'Date'}</th>
                          <th className="py-2.5 px-3">{isBn ? 'অর্ডারের নাম' : 'Name'}</th>
                          <th className="py-2.5 px-3">{isBn ? 'অবস্থা' : 'Status'}</th>
                          <th className="py-2.5 pl-3 text-right">{isBn ? 'মোট' : 'Total'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {perf.recentOrders.map((o) => {
                          const st = getStatusLabelAndTone(o.orderStatus, isBn);
                          return (
                            <tr
                              key={o.id}
                              className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="py-2.5 pr-3 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => onNavigateToOrder(o.id)}
                                  className="font-mono font-bold text-[#0F766E] dark:text-teal-300 hover:underline cursor-pointer"
                                >
                                  #{o.id}
                                </button>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                                {formatPerfDate(o.createdAt, isBn)}
                              </td>
                              <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200 max-w-[160px] truncate">
                                {o.customerName || '—'}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className={`font-semibold ${st.text}`}>{st.label}</span>
                              </td>
                              <td className="py-2.5 pl-3 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                                {formatPerfTaka(o.totalAmount || 0, isBn)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
         * TAB 2: খরচ বিশ্লেষণ (SPENDING ANALYTICS)
         * ================================================================== */}
        {activeTab === 'spending' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-indigo-100 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                <h2 className="text-sm font-bold text-indigo-950 dark:text-indigo-200">
                  {isBn ? 'মাসিক খরচ গ্রাফ' : 'Monthly Spend'}
                </h2>
                <MonthlySpendGraph data={perf.monthlySpend} isBn={isBn} />
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-indigo-100 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                <h2 className="text-sm font-bold text-indigo-950 dark:text-indigo-200">
                  {isBn ? 'ক্যাটাগরি অনুযায়ী খরচ' : 'Spend by Category'}
                </h2>
                <SoftDonutChart
                  slices={perf.spendByCategory.map((c, idx) => ({
                    id: `cat-${idx}-${c.category}`,
                    label: c.category,
                    value: c.amount,
                    color: c.color,
                  }))}
                  centerLabel={isBn ? 'মোট' : 'Total'}
                  valueMode="currency"
                  isBn={isBn}
                  emptyText={isBn ? 'কোনো খরচের তথ্য নেই' : 'No spending data yet'}
                />
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-indigo-100 dark:border-slate-800 p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-bold text-indigo-950 dark:text-indigo-200">
                {isBn ? 'ক্যাটাগরি বিভাজন' : 'Category Breakdown'}
              </h2>
              {perf.spendByCategory.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  {isBn ? 'কোনো ক্যাটাগরি খরচের তথ্য নেই' : 'No category spend data'}
                </div>
              ) : (
                <HorizontalMetricBars
                  items={perf.spendByCategory.map((c, idx) => ({
                    id: `catbar-${idx}-${c.category}`,
                    label: c.category,
                    value: c.amount,
                    color: c.color,
                    displayValue: `${formatPerfTaka(c.amount, isBn)} · ${formatPerfNumber(
                      c.units,
                      isBn
                    )} ${isBn ? 'পিস' : 'pcs'}`,
                  }))}
                />
              )}
            </div>
          </div>
        )}

        {/* ====================================================================
         * TAB 3: পেমেন্ট ও ফাইন্যান্স (PAYMENTS & FINANCE)
         * ================================================================== */}
        {activeTab === 'payments' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  label: isBn ? 'পরিশোধিত' : 'Paid',
                  value: formatPerfTaka(perf.totalPaid, isBn),
                  cls: 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300',
                },
                {
                  label: isBn ? 'বকেয়া' : 'Due',
                  value: formatPerfTaka(perf.totalDue, isBn),
                  cls: 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300',
                },
                {
                  label: isBn ? 'অগ্রিম প্রদান' : 'Advance Paid',
                  value: formatPerfTaka(perf.totalAdvance, isBn),
                  cls: 'bg-sky-50/80 dark:bg-sky-950/30 border-sky-200 dark:border-sky-900/60 text-sky-800 dark:text-sky-300',
                },
                {
                  label: isBn ? 'মোট ছাড়' : 'Total Discount Taken',
                  value: formatPerfTaka(perf.totalDiscountTaken, isBn),
                  cls: 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300',
                },
              ].map((card) => (
                <div key={card.label} className={`rounded-2xl border p-4 space-y-1 ${card.cls}`}>
                  <div className="text-[11px] font-semibold opacity-85">{card.label}</div>
                  <div className="text-xl font-bold tabular-nums">{card.value}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Paid vs Due Donut */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-100 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isBn ? 'পরিশোধ বনাম বকেয়া' : 'Paid vs Due'}
                </h2>
                <SoftDonutChart
                  slices={[
                    { id: 'paid', label: isBn ? 'পরিশোধিত' : 'Paid', value: perf.totalPaid, color: '#059669' },
                    { id: 'due', label: isBn ? 'বকেয়া' : 'Due', value: perf.totalDue, color: '#E11D48' },
                  ].filter((s) => s.value > 0)}
                  centerLabel={isBn ? 'মোট বিল' : 'Billed'}
                  valueMode="currency"
                  isBn={isBn}
                  emptyText={isBn ? 'কোনো পেমেন্ট তথ্য নেই' : 'No payment data yet'}
                />
              </div>

              {/* Coupons Used */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-100 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Ticket className="w-4 h-4 text-emerald-600" />
                    <span>{isBn ? 'ব্যবহৃত কুপনসমূহ' : 'Coupons Used'}</span>
                  </h2>
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {formatPerfNumber(perf.couponsUsed.length, isBn)}
                  </span>
                </div>

                {perf.couponsUsed.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    {isBn ? 'এই গ্রাহক কোনো কুপন ব্যবহার করেননি' : 'No coupons used by this customer'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 font-semibold">
                          <th className="py-2 pr-3">{isBn ? 'কুপন কোড' : 'Code'}</th>
                          <th className="py-2 px-3 text-center">{isBn ? 'ব্যবহার' : 'Uses'}</th>
                          <th className="py-2 pl-3 text-right">{isBn ? 'মোট ছাড়' : 'Discount'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {perf.couponsUsed.map((c) => (
                          <tr key={c.code}>
                            <td className="py-2.5 pr-3 font-mono font-bold text-[#0F766E] dark:text-teal-300">
                              {c.code}
                            </td>
                            <td className="py-2.5 px-3 text-center font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                              {formatPerfNumber(c.timesUsed, isBn)}
                            </td>
                            <td className="py-2.5 pl-3 text-right font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                              {formatPerfTaka(c.totalDiscount, isBn)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
         * TAB 4: ল্যান্ডিং পেজ অর্ডার (LANDING PAGE ORDERS)
         * ================================================================== */}
        {activeTab === 'landing-pages' && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-sky-100 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Globe className="w-4 h-4 text-sky-600" />
                <span>{isBn ? 'ল্যান্ডিং পেজ ও ফানেল অর্ডার' : 'Landing Page Orders'}</span>
              </h2>
              <span className="text-xs font-bold text-sky-700 dark:text-sky-300 tabular-nums">
                {formatPerfNumber(perf.landingPageOrdersTotal, isBn)}{' '}
                {isBn ? 'টি অর্ডার' : 'orders'}
              </span>
            </div>

            {perf.landingPages.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Globe className="w-8 h-8 text-sky-300 dark:text-sky-800 mx-auto" />
                <p className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                  {isBn
                    ? 'এই গ্রাহকের কোনো ল্যান্ডিং পেজ অর্ডার নেই'
                    : 'No landing page orders from this customer'}
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <HorizontalMetricBars
                  items={perf.landingPages.map((lp, idx) => ({
                    id: `lp-${idx}-${lp.key}`,
                    label: `${lp.title} (/${lp.slug})`,
                    value: lp.ordersCount,
                    color: ['#0284C7', '#0F766E', '#4F46E5', '#D97706'][idx % 4],
                    displayValue: `${formatPerfNumber(lp.ordersCount, isBn)} ${
                      isBn ? 'অর্ডার' : 'orders'
                    } · ${formatPerfTaka(lp.netSpend, isBn)}`,
                  }))}
                />

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 font-semibold">
                        <th className="py-2.5 pr-3">{isBn ? 'ল্যান্ডিং পেজ' : 'Landing Page'}</th>
                        <th className="py-2.5 px-3">{isBn ? 'স্লাগ' : 'Slug'}</th>
                        <th className="py-2.5 px-3 text-center">{isBn ? 'অর্ডার' : 'Orders'}</th>
                        <th className="py-2.5 px-3 text-right">{isBn ? 'নিট খরচ' : 'Net Spend'}</th>
                        <th className="py-2.5 pl-3">{isBn ? 'অর্ডারসমূহ' : 'Order IDs'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {perf.landingPages.map((lp) => (
                        <tr key={lp.key}>
                          <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                            {lp.title}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-sky-700 dark:text-sky-300">
                            /{lp.slug}
                          </td>
                          <td className="py-2.5 px-3 text-center font-bold tabular-nums">
                            {formatPerfNumber(lp.ordersCount, isBn)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                            {formatPerfTaka(lp.netSpend, isBn)}
                          </td>
                          <td className="py-2.5 pl-3">
                            <div className="flex flex-wrap gap-2">
                              {lp.orders.map((o) => (
                                <button
                                  key={o.id}
                                  type="button"
                                  onClick={() => onNavigateToOrder(o.id)}
                                  className="font-mono font-bold text-[#0F766E] dark:text-teal-300 hover:underline cursor-pointer"
                                >
                                  #{o.id}
                                </button>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
         * TAB 5: অর্ডার ইতিহাস (FULL AGGREGATED ORDER HISTORY)
         * ================================================================== */}
        {activeTab === 'orders' && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-violet-100 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Receipt className="w-4 h-4 text-violet-600" />
                <span>{isBn ? 'সম্পূর্ণ অর্ডার ইতিহাস' : 'Full Order History'}</span>
              </h2>
              <span className="text-xs font-bold text-violet-700 dark:text-violet-300 tabular-nums">
                {formatPerfNumber(identity.orders.length, isBn)} {isBn ? 'টি অর্ডার' : 'orders'}
              </span>
            </div>

            {identity.orders.length === 0 ? (
              <div className="py-12 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isBn ? 'কোনো অর্ডার পাওয়া যায়নি' : 'No orders found'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                      <th className="py-2.5 pr-3">{isBn ? 'অর্ডার আইডি' : 'Order ID'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'তারিখ' : 'Date'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'অর্ডারে ব্যবহৃত নাম' : 'Placed Name'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'অর্ডারে ব্যবহৃত ফোন' : 'Placed Phone'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'অবস্থা' : 'Status'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'পেমেন্ট' : 'Payment'}</th>
                      <th className="py-2.5 pl-3 text-right">{isBn ? 'মোট' : 'Total'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {identity.orders.map((o) => {
                      const st = getStatusLabelAndTone(o.orderStatus, isBn);
                      const placedPhone = getOrderRawPhone(o);
                      return (
                        <tr
                          key={o.id}
                          className="hover:bg-violet-50/35 dark:hover:bg-slate-800/50 transition-colors"
                        >
                          <td className="py-3 pr-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onNavigateToOrder(o.id)}
                              className="inline-flex items-center gap-1 font-mono font-bold text-violet-700 dark:text-violet-300 hover:underline cursor-pointer"
                            >
                              <span>#{o.id}</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                            {formatPerfDateTime(o.createdAt, isBn)}
                          </td>
                          <td className="py-3 px-3 font-medium text-slate-900 dark:text-slate-100">
                            {o.customerName || o.deliveryName || '—'}
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                            {maskPhoneBangla(placedPhone, isBn)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className={`font-semibold ${st.text}`}>{st.label}</span>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {o.paymentStatus || '—'}
                          </td>
                          <td className="py-3 pl-3 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                            {formatPerfTaka(o.totalAmount || 0, isBn)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
         * TAB 6: কেনা পণ্য (PURCHASED PRODUCTS)
         * ================================================================== */}
        {activeTab === 'products' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-100 dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-amber-600" />
                  <span>{isBn ? 'কেনা পণ্যসমূহ' : 'Purchased Products'}</span>
                </h2>
                <span className="text-xs font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                  {formatPerfNumber(perf.purchasedProducts.length, isBn)}{' '}
                  {isBn ? 'টি পণ্য' : 'products'}
                </span>
              </div>

              {perf.purchasedProducts.length === 0 ? (
                <div className="py-12 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {isBn ? 'এখনও কোনো পণ্য কেনা হয়নি' : 'No purchased products yet'}
                </div>
              ) : (
                <>
                  <HorizontalMetricBars
                    items={perf.purchasedProducts.slice(0, 6).map((p, idx) => ({
                      id: `prod-${idx}-${p.key}`,
                      label: p.name,
                      value: p.totalSpent,
                      color: ['#D97706', '#0F766E', '#4F46E5', '#0284C7', '#7C3AED', '#059669'][
                        idx % 6
                      ],
                      displayValue: `${formatPerfTaka(p.totalSpent, isBn)} · ${formatPerfNumber(
                        p.totalUnits,
                        isBn
                      )} ${isBn ? 'পিস' : 'pcs'}`,
                    }))}
                  />

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 font-semibold">
                          <th className="py-2.5 pr-3">{isBn ? 'পণ্য' : 'Product'}</th>
                          <th className="py-2.5 px-3">{isBn ? 'ক্যাটাগরি' : 'Category'}</th>
                          <th className="py-2.5 px-3 text-center">{isBn ? 'কতবার' : 'Times'}</th>
                          <th className="py-2.5 px-3 text-center">{isBn ? 'মোট পিস' : 'Units'}</th>
                          <th className="py-2.5 pl-3 text-right">{isBn ? 'মোট খরচ' : 'Total Spent'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {perf.purchasedProducts.map((p) => {
                          const canOpenProd =
                            Boolean(onNavigateToProduct) &&
                            products.some((prod) => prod.id === p.productId);
                          return (
                            <tr
                              key={p.key}
                              className="hover:bg-amber-50/35 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="py-2.5 pr-3">
                                <div className="flex items-center gap-3 min-w-[200px]">
                                  {p.image ? (
                                    <img
                                      src={getOptimizedImageUrl(p.image, 96)}
                                      alt={p.name}
                                      referrerPolicy="no-referrer"
                                      className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                                    />
                                  ) : (
                                    <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                                      <Package className="w-4 h-4" />
                                    </div>
                                  )}
                                  {canOpenProd ? (
                                    <button
                                      type="button"
                                      onClick={() => onNavigateToProduct?.(p.productId)}
                                      className="font-semibold text-slate-900 dark:text-white hover:text-[#0F766E] dark:hover:text-teal-300 text-left cursor-pointer line-clamp-2"
                                    >
                                      {p.name}
                                    </button>
                                  ) : (
                                    <span className="font-semibold text-slate-900 dark:text-white line-clamp-2">
                                      {p.name}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {p.category}
                              </td>
                              <td className="py-2.5 px-3 text-center font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                                {formatPerfNumber(p.timesBought, isBn)}
                              </td>
                              <td className="py-2.5 px-3 text-center font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                                {formatPerfNumber(p.totalUnits, isBn)}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                                {formatPerfTaka(p.totalSpent, isBn)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* ====================================================================
         * TAB 7: ডেলিভারি ইতিহাস (DELIVERY HISTORY)
         * ================================================================== */}
        {activeTab === 'delivery' && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-cyan-100 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Truck className="w-4 h-4 text-cyan-600" />
                <span>{isBn ? 'ডেলিভারি ইতিহাস' : 'Delivery History'}</span>
              </h2>
              <span className="text-xs font-bold text-cyan-700 dark:text-cyan-300 tabular-nums">
                {formatPerfNumber(perf.deliveries.length, isBn)}{' '}
                {isBn ? 'টি ডেলিভারি' : 'deliveries'}
              </span>
            </div>

            {perf.deliveries.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Truck className="w-8 h-8 text-cyan-300 dark:text-cyan-800 mx-auto" />
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {isBn ? 'এখনও কোনো ডেলিভার্ড অর্ডার নেই' : 'No delivered orders yet'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 font-semibold">
                      <th className="py-2.5 pr-3">{isBn ? 'অর্ডার' : 'Order'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'কুরিয়ার' : 'Courier'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'ট্র্যাকিং' : 'Tracking'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'অর্ডার তারিখ' : 'Order Date'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'ডেলিভারি তারিখ' : 'Delivered Date'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'ঠিকানা' : 'Address'}</th>
                      <th className="py-2.5 pl-3 text-right">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {perf.deliveries.map((d) => (
                      <tr
                        key={d.orderId}
                        className="hover:bg-cyan-50/35 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onNavigateToOrder(d.orderId)}
                            className="font-mono font-bold text-cyan-700 dark:text-cyan-300 hover:underline cursor-pointer"
                          >
                            #{d.orderId}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                          {d.courierName || (isBn ? 'উল্লেখ নেই' : 'Not set')}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {d.trackingNumber || '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                          {formatPerfDate(d.orderDate, isBn)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-semibold text-[#0F766E] dark:text-teal-300 tabular-nums">
                          {formatPerfDate(d.deliveredDate, isBn)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 max-w-[220px] truncate">
                          {d.address || d.district || '—'}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                          {formatPerfTaka(d.totalAmount, isBn)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
         * TAB 8: রিটার্ন ও সমস্যা (MERGED: RETURNS + LOST + DAMAGE)
         * ================================================================== */}
        {activeTab === 'returns-issues' && (
          <div className="space-y-4">
            {/* Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl border border-orange-200/80 dark:border-orange-900/60 bg-orange-50/70 dark:bg-orange-950/25 p-4 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-semibold text-orange-800 dark:text-orange-300">
                    {isBn ? 'রিটার্ন অর্ডার' : 'Returned Orders'}
                  </div>
                  <div className="text-xl font-bold text-orange-900 dark:text-orange-200 tabular-nums">
                    {formatPerfNumber(perf.returnedOrders.length, isBn)}
                  </div>
                </div>
                <RotateCcw className="w-5 h-5 text-orange-600" />
              </div>

              <div className="rounded-2xl border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 p-4 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-semibold text-rose-800 dark:text-rose-300">
                    {isBn ? 'লস্ট পার্সেল / লগ' : 'Lost Orders / Logs'}
                  </div>
                  <div className="text-xl font-bold text-rose-900 dark:text-rose-200 tabular-nums">
                    {formatPerfNumber(
                      perf.lostOrders.length + perf.lostStockLogs.length,
                      isBn
                    )}
                  </div>
                </div>
                <PackageX className="w-5 h-5 text-rose-600" />
              </div>

              <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 p-4 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    {isBn ? 'ড্যামেজ রেকর্ড' : 'Damage Records'}
                  </div>
                  <div className="text-xl font-bold text-amber-900 dark:text-amber-200 tabular-nums">
                    {formatPerfNumber(
                      perf.damagedOrders.length + perf.damageStockLogs.length,
                      isBn
                    )}
                  </div>
                </div>
                <Wrench className="w-5 h-5 text-amber-600" />
              </div>
            </div>

            {perf.totalIssuesCount === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-rose-100 dark:border-slate-800 py-12 px-4 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                  {isBn
                    ? 'এই গ্রাহকের কোনো রিটার্ন, লস্ট বা ড্যামেজ সমস্যা নেই'
                    : 'No returns, lost parcels, or damage issues for this customer'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Breakdown Donut */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-rose-100 dark:border-slate-800 p-4 sm:p-5">
                  <SoftDonutChart
                    slices={[
                      {
                        id: 'returns',
                        label: isBn ? 'রিটার্ন' : 'Returns',
                        value: perf.returnedOrders.length,
                        color: '#EA580C',
                      },
                      {
                        id: 'lost',
                        label: isBn ? 'লস্ট' : 'Lost',
                        value: perf.lostOrders.length + perf.lostStockLogs.length,
                        color: '#E11D48',
                      },
                      {
                        id: 'damage',
                        label: isBn ? 'ড্যামেজ' : 'Damage',
                        value: perf.damagedOrders.length + perf.damageStockLogs.length,
                        color: '#D97706',
                      },
                    ].filter((s) => s.value > 0)}
                    centerLabel={isBn ? 'সমস্যা' : 'Issues'}
                    valueMode="number"
                    isBn={isBn}
                    emptyText={isBn ? 'কোনো সমস্যা নেই' : 'No issues'}
                  />
                </div>

                {/* Section A: Returned Orders */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-orange-100 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                  <h3 className="text-sm font-bold text-orange-800 dark:text-orange-300 flex items-center gap-2">
                    <RotateCcw className="w-4 h-4" />
                    <span>{isBn ? 'রিটার্ন অর্ডার' : 'Returned Orders'}</span>
                  </h3>
                  {perf.returnedOrders.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn ? 'কোনো রিটার্ন অর্ডার নেই' : 'No returned orders'}
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 font-semibold">
                            <th className="py-2 pr-3">{isBn ? 'অর্ডার' : 'Order'}</th>
                            <th className="py-2 px-3">{isBn ? 'তারিখ' : 'Date'}</th>
                            <th className="py-2 px-3">{isBn ? 'কারণ' : 'Reason'}</th>
                            <th className="py-2 px-3">{isBn ? 'স্টক অবস্থা' : 'Disposition'}</th>
                            <th className="py-2 pl-3 text-right">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          {perf.returnedOrders.map((r) => (
                            <tr key={r.orderId}>
                              <td className="py-2.5 pr-3">
                                <button
                                  type="button"
                                  onClick={() => onNavigateToOrder(r.orderId)}
                                  className="font-mono font-bold text-orange-700 dark:text-orange-300 hover:underline cursor-pointer"
                                >
                                  #{r.orderId}
                                </button>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                                {formatPerfDate(r.createdAt, isBn)}
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">
                                {r.reason || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                                {r.disposition || '—'}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-bold tabular-nums">
                                {formatPerfTaka(r.totalAmount, isBn)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Section B: Lost Orders & Logs */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-rose-100 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                  <h3 className="text-sm font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <PackageX className="w-4 h-4" />
                    <span>{isBn ? 'লস্ট পার্সেল ও লগ' : 'Lost Orders & Logs'}</span>
                  </h3>
                  {perf.lostOrders.length === 0 && perf.lostStockLogs.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn ? 'কোনো লস্ট রেকর্ড নেই' : 'No lost records'}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {perf.lostOrders.map((lo) => (
                        <div
                          key={`lost-ord-${lo.orderId}`}
                          className="p-3 rounded-xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/50 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="space-y-0.5">
                            <button
                              type="button"
                              onClick={() => onNavigateToOrder(lo.orderId)}
                              className="font-mono font-bold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
                            >
                              #{lo.orderId}
                            </button>
                            <p className="text-slate-600 dark:text-slate-300">
                              {lo.reason || lo.status}
                            </p>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="font-bold text-slate-900 dark:text-white">
                              {formatPerfTaka(lo.totalAmount, isBn)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatPerfDate(lo.createdAt, isBn)}
                            </div>
                          </div>
                        </div>
                      ))}
                      {perf.lostStockLogs.map((log) => (
                        <div
                          key={`lost-log-${log.id}`}
                          className="p-3 rounded-xl bg-rose-50/35 dark:bg-rose-950/15 border border-rose-100 dark:border-rose-900/40 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="font-semibold text-slate-800 dark:text-slate-100">
                              {log.productName}
                              {log.orderId && (
                                <button
                                  type="button"
                                  onClick={() => onNavigateToOrder(log.orderId!)}
                                  className="ml-2 font-mono text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
                                >
                                  #{log.orderId}
                                </button>
                              )}
                            </div>
                            <p className="text-slate-500 dark:text-slate-400">
                              {log.reason || '—'} · {log.staffName}
                            </p>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="font-bold text-rose-700 dark:text-rose-300">
                              {formatPerfNumber(Math.abs(log.quantityChanged || 0), isBn)}{' '}
                              {isBn ? 'পিস' : 'pcs'}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatPerfDate(log.timestamp, isBn)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Section C: Damage Orders & Logs */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-100 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                  <h3 className="text-sm font-bold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                    <Wrench className="w-4 h-4" />
                    <span>{isBn ? 'ড্যামেজ রেকর্ড' : 'Damage Records'}</span>
                  </h3>
                  {perf.damagedOrders.length === 0 && perf.damageStockLogs.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn ? 'কোনো ড্যামেজ রেকর্ড নেই' : 'No damage records'}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {perf.damagedOrders.map((dm) => (
                        <div
                          key={`dmg-ord-${dm.orderId}`}
                          className="p-3 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/50 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="space-y-0.5">
                            <button
                              type="button"
                              onClick={() => onNavigateToOrder(dm.orderId)}
                              className="font-mono font-bold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
                            >
                              #{dm.orderId}
                            </button>
                            <p className="text-slate-600 dark:text-slate-300">
                              {dm.reason || dm.disposition || dm.status}
                            </p>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="font-bold text-slate-900 dark:text-white">
                              {formatPerfTaka(dm.totalAmount, isBn)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatPerfDate(dm.createdAt, isBn)}
                            </div>
                          </div>
                        </div>
                      ))}
                      {perf.damageStockLogs.map((log) => (
                        <div
                          key={`dmg-log-${log.id}`}
                          className="p-3 rounded-xl bg-amber-50/35 dark:bg-amber-950/15 border border-amber-100 dark:border-amber-900/40 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="font-semibold text-slate-800 dark:text-slate-100">
                              {log.productName}
                              {log.orderId && (
                                <button
                                  type="button"
                                  onClick={() => onNavigateToOrder(log.orderId!)}
                                  className="ml-2 font-mono text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
                                >
                                  #{log.orderId}
                                </button>
                              )}
                            </div>
                            <p className="text-slate-500 dark:text-slate-400">
                              {log.reason || '—'} · {log.staffName}
                            </p>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="font-bold text-amber-800 dark:text-amber-300">
                              {formatPerfNumber(
                                log.damagedQty || Math.abs(log.quantityChanged || 0),
                                isBn
                              )}{' '}
                              {isBn ? 'পিস' : 'pcs'}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatPerfDate(log.timestamp, isBn)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
         * TAB 9: রিভিউ (REVIEWS)
         * ================================================================== */}
        {activeTab === 'reviews' && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-orange-100 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Star className="w-4 h-4 text-orange-500" />
                <span>{isBn ? 'গ্রাহকের রিভিউসমূহ' : 'Customer Reviews'}</span>
              </h2>
              {perf.averageReviewRating !== null && (
                <span className="text-xs font-bold text-orange-700 dark:text-orange-300 tabular-nums">
                  {formatPerfDecimal(perf.averageReviewRating, 1, isBn)} ★ (
                  {formatPerfNumber(perf.reviews.length, isBn)})
                </span>
              )}
            </div>

            {perf.reviews.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Star className="w-8 h-8 text-orange-200 dark:text-orange-900 mx-auto" />
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {isBn ? 'এই গ্রাহক এখনও কোনো রিভিউ দেননি' : 'No reviews submitted by this customer'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {perf.reviews.map((rev) => {
                  const matchedProd = products.find((p) => p.id === rev.productId);
                  return (
                    <div
                      key={rev.id}
                      className="p-4 rounded-2xl bg-orange-50/35 dark:bg-slate-800/60 border border-orange-100 dark:border-slate-700 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-0.5 text-amber-500">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                className={`w-3.5 h-3.5 ${
                                  s <= Math.round(rev.rating || 0)
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-slate-300 dark:text-slate-600'
                                }`}
                              />
                            ))}
                          </div>
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            {matchedProd?.banglaName ||
                              matchedProd?.name ||
                              rev.productName ||
                              rev.productId}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 tabular-nums">
                          {!rev.isAdminAdded && rev.source !== 'admin_manual' && rev.verifiedPurchase && (
                            <span className="font-semibold text-[#0F766E] dark:text-teal-300">
                              {isBn ? 'ভেরিফায়েড' : 'Verified'}
                            </span>
                          )}
                          <span>{formatPerfDate(rev.createdAt, isBn)}</span>
                        </div>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                        {rev.comment}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
         * TAB 10: অ্যাক্টিভিটি টাইমলাইন (ACTIVITY TIMELINE)
         * ================================================================== */}
        {activeTab === 'timeline' && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                <span>{isBn ? 'অ্যাক্টিভিটি টাইমলাইন' : 'Activity Timeline'}</span>
              </h2>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                {formatPerfNumber(perf.timeline.length, isBn)}
              </span>
            </div>

            {perf.timeline.length === 0 ? (
              <div className="py-12 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isBn ? 'কোনো অ্যাক্টিভিটি ইভেন্ট নেই' : 'No recorded activity events'}
              </div>
            ) : (
              <ol className="relative border-l border-slate-200 dark:border-slate-700 ml-3 space-y-4">
                {perf.timeline.map((ev) => {
                  let dotColor = 'bg-slate-400';
                  let IconComp = Clock;
                  if (ev.kind === 'order_delivered') {
                    dotColor = 'bg-[#0F766E]';
                    IconComp = CheckCircle2;
                  } else if (ev.kind === 'order_cancelled') {
                    dotColor = 'bg-rose-600';
                    IconComp = XCircle;
                  } else if (ev.kind === 'order_returned') {
                    dotColor = 'bg-orange-600';
                    IconComp = RotateCcw;
                  } else if (ev.kind === 'order_shipped') {
                    dotColor = 'bg-cyan-600';
                    IconComp = Truck;
                  } else if (ev.kind === 'order_confirmed') {
                    dotColor = 'bg-indigo-600';
                    IconComp = Send;
                  } else if (ev.kind === 'order_placed') {
                    dotColor = 'bg-violet-600';
                    IconComp = Receipt;
                  } else if (ev.kind === 'staff_note') {
                    dotColor = 'bg-amber-600';
                    IconComp = StickyNote;
                  } else if (ev.kind === 'account_created') {
                    dotColor = 'bg-emerald-600';
                    IconComp = UserCheck;
                  } else if (ev.kind === 'review') {
                    dotColor = 'bg-orange-500';
                    IconComp = Star;
                  }

                  return (
                    <li key={ev.id} className="pl-6 relative">
                      <span
                        className={`absolute -left-[11px] top-0.5 w-5 h-5 rounded-full ${dotColor} text-white flex items-center justify-center ring-4 ring-white dark:ring-slate-900`}
                      >
                        <IconComp className="w-3 h-3" />
                      </span>
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                            {ev.title}
                          </span>
                          {ev.orderId && (
                            <button
                              type="button"
                              onClick={() => onNavigateToOrder(ev.orderId!)}
                              className="text-[11px] font-mono font-bold text-[#0F766E] dark:text-teal-300 hover:underline cursor-pointer"
                            >
                              #{ev.orderId}
                            </button>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                          {formatPerfDateTime(ev.timestamp, isBn)}
                        </span>
                      </div>
                      {(ev.detail || ev.actor) && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 whitespace-pre-wrap">
                          {ev.actor ? `${ev.actor}: ` : ''}
                          {ev.detail}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </div>

      {/* ====================================================================
       * NOTES SLIDE-OVER DRAWER (Icon-opened side view, NOT a tab)
       * ================================================================== */}
      <CustomerNotesDrawer
        isOpen={isNotesOpen}
        onClose={() => setIsNotesOpen(false)}
        identity={identity}
        staffNotes={perf.staffNotes}
        customerOwnNotes={perf.customerOwnNotes}
        currentRole={currentRole}
        currentStaff={currentStaff}
        currentAuthUid={currentAuthUid}
        isBn={isBn}
        onAddStaffNote={(text) =>
          onAddStaffNote({
            identityKey: identity.identityKey,
            normalizedPhone: identity.primaryPhone || undefined,
            customerEmail: identity.email || undefined,
            text,
          })
        }
        onUpdateStaffNote={onUpdateStaffNote}
        onDeleteStaffNote={onDeleteStaffNote}
        onNavigateToOrder={onNavigateToOrder}
      />

      {/* ====================================================================
       * CLEAN PRINTABLE CUSTOMER REPORT (Zero Admin Chrome)
       * ================================================================== */}
      <div className="hidden print:block print-area bg-white text-slate-900 p-4 space-y-5">
        <div className="border-b-2 border-[#0F766E] pb-3 flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-bold text-[#0F766E]">
              KenaX BD — {isBn ? 'গ্রাহক পারফরম্যান্স রিপোর্ট' : 'Customer Performance Report'}
            </div>
            <h1 className="text-xl font-bold mt-1">{identity.displayName}</h1>
            <div className="text-xs text-slate-600 mt-1 space-y-0.5">
              <div>
                {maskPhoneBangla(identity.primaryPhone, isBn)}
                {identity.email ? ` · ${identity.email}` : ''} ·{' '}
                {identity.isAccount
                  ? isBn
                    ? 'অ্যাকাউন্ট'
                    : 'Account'
                  : isBn
                  ? 'গেস্ট'
                  : 'Guest'}
              </div>
              {identity.namesUsed.length > 1 && (
                <div>
                  {isBn ? 'ব্যবহৃত নাম:' : 'Names used:'} {identity.namesUsed.join(', ')}
                </div>
              )}
              {identity.primaryAddress && <div>{identity.primaryAddress}</div>}
            </div>
          </div>
          <div className="text-xs text-slate-500 text-right tabular-nums">
            {formatPerfDateTime(new Date().toISOString(), isBn)}
          </div>
        </div>

        {/* Overview KPIs on paper */}
        <div className="grid grid-cols-4 gap-2.5 text-xs">
          {[
            [isBn ? 'মোট অর্ডার' : 'Total Orders', formatPerfNumber(perf.totalOrders, isBn)],
            [isBn ? 'ডেলিভার্ড' : 'Delivered', formatPerfNumber(perf.deliveredCount, isBn)],
            [isBn ? 'কনফার্মড' : 'Confirmed', formatPerfNumber(perf.confirmedCount, isBn)],
            [isBn ? 'অপেক্ষমাণ' : 'Pending', formatPerfNumber(perf.pendingCount, isBn)],
            [isBn ? 'বাতিল' : 'Cancelled', formatPerfNumber(perf.cancelledCount, isBn)],
            [isBn ? 'রিটার্ন' : 'Returned', formatPerfNumber(perf.returnedCount, isBn)],
            [isBn ? 'মোট খরচ' : 'Total Spend', formatPerfTaka(perf.totalSpend, isBn)],
            [isBn ? 'গড় অর্ডার' : 'Avg. Order', formatPerfTaka(perf.averageOrderValue, isBn)],
            [isBn ? 'লাইফটাইম ভ্যালু' : 'Lifetime Value', formatPerfTaka(perf.lifetimeValue, isBn)],
            [isBn ? 'প্রথম ক্রয়' : 'First Purchase', formatPerfDate(perf.firstPurchaseDate, isBn)],
            [isBn ? 'সর্বশেষ ক্রয়' : 'Last Purchase', formatPerfDate(perf.lastPurchaseDate, isBn)],
            [
              isBn ? 'পরিশোধ / বকেয়া' : 'Paid / Due',
              `${formatPerfTaka(perf.totalPaid, isBn)} / ${formatPerfTaka(perf.totalDue, isBn)}`,
            ],
          ].map(([lbl, val]) => (
            <div key={lbl} className="border border-slate-300 rounded-lg p-2">
              <div className="text-[10px] text-slate-500">{lbl}</div>
              <div className="font-bold text-sm mt-0.5 tabular-nums">{val}</div>
            </div>
          ))}
        </div>

        {/* Full Order History Table on paper */}
        <div className="space-y-2">
          <h2 className="text-sm font-bold">
            {isBn ? 'অর্ডার ইতিহাস' : 'Order History'} ({formatPerfNumber(identity.orders.length, isBn)})
          </h2>
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-400 bg-slate-50">
                <th className="py-2 px-2">{isBn ? 'অর্ডার' : 'Order'}</th>
                <th className="py-2 px-2">{isBn ? 'তারিখ' : 'Date'}</th>
                <th className="py-2 px-2">{isBn ? 'অর্ডারের নাম' : 'Placed Name'}</th>
                <th className="py-2 px-2">{isBn ? 'ফোন' : 'Phone'}</th>
                <th className="py-2 px-2">{isBn ? 'অবস্থা' : 'Status'}</th>
                <th className="py-2 px-2 text-right">{isBn ? 'মোট' : 'Total'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {identity.orders.map((o) => (
                <tr key={o.id}>
                  <td className="py-1.5 px-2 font-mono font-bold">#{o.id}</td>
                  <td className="py-1.5 px-2 tabular-nums">{formatPerfDate(o.createdAt, isBn)}</td>
                  <td className="py-1.5 px-2">{o.customerName || '—'}</td>
                  <td className="py-1.5 px-2 font-mono tabular-nums">
                    {maskPhoneBangla(getOrderRawPhone(o), isBn)}
                  </td>
                  <td className="py-1.5 px-2">{getStatusLabelAndTone(o.orderStatus, isBn).label}</td>
                  <td className="py-1.5 px-2 text-right font-bold tabular-nums">
                    {formatPerfTaka(o.totalAmount || 0, isBn)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
