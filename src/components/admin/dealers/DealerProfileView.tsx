import React, { useState, useMemo } from 'react';
import {
  ArrowLeft,
  Phone,
  MessageCircle,
  Edit3,
  Printer,
  Download,
  Plus,
  Wallet,
  FileText,
  BookOpen,
  Building2,
  MapPin,
  Mail,
  User,
  Crown,
  Moon,
  CheckCircle2,
  AlertCircle,
  Copy,
  Trash2,
  Eye,
  Save,
  Lock,
  Calendar,
  CreditCard,
} from 'lucide-react';
import {
  Dealer,
  DealerDocument,
  DealerPayment,
  DealerTransaction,
} from '../../../types/dealer';
import {
  StatementPeriod,
  filterRecordsByPeriod,
} from '../../../lib/dealerStorage';
import {
  UnifiedDealersComputation,
  UnifiedLedgerEntry,
  formatBanglaCount,
  formatBanglaCurrency,
  formatBanglaDate,
  toBanglaDigits,
  formatCreditTermsBangla,
  formatBusinessTypeBangla,
  formatCategoryBangla,
  getDealerAvatarTone,
  getDealerInitials,
} from './dealerAnalyticsEngine';
import { getLedgerTypeChipStyle } from './DealerDashboardView';
import { DealerIconActionButton, CartPlusIcon } from './DealerIconActionButton';

interface DealerProfileViewProps {
  dealer: Dealer;
  computation: UnifiedDealersComputation;
  transactions: DealerTransaction[];
  payments: DealerPayment[];
  documents: DealerDocument[];
  onBack: () => void;
  onEditDealer: (dealer: Dealer) => void;
  onAddTransaction: (dealerId: string) => void;
  onEditTransaction: (tx: DealerTransaction) => void;
  onCopyTransaction: (tx: DealerTransaction) => void;
  onDeleteTransaction: (txId: string) => void;
  onAddPayment: (dealerId: string) => void;
  onEditPayment: (pay: DealerPayment) => void;
  onCopyPayment: (pay: DealerPayment) => void;
  onDeletePayment: (payId: string) => void;
  onAddDocument: (dealerId: string) => void;
  onPreviewDocument: (doc: DealerDocument) => void;
  onPrintStatement: (dealer: Dealer, period: StatementPeriod) => void;
  onExportCsv: (dealerId: string, period: StatementPeriod) => void;
  onSavePrivateNote: (dealerId: string, privateNote: string) => void;
}

function buildDueWhatsAppDraftUrl(
  dealer: Dealer,
  netDue: number,
  lastActivityDate: string | null
): string {
  const digits = (dealer.primaryPhone || '').replace(/\D/g, '');
  const intlPhone = digits.startsWith('880')
    ? digits
    : digits.startsWith('01')
    ? `88${digits}`
    : digits;

  const lastDateLabel = lastActivityDate
    ? formatBanglaDate(lastActivityDate)
    : 'কোনো পূর্ববর্তী তারিখ নেই';

  const message =
    netDue > 0
      ? `আসসালামু আলাইকুম ${dealer.shopName || dealer.name}, KenaX BD থেকে ডিলার হিসাবের বার্তা। আপনার বর্তমান বকেয়া ${formatBanglaCurrency(netDue)} (সর্বশেষ লেনদেনের তারিখ: ${lastDateLabel})। ধন্যবাদ।`
      : `আসসালামু আলাইকুম ${dealer.shopName || dealer.name}, KenaX BD থেকে ডিলার হিসাবের বার্তা। আপনার বর্তমান বকেয়া ৳০ (পরিশোধিত, সর্বশেষ লেনদেন: ${lastDateLabel})। ধন্যবাদ।`;

  return `https://wa.me/${intlPhone}?text=${encodeURIComponent(message)}`;
}

export const DealerProfileView: React.FC<DealerProfileViewProps> = ({
  dealer,
  computation,
  transactions,
  payments,
  documents,
  onBack,
  onEditDealer,
  onAddTransaction,
  onEditTransaction,
  onCopyTransaction,
  onDeleteTransaction,
  onAddPayment,
  onEditPayment,
  onCopyPayment,
  onDeletePayment,
  onAddDocument,
  onPreviewDocument,
  onPrintStatement,
  onExportCsv,
  onSavePrivateNote,
}) => {
  const [selectedPeriod, setSelectedPeriod] = useState<StatementPeriod>('all');
  const [privateNoteDraft, setPrivateNoteDraft] = useState<string>(dealer.privateNote || '');
  const [noteSavedToast, setNoteSavedToast] = useState(false);
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<'all' | 'ক্রয়' | 'বিক্রি' | 'পেমেন্ট' | 'ফেরত' | 'সমন্বয়'>('all');

  const rowSummary = useMemo(() => {
    return (
      computation.allDealerRows.find((r) => r.dealer.id === dealer.id) || null
    );
  }, [computation.allDealerRows, dealer]);

  const totalPurchases = rowSummary?.totalPurchases ?? 0;
  const totalPaid = rowSummary?.totalPaid ?? 0;
  const netDue = rowSummary?.netDue ?? (dealer.openingBalance || 0);
  const dueAgeDays = rowSummary?.dueAgeDays ?? null;
  const lastActivityDate = rowSummary?.lastActivityDate ?? null;
  const isDormant = rowSummary?.isDormant ?? false;
  const creditUtilizationPercent = rowSummary?.balance.creditUtilizationPercent ?? 0;
  const hasCreditLimit = Boolean(dealer.creditLimit && dealer.creditLimit > 0);

  const dealerLedgerEntries: UnifiedLedgerEntry[] = useMemo(() => {
    const entries = computation.ledgerByDealerId[dealer.id] || [];
    if (ledgerTypeFilter === 'all') return entries;
    return entries.filter((e) => e.ledgerType === ledgerTypeFilter);
  }, [computation.ledgerByDealerId, dealer.id, ledgerTypeFilter]);

  const dealerDocuments = useMemo(() => {
    return documents.filter((doc) => doc.dealerId === dealer.id);
  }, [documents, dealer.id]);

  // Period check for Statement & CSV Export — Section 7
  const periodEntryCount = useMemo(() => {
    const dealerTxs = filterRecordsByPeriod(
      transactions.filter((t) => t.dealerId === dealer.id),
      (t) => t.transactionDate,
      selectedPeriod
    );
    const dealerPays = filterRecordsByPeriod(
      payments.filter((p) => p.dealerId === dealer.id),
      (p) => p.paymentDate,
      selectedPeriod
    );
    return dealerTxs.length + dealerPays.length;
  }, [transactions, payments, dealer.id, selectedPeriod]);

  const whatsAppDueUrl = useMemo(() => {
    return buildDueWhatsAppDraftUrl(
      dealer,
      netDue,
      lastActivityDate
    );
  }, [dealer, netDue, lastActivityDate]);

  const avatarTheme = getDealerAvatarTone(dealer.id);
  const initials = getDealerInitials(dealer.shopName || dealer.name);
  const areaDisplay = [dealer.area, dealer.district].filter(Boolean).join(', ');

  const handleSavePrivateNote = () => {
    onSavePrivateNote(dealer.id, privateNoteDraft.trim());
    setNoteSavedToast(true);
    setTimeout(() => setNoteSavedToast(false), 2500);
  };

  const handleEntryEdit = (entry: UnifiedLedgerEntry) => {
    if (entry.sourceKind === 'transaction' && entry.rawTransaction) {
      onEditTransaction(entry.rawTransaction);
    } else if (entry.sourceKind === 'payment' && entry.rawPayment) {
      onEditPayment(entry.rawPayment);
    }
  };

  const handleEntryCopy = (entry: UnifiedLedgerEntry) => {
    if (entry.sourceKind === 'transaction' && entry.rawTransaction) {
      onCopyTransaction(entry.rawTransaction);
    } else if (entry.sourceKind === 'payment' && entry.rawPayment) {
      onCopyPayment(entry.rawPayment);
    }
  };

  const handleEntryDelete = (entry: UnifiedLedgerEntry) => {
    if (entry.sourceKind === 'transaction') {
      onDeleteTransaction(entry.id);
    } else if (entry.sourceKind === 'payment') {
      onDeletePayment(entry.id);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Profile Identity Card — Every Fact Once, Uniform Chips & Icon Actions */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <DealerIconActionButton
              size="sm"
              variant="subtle"
              label="তালিকায় ফিরে যান"
              tooltipAlign="left"
              icon={<ArrowLeft className="w-4 h-4" />}
              onClick={onBack}
            />

            <div
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl ${avatarTheme.bg} ${avatarTheme.text} border ${avatarTheme.border} flex items-center justify-center font-bold text-base shrink-0`}
            >
              {initials}
            </div>

            <div className="min-w-0 space-y-1.5">
              {/* Row 1: Name + ONE uniform chip row */}
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 mr-1">
                  {dealer.shopName}
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200/80 text-[11px] font-mono font-semibold">
                  {dealer.id}
                </span>
                {dealer.category === 'VIP' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200/80 text-[11px] font-semibold">
                    <Crown className="w-3 h-3" />
                    VIP
                  </span>
                )}
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                    dealer.status === 'active'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {dealer.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                </span>
                {netDue > 0 ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                    <AlertCircle className="w-3 h-3" />
                    বকেয়া আছে
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <CheckCircle2 className="w-3 h-3" />
                    পরিশোধিত
                  </span>
                )}
                {isDormant && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                    <Moon className="w-3 h-3" />
                    ঘুমন্ত
                  </span>
                )}
              </div>

              {/* Row 2: Separate icon + text contact items */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{dealer.name}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono font-medium text-slate-700">
                  <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{dealer.primaryPhone}</span>
                </span>
                {areaDisplay && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>{areaDisplay}</span>
                  </span>
                )}
                {dealer.email && (
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>{dealer.email}</span>
                  </span>
                )}
              </div>

              {/* Row 3: Terms in one small grey line */}
              <div className="text-xs text-slate-500">
                {formatBusinessTypeBangla(dealer.businessType)} · {formatCreditTermsBangla(dealer.paymentTerms)}
              </div>
            </div>
          </div>

          {/* Right: ONE Tidy Group of 5 Uniform Soft-Square Icon-Only Actions */}
          <div className="flex items-center gap-1.5 shrink-0 pl-12 lg:pl-0">
            <DealerIconActionButton
              variant="default"
              label="কল করুন"
              href={`tel:${dealer.primaryPhone}`}
              icon={<Phone className="w-4 h-4" />}
            />

            <DealerIconActionButton
              variant="default"
              label="বকেয়া হোয়াটসঅ্যাপ মেসেজ"
              href={whatsAppDueUrl}
              target="_blank"
              rel="noopener noreferrer"
              icon={<MessageCircle className="w-4 h-4" />}
            />

            <DealerIconActionButton
              variant="default"
              label="পেমেন্ট দিন"
              onClick={() => onAddPayment(dealer.id)}
              icon={<Wallet className="w-4 h-4" />}
            />

            <DealerIconActionButton
              variant="default"
              label="নতুন ক্রয় যোগ করুন"
              onClick={() => onAddTransaction(dealer.id)}
              icon={<CartPlusIcon className="w-4 h-4" />}
            />

            <DealerIconActionButton
              variant="default"
              label="এডিট"
              tooltipAlign="right"
              onClick={() => onEditDealer(dealer)}
              icon={<Edit3 className="w-4 h-4" />}
            />
          </div>
        </div>

        {/* Profile Financial Strip — 4 Uniform White Stat Boxes (No Pastel Tints, No Duplicate Joined Date) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-4 pt-4 border-t border-slate-100">
          <div className="p-3.5 rounded-xl bg-white border border-slate-200/90">
            <span className="text-xs font-medium text-slate-500 block">মোট ক্রয়</span>
            <span className="text-base sm:text-lg font-bold font-mono text-slate-900 tabular-nums mt-1 block">
              {formatBanglaCurrency(totalPurchases)}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-white border border-slate-200/90">
            <span className="text-xs font-medium text-slate-500 block">মোট পরিশোধিত</span>
            <span className="text-base sm:text-lg font-bold font-mono text-[#0F766E] tabular-nums mt-1 block">
              {formatBanglaCurrency(totalPaid)}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-white border border-slate-200/90">
            <span className="text-xs font-medium text-slate-500 block">বর্তমান বকেয়া</span>
            <span
              className={`text-base sm:text-lg font-bold font-mono tabular-nums mt-1 block ${
                netDue > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {formatBanglaCurrency(netDue)}
            </span>
            {netDue > 0 && dueAgeDays !== null && (
              <span className="block text-[11px] font-medium text-amber-700 mt-0.5">
                {toBanglaDigits(dueAgeDays)} দিন ধরে বকেয়া
              </span>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-white border border-slate-200/90">
            <span className="text-xs font-medium text-slate-500 block">শেষ লেনদেন</span>
            <span className="text-sm sm:text-base font-bold text-slate-900 mt-1 block">
              {formatBanglaDate(lastActivityDate)}
            </span>
          </div>
        </div>

        {/* Credit Limit slim row when creditLimit > 0 */}
        {hasCreditLimit && dealer.creditLimit && dealer.creditLimit > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
            <div className="flex items-center justify-between sm:justify-start gap-2 text-xs shrink-0">
              <span className="font-medium text-slate-500">ক্রেডিট সীমা:</span>
              <span className="font-mono font-bold text-slate-800 tabular-nums">
                {formatBanglaCurrency(dealer.creditLimit)}
              </span>
            </div>
            <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  creditUtilizationPercent >= 80
                    ? 'bg-[#F2A007]'
                    : 'bg-[#0F766E]'
                }`}
                style={{
                  width: `${Math.min(100, creditUtilizationPercent)}%`,
                }}
              />
            </div>
            <span
              className={`text-xs font-semibold tabular-nums shrink-0 ${
                creditUtilizationPercent >= 80
                  ? 'text-amber-700'
                  : 'text-[#0F766E]'
              }`}
            >
              {toBanglaDigits(creditUtilizationPercent)}% ব্যবহৃত
            </span>
          </div>
        )}
      </div>

      {/* Main Two-Column Content: Left (খাতা + Statement/Export) | Right (Private Note, Invoices, Details) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left 2 Columns: Full খাতা (Ledger) + Statement & CSV Export */}
        <div className="lg:col-span-2 space-y-5">
          {/* Full খাতা (Merged Ledger for this dealer with running বকেয়া) */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center">
                  <BookOpen className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-[15px] font-bold text-slate-900">
                  ডিলার খাতা ({formatBanglaCount(dealerLedgerEntries.length)})
                </h3>
              </div>

              {/* Filter by Entry Type */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'ক্রয়', 'পেমেন্ট', 'ফেরত', 'সমন্বয়'] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setLedgerTypeFilter(type)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                      ledgerTypeFilter === type
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    {type === 'all' ? 'সব এন্ট্রি' : type}
                  </button>
                ))}
              </div>
            </div>

            {dealerLedgerEntries.length === 0 ? (
              <div className="py-10 text-center">
                <div className="w-11 h-11 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center mx-auto mb-3">
                  <BookOpen className="w-5 h-5" />
                </div>
                <p className="text-xs sm:text-sm font-semibold text-slate-600 mb-3">
                  এই ডিলারের খাতায় এখনো কোনো লেনদেন যোগ করা হয়নি
                </p>
                <button
                  type="button"
                  onClick={() => onAddTransaction(dealer.id)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-dashed border-[#0F766E]/45 bg-[#0F766E]/5 text-[#0F766E] text-xs font-semibold hover:bg-[#0F766E]/10 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                  <span>প্রথম লেনদেন যোগ করুন</span>
                </button>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                {dealerLedgerEntries.map((entry) => {
                  const chipStyle = getLedgerTypeChipStyle(entry.ledgerType);
                  const canModify =
                    entry.sourceKind === 'transaction' || entry.sourceKind === 'payment';

                  return (
                    <div
                      key={entry.entryKey}
                      className="p-3.5 rounded-xl border border-slate-200/80 hover:border-[#0F766E]/30 bg-slate-50/50 transition-all space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${chipStyle}`}
                          >
                            {entry.ledgerType}
                          </span>
                          <span className="text-xs font-mono font-bold text-slate-700">
                            {entry.id}
                          </span>
                          {entry.referenceNumber && (
                            <span className="text-xs font-mono text-slate-500">
                              (বিল: {entry.referenceNumber})
                            </span>
                          )}
                          <span className="text-xs font-semibold text-slate-500">
                            {formatBanglaDate(entry.date)}
                          </span>
                          {entry.isEdited && (
                            <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                              সংশোধিত
                            </span>
                          )}
                        </div>

                        <div className="text-right">
                          <div className="flex flex-wrap items-center justify-end gap-3">
                            <span className="text-xs font-bold text-slate-800">
                              পরিমাণ: {formatBanglaCurrency(entry.amount)}
                            </span>
                            {entry.paidOnEntry > 0 && entry.sourceKind === 'transaction' && (
                              <span className="text-xs font-bold text-emerald-700">
                                তাৎক্ষণিক জমা: {formatBanglaCurrency(entry.paidOnEntry)}
                              </span>
                            )}
                            <span className="px-2.5 py-0.5 rounded-lg bg-[#FFF9EC] border border-[#0F766E]/20 text-xs font-black text-slate-900">
                              চলমান বকেয়া: {formatBanglaCurrency(entry.runningDueAfterEntry)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
                        <div className="space-y-0.5">
                          {entry.productSummary && (
                            <p className="font-semibold text-slate-700">
                              {entry.productSummary}
                            </p>
                          )}
                          {entry.notes && (
                            <p className="text-[11px] text-slate-500">{entry.notes}</p>
                          )}
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                            {entry.paymentMethod && (
                              <span>মাধ্যম: {entry.paymentMethod}</span>
                            )}
                            {entry.discountAmount > 0 && (
                              <span className="text-emerald-700 font-bold">
                                ডিসকাউন্ট: {formatBanglaCurrency(entry.discountAmount)}
                              </span>
                            )}
                            {entry.paymentDueDate && (
                              <span>
                                পরিশোধের শেষ তারিখ: {formatBanglaDate(entry.paymentDueDate)}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Entry actions: আগের মতো আরেকটা (copy), এডিট, মুছুন */}
                        {canModify && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleEntryCopy(entry)}
                              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E]/10 text-[#0F766E] hover:bg-[#0F766E]/20 text-xs font-bold transition-colors"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>আগের মতো আরেকটা</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEntryEdit(entry)}
                              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 text-xs font-bold transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>এডিট</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEntryDelete(entry)}
                              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 text-xs font-bold transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>মুছুন</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Statement & CSV Export Card — Section 7 */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center">
                <Printer className="w-4 h-4" />
              </div>
              <h3 className="text-sm sm:text-[15px] font-bold text-slate-900">
                স্টেটমেন্ট প্রিন্ট ও সিএসভি (CSV) এক্সপোর্ট
              </h3>
            </div>

            {/* Period Choice: এই মাস / গত মাস / সর্বমোট */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                সময়কাল নির্বাচন করুন
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'this_month', label: 'এই মাস' },
                    { id: 'last_month', label: 'গত মাস' },
                    { id: 'all', label: 'সর্বমোট' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPeriod(p.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                      selectedPeriod === p.id
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-[#FFF9EC] text-slate-800 border-slate-200 hover:border-[#0F766E]/40'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Notice BEFORE action when chosen period has 0 entries — Section 7 */}
            {periodEntryCount === 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  নির্বাচিত সময়ে কোনো লেনদেন নেই ({formatBanglaCount(0)}) — স্টেটমেন্ট বা সিএসভি ফাইলটিতে কোনো এন্ট্রি থাকবে না।
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onPrintStatement(dealer, selectedPeriod)}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0D655E] transition-colors shadow-sm"
              >
                <Printer className="w-4 h-4" />
                <span>স্টেটমেন্ট প্রিন্ট করুন ({formatBanglaCount(periodEntryCount)})</span>
              </button>

              <button
                type="button"
                onClick={() => onExportCsv(dealer.id, selectedPeriod)}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#FFF9EC] text-[#0F766E] border border-[#0F766E]/30 hover:bg-[#0F766E]/10 text-xs font-bold transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>সিএসভি (CSV) ডাউনলোড করুন</span>
              </button>
            </div>

            {/* Export field helper listing exact CSV columns — Section 7 */}
            <p className="text-[11px] font-medium text-slate-500">
              সিএসভি (CSV) ফাইলে অন্তর্ভুক্ত কলামসমূহ: লেনদেন আইডি (Transaction ID), ডিলার আইডি (Dealer ID), ডিলারের নাম (Dealer Name), তারিখ (Date), ধরন (Type), বিল রেফারেন্স (Bill Ref), মোট পণ্যমূল্য (Subtotal), ডিসকাউন্ট (Discount), পরিবহন খরচ (Transport), মোট বিল (Total), পরিশোধিত (Paid), বকেয়া (Due), স্ট্যাটাস (Status) এবং পণ্যের বিবরণ (Items Summary)।
            </p>
          </div>
        </div>

        {/* Right Column: Owner's Private Note + Invoice Files + Commercial Details */}
        <div className="space-y-5">
          {/* Owner's Private Note — Section 7 */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center">
                  <Lock className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">
                  মালিকের ব্যক্তিগত নোট
                </h3>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                অভ্যন্তরীণ
              </span>
            </div>

            <textarea
              rows={3}
              value={privateNoteDraft}
              onChange={(e) => setPrivateNoteDraft(e.target.value)}
              placeholder="ডিলারের আচরণ, বিশেষ ছাড় বা অভ্যন্তরীণ নোট লিখুন (স্টেটমেন্ট বা প্রিন্টে যাবে না)..."
              className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 focus:border-[#0F766E]"
            />

            <div className="flex items-center justify-between">
              {noteSavedToast ? (
                <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  নোট সংরক্ষিত হয়েছে
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">শুধুমাত্র অ্যাডমিনের জন্য</span>
              )}

              <button
                type="button"
                onClick={handleSavePrivateNote}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D655E] transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>নোট সেভ করুন</span>
              </button>
            </div>
          </div>

          {/* Invoice & Files Section */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center">
                  <FileText className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">
                  ইনভয়েস ও ফাইল ({formatBanglaCount(dealerDocuments.length)})
                </h3>
              </div>

              <button
                type="button"
                onClick={() => onAddDocument(dealer.id)}
                className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-white text-[#0F766E] border border-slate-200 hover:border-[#0F766E]/35 hover:bg-slate-50 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>ফাইল যোগ</span>
              </button>
            </div>

            {dealerDocuments.length === 0 ? (
              <div className="py-6 text-center">
                <p className="text-xs font-medium text-slate-500 mb-2.5">
                  কোনো ইনভয়েস বা ভাউচার ফাইল যুক্ত করা হয়নি
                </p>
                <button
                  type="button"
                  onClick={() => onAddDocument(dealer.id)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-dashed border-[#0F766E]/45 bg-[#0F766E]/5 text-[#0F766E] text-xs font-semibold hover:bg-[#0F766E]/10 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>প্রথম ইনভয়েস আপলোড করুন</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {dealerDocuments.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-800 truncate">
                        {doc.title}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {doc.invoiceNumber || doc.id} · {formatBanglaDate(doc.invoiceDate)} ·{' '}
                        {formatBanglaCurrency(doc.invoiceTotal || 0)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPreviewDocument(doc)}
                      className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E]/10 text-[#0F766E] hover:bg-[#0F766E]/20 text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>দেখুন</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Complete Dealer Details Card */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
              <div className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center">
                <Building2 className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                ডিলারের বিস্তারিত তথ্য
              </h3>
            </div>

            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                <dt className="font-semibold text-slate-500">ডিলার আইডি</dt>
                <dd className="font-mono font-bold text-slate-900">{dealer.id}</dd>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                <dt className="font-semibold text-slate-500">ক্যাটাগরি</dt>
                <dd className="font-bold text-slate-800">
                  {formatCategoryBangla(dealer.category)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                <dt className="font-semibold text-slate-500">ব্যবসার ধরন</dt>
                <dd className="font-bold text-slate-800">
                  {formatBusinessTypeBangla(dealer.businessType)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                <dt className="font-semibold text-slate-500">পেমেন্ট শর্ত</dt>
                <dd className="font-bold text-[#0F766E]">
                  {formatCreditTermsBangla(dealer.paymentTerms)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                <dt className="font-semibold text-slate-500">প্রারম্ভিক ব্যালেন্স</dt>
                <dd className="font-bold text-slate-800">
                  {formatBanglaCurrency(dealer.openingBalance || 0)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                <dt className="font-semibold text-slate-500">ক্রেডিট সীমা</dt>
                <dd className="font-bold text-slate-800">
                  {dealer.creditLimit && dealer.creditLimit > 0
                    ? formatBanglaCurrency(dealer.creditLimit)
                    : 'নির্ধারিত নেই'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                <dt className="font-semibold text-slate-500">ইমেইল</dt>
                <dd className="font-bold text-slate-800">{dealer.email || '—'}</dd>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                <dt className="font-semibold text-slate-500">বিকল্প ফোন</dt>
                <dd className="font-bold text-slate-800">{dealer.alternativePhone || '—'}</dd>
              </div>
              <div className="flex justify-between gap-2 py-1 border-b border-slate-100">
                <dt className="font-semibold text-slate-500">ঠিকানা</dt>
                <dd className="font-bold text-slate-800 text-right">
                  {dealer.businessAddress || '—'}
                </dd>
              </div>
              {(dealer.bankAccountDetails?.bankName ||
                dealer.mfsDetails?.bkash ||
                dealer.mfsDetails?.nagad ||
                dealer.mfsDetails?.rocket) && (
                <div className="pt-1 space-y-1">
                  <div className="flex items-center gap-1 font-bold text-slate-700">
                    <CreditCard className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>ব্যাংক / মোবাইল ব্যাংকিং</span>
                  </div>
                  {dealer.bankAccountDetails?.bankName && (
                    <p className="text-slate-600">
                      {dealer.bankAccountDetails.bankName}{' '}
                      {dealer.bankAccountDetails.branchName
                        ? `(${dealer.bankAccountDetails.branchName})`
                        : ''}{' '}
                      — {dealer.bankAccountDetails.accountNumber || ''}
                    </p>
                  )}
                  {dealer.mfsDetails?.bkash && (
                    <p className="text-slate-600">bKash: {dealer.mfsDetails.bkash}</p>
                  )}
                  {dealer.mfsDetails?.nagad && (
                    <p className="text-slate-600">Nagad: {dealer.mfsDetails.nagad}</p>
                  )}
                  {dealer.mfsDetails?.rocket && (
                    <p className="text-slate-600">Rocket: {dealer.mfsDetails.rocket}</p>
                  )}
                </div>
              )}
              {dealer.notes && (
                <div className="pt-1">
                  <dt className="font-semibold text-slate-500 mb-0.5">সাধারণ নোট</dt>
                  <dd className="p-2 rounded-lg bg-slate-50 text-slate-700 font-medium">
                    {dealer.notes}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-2 pt-1 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  যুক্ত: {formatBanglaDate(dealer.createdAt)}
                </span>
                <span>শেষ লেনদেন: {formatBanglaDate(lastActivityDate)}</span>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
};
