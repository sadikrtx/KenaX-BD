import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  UserPlus,
  Plus,
  Wallet,
  LayoutDashboard,
  BookOpen,
  Search,
  Filter,
  Copy,
  Edit3,
  Trash2,
  X,
  AlertTriangle,
  Eye,
} from 'lucide-react';
import {
  Dealer,
  DealerTransaction,
  DealerPayment,
  DealerDocument,
  DealerReturnAdjustment,
} from '../../types/dealer';
import {
  getDealers,
  addDealer,
  updateDealer,
  archiveDealer,
  unarchiveDealer,
  getDealerTransactions,
  addDealerTransaction,
  updateDealerTransaction,
  deleteDealerTransaction,
  getDealerPayments,
  recordDealerPayment,
  updateDealerPayment,
  deleteDealerPayment,
  getDealerDocuments,
  addDealerDocument,
  getDealerReturns,
  printDealerStatementHtml,
  exportDealerTransactionsCsv,
  StatementPeriod,
  filterRecordsByPeriod,
} from '../../lib/dealerStorage';
import {
  computeUnifiedDealersData,
  UnifiedLedgerEntry,
  formatBanglaCount,
  formatBanglaCurrency,
  formatBanglaDate,
} from './dealers/dealerAnalyticsEngine';
import {
  DealerDashboardView,
  getLedgerTypeChipStyle,
} from './dealers/DealerDashboardView';
import { DealerDirectoryView } from './dealers/DealerDirectoryView';
import { DealerProfileView } from './dealers/DealerProfileView';
import { DealerModal } from './dealers/DealerModal';
import { DealerTransactionModal } from './dealers/DealerTransactionModal';
import { DealerPaymentModal } from './dealers/DealerPaymentModal';
import { DealerDocumentModal } from './dealers/DealerDocumentModal';
import { DocumentPreviewModal } from './dealers/DocumentPreviewModal';
import {
  DealerIconActionButton,
  CartPlusIcon,
} from './dealers/DealerIconActionButton';
import { Product, UserRole, StaffUser } from '../../types';

interface AdminDealersProps {
  onShowToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  products?: Product[];
  currentRole?: UserRole;
  currentStaff?: StaffUser;
}

export const AdminDealers: React.FC<AdminDealersProps> = ({
  onShowToast,
  products = [],
}) => {
  // THREE VIEWS + A PROFILE — Section 1
  const [activeView, setActiveView] = useState<'summary' | 'directory' | 'ledger' | 'profile'>('summary');
  const [selectedDealerId, setSelectedDealerId] = useState<string | null>(null);
  const [highlightedDealerId, setHighlightedDealerId] = useState<string | null>(null);

  // Core Data State
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [transactions, setTransactions] = useState<DealerTransaction[]>([]);
  const [payments, setPayments] = useState<DealerPayment[]>([]);
  const [documents, setDocuments] = useState<DealerDocument[]>([]);
  const [returns, setReturns] = useState<DealerReturnAdjustment[]>([]);

  // Modal States
  const [isDealerModalOpen, setIsDealerModalOpen] = useState(false);
  const [editingDealer, setEditingDealer] = useState<Dealer | null>(null);

  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<DealerTransaction | null>(null);
  const [copyFromTx, setCopyFromTx] = useState<DealerTransaction | null>(null);
  const [preselectedDealerId, setPreselectedDealerId] = useState<string | undefined>(undefined);

  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<DealerPayment | null>(null);
  const [copyFromPayment, setCopyFromPayment] = useState<DealerPayment | null>(null);
  const [quickPayMode, setQuickPayMode] = useState(false);

  const [isDocModalOpen, setIsDocModalOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DealerDocument | null>(null);

  // Delete Confirmation Modal State — Section 4
  const [pendingDeleteEntry, setPendingDeleteEntry] = useState<{
    kind: 'transaction' | 'payment';
    id: string;
    label: string;
  } | null>(null);

  // Merged Ledger View (c) Filters
  const [ledgerDealerFilter, setLedgerDealerFilter] = useState<string>('all');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<
    'all' | 'ক্রয়' | 'বিক্রি' | 'পেমেন্ট' | 'ফেরত' | 'সমন্বয়'
  >('all');
  const [ledgerPeriodFilter, setLedgerPeriodFilter] = useState<
    'all' | 'this_month' | 'last_month' | 'custom'
  >('all');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [ledgerSearch, setLedgerSearch] = useState<string>('');

  const loadAllData = () => {
    setDealers(getDealers());
    setTransactions(getDealerTransactions());
    setPayments(getDealerPayments());
    setDocuments(getDealerDocuments());
    setReturns(getDealerReturns());
  };

  useEffect(() => {
    loadAllData();
  }, []);

  // SINGLE SOURCE OF TRUTH COMPUTATION — Section 3
  const computation = useMemo(() => {
    return computeUnifiedDealersData(
      dealers,
      transactions,
      payments,
      returns,
      documents
    );
  }, [dealers, transactions, payments, returns, documents]);

  const selectedDealer = useMemo(() => {
    if (!selectedDealerId) return null;
    return dealers.find((d) => d.id === selectedDealerId) || null;
  }, [dealers, selectedDealerId]);

  const notify = (msg: string, type: 'success' | 'error' | 'info' = 'success') => {
    if (onShowToast) onShowToast(msg, type);
  };

  const catalogCategories = useMemo(
    () =>
      Array.from(
        new Set(
          (products || [])
            .map((p) => (p.category || '').trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b)),
    [products]
  );

  // Handlers for Dealer CRUD
  const handleOpenAddDealer = () => {
    setEditingDealer(null);
    setIsDealerModalOpen(true);
  };

  const handleOpenEditDealer = (dealer: Dealer) => {
    setEditingDealer(dealer);
    setIsDealerModalOpen(true);
  };

  const handleSaveDealer = (
    dealerData: Omit<Dealer, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    if (editingDealer) {
      updateDealer(editingDealer.id, dealerData);
      loadAllData();
      setHighlightedDealerId(editingDealer.id);
      setTimeout(() => setHighlightedDealerId(null), 3500);
      notify('ডিলারের তথ্য আপডেট হয়েছে');
    } else {
      const created = addDealer(dealerData);
      loadAllData();
      setHighlightedDealerId(created.id);
      setTimeout(() => setHighlightedDealerId(null), 4000);
      notify('নতুন ডিলার যুক্ত হয়েছে');
    }
    setEditingDealer(null);
    setIsDealerModalOpen(false);
  };

  const handleArchiveDealer = (id: string, isCurrentlyArchived: boolean) => {
    if (isCurrentlyArchived) {
      unarchiveDealer(id);
      notify('ডিলার মূল তালিকায় পুনরুদ্ধার করা হয়েছে', 'info');
    } else {
      archiveDealer(id);
      notify('ডিলার আর্কাইভে স্থানান্তরিত হয়েছে', 'info');
    }
    loadAllData();
  };

  const handleSavePrivateNote = (dealerId: string, privateNote: string) => {
    updateDealer(dealerId, { privateNote });
    loadAllData();
    notify('মালিকের ব্যক্তিগত নোট সংরক্ষিত হয়েছে');
  };

  // Handlers for Transactions (Purchases)
  const handleOpenAddTransaction = (dealerId?: string) => {
    setEditingTx(null);
    setCopyFromTx(null);
    setPreselectedDealerId(dealerId);
    setIsTxModalOpen(true);
  };

  const handleOpenEditTransaction = (tx: DealerTransaction) => {
    setEditingTx(tx);
    setCopyFromTx(null);
    setPreselectedDealerId(tx.dealerId);
    setIsTxModalOpen(true);
  };

  const handleOpenCopyTransaction = (tx: DealerTransaction) => {
    setEditingTx(null);
    setCopyFromTx(tx);
    setPreselectedDealerId(tx.dealerId);
    setIsTxModalOpen(true);
  };

  const handleSaveNewTransaction = (
    txData: Omit<DealerTransaction, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    addDealerTransaction(txData);
    notify('নতুন ক্রয় লেনদেন সংরক্ষিত হয়েছে');
    loadAllData();
    setIsTxModalOpen(false);
    setEditingTx(null);
    setCopyFromTx(null);
  };

  const handleUpdateTransaction = (
    id: string,
    updates: Partial<DealerTransaction>
  ) => {
    updateDealerTransaction(id, updates);
    notify('লেনদেন সংশোধিত হয়েছে');
    loadAllData();
    setIsTxModalOpen(false);
    setEditingTx(null);
    setCopyFromTx(null);
  };

  // Handlers for Payments
  const handleOpenAddPayment = (dealerId?: string, quickMode = false) => {
    setEditingPayment(null);
    setCopyFromPayment(null);
    setPreselectedDealerId(dealerId);
    setQuickPayMode(quickMode);
    setIsPaymentModalOpen(true);
  };

  const handleOpenQuickPay = (dealer: Dealer) => {
    handleOpenAddPayment(dealer.id, true);
  };

  const handleOpenEditPayment = (pay: DealerPayment) => {
    setEditingPayment(pay);
    setCopyFromPayment(null);
    setPreselectedDealerId(pay.dealerId);
    setQuickPayMode(false);
    setIsPaymentModalOpen(true);
  };

  const handleOpenCopyPayment = (pay: DealerPayment) => {
    setEditingPayment(null);
    setCopyFromPayment(pay);
    setPreselectedDealerId(pay.dealerId);
    setQuickPayMode(false);
    setIsPaymentModalOpen(true);
  };

  const handleSaveNewPayment = (
    paymentData: Omit<DealerPayment, 'id' | 'createdAt'>
  ) => {
    recordDealerPayment(paymentData);
    notify('পেমেন্ট সফলভাবে রেকর্ড হয়েছে');
    loadAllData();
    setIsPaymentModalOpen(false);
    setEditingPayment(null);
    setCopyFromPayment(null);
  };

  const handleUpdatePayment = (
    id: string,
    updates: Partial<DealerPayment>
  ) => {
    updateDealerPayment(id, updates);
    notify('পেমেন্ট রেকর্ড সংশোধিত হয়েছে');
    loadAllData();
    setIsPaymentModalOpen(false);
    setEditingPayment(null);
    setCopyFromPayment(null);
  };

  // Delete Entry Confirmation Flow — Section 4
  const requestDeleteTransaction = (txId: string) => {
    const tx = transactions.find((t) => t.id === txId);
    setPendingDeleteEntry({
      kind: 'transaction',
      id: txId,
      label: tx
        ? `${tx.id}${tx.referenceNumber ? ` (${tx.referenceNumber})` : ''} — ${formatBanglaCurrency(tx.totalAmount)}`
        : txId,
    });
  };

  const requestDeletePayment = (payId: string) => {
    const pay = payments.find((p) => p.id === payId);
    setPendingDeleteEntry({
      kind: 'payment',
      id: payId,
      label: pay ? `${pay.id} (${formatBanglaCurrency(pay.amount)})` : payId,
    });
  };

  const confirmDeleteEntry = () => {
    if (!pendingDeleteEntry) return;
    if (pendingDeleteEntry.kind === 'transaction') {
      deleteDealerTransaction(pendingDeleteEntry.id);
      notify('লেনদেন মুছে ফেলা হয়েছে', 'info');
    } else {
      deleteDealerPayment(pendingDeleteEntry.id);
      notify('পেমেন্ট এন্ট্রি মুছে ফেলা হয়েছে', 'info');
    }
    setPendingDeleteEntry(null);
    loadAllData();
  };

  // Document Handlers
  const handleOpenAddDocument = (dealerId?: string) => {
    setPreselectedDealerId(dealerId);
    setIsDocModalOpen(true);
  };

  const handleSaveDocument = (docData: Omit<DealerDocument, 'id' | 'uploadedAt'>) => {
    addDealerDocument(docData);
    loadAllData();
    setIsDocModalOpen(false);
    notify('ইনভয়েস ফাইল সংরক্ষিত হয়েছে');
  };

  // Print & Export Handlers
  const handlePrintStatement = (dealer: Dealer, period: StatementPeriod = 'all') => {
    printDealerStatementHtml(dealer, period);
  };

  const handleExportCsv = (dealerId?: string, period: StatementPeriod = 'all') => {
    const rawTxns = dealerId
      ? transactions.filter((t) => t.dealerId === dealerId)
      : transactions;
    const filtered = filterRecordsByPeriod(
      rawTxns,
      (t) => t.transactionDate,
      period
    );
    exportDealerTransactionsCsv(dealerId, period);
    if (filtered.length === 0) {
      notify('নির্বাচিত সময়ে কোনো লেনদেন না থাকায় খালি হেডারসহ সিএসভি ডাউনলোড হয়েছে', 'info');
    } else {
      notify('সিএসভি (CSV) ফাইল ডাউনলোড হয়েছে');
    }
  };

  const handleSelectDealerProfile = (dealer: Dealer) => {
    setSelectedDealerId(dealer.id);
    setActiveView('profile');
  };

  const handleSelectDealerProfileById = (dealerId: string) => {
    setSelectedDealerId(dealerId);
    setActiveView('profile');
  };

  // Filtered Merged Ledger for View (c) লেনদেন
  const filteredMergedLedger = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const lastDate = new Date(curYear, curMonth - 1, 1);
    const lastYear = lastDate.getFullYear();
    const lastMonth = lastDate.getMonth();

    return computation.unifiedLedger.filter((entry) => {
      if (ledgerDealerFilter !== 'all' && entry.dealerId !== ledgerDealerFilter) {
        return false;
      }
      if (ledgerTypeFilter !== 'all' && entry.ledgerType !== ledgerTypeFilter) {
        return false;
      }

      if (ledgerPeriodFilter !== 'all') {
        const d = new Date(entry.date);
        if (Number.isNaN(d.getTime())) return false;
        if (ledgerPeriodFilter === 'this_month') {
          if (d.getFullYear() !== curYear || d.getMonth() !== curMonth) return false;
        } else if (ledgerPeriodFilter === 'last_month') {
          if (d.getFullYear() !== lastYear || d.getMonth() !== lastMonth) return false;
        } else if (ledgerPeriodFilter === 'custom') {
          const entryDay = entry.date.slice(0, 10);
          if (customStartDate && entryDay < customStartDate) return false;
          if (customEndDate && entryDay > customEndDate) return false;
        }
      }

      if (ledgerSearch.trim()) {
        const q = ledgerSearch.trim().toLowerCase();
        const matches =
          entry.dealerShopName.toLowerCase().includes(q) ||
          entry.dealerName.toLowerCase().includes(q) ||
          entry.dealerId.toLowerCase().includes(q) ||
          entry.id.toLowerCase().includes(q) ||
          (entry.referenceNumber || '').toLowerCase().includes(q) ||
          entry.productSummary.toLowerCase().includes(q) ||
          (entry.notes || '').toLowerCase().includes(q);
        if (!matches) return false;
      }

      return true;
    });
  }, [
    computation.unifiedLedger,
    ledgerDealerFilter,
    ledgerTypeFilter,
    ledgerPeriodFilter,
    customStartDate,
    customEndDate,
    ledgerSearch,
  ]);

  const hasLedgerFilters =
    ledgerDealerFilter !== 'all' ||
    ledgerTypeFilter !== 'all' ||
    ledgerPeriodFilter !== 'all' ||
    ledgerSearch.trim() !== '';

  const clearLedgerFilters = () => {
    setLedgerDealerFilter('all');
    setLedgerTypeFilter('all');
    setLedgerPeriodFilter('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setLedgerSearch('');
  };

  const handleLedgerRowEdit = (entry: UnifiedLedgerEntry) => {
    if (entry.sourceKind === 'transaction' && entry.rawTransaction) {
      handleOpenEditTransaction(entry.rawTransaction);
    } else if (entry.sourceKind === 'payment' && entry.rawPayment) {
      handleOpenEditPayment(entry.rawPayment);
    }
  };

  const handleLedgerRowCopy = (entry: UnifiedLedgerEntry) => {
    if (entry.sourceKind === 'transaction' && entry.rawTransaction) {
      handleOpenCopyTransaction(entry.rawTransaction);
    } else if (entry.sourceKind === 'payment' && entry.rawPayment) {
      handleOpenCopyPayment(entry.rawPayment);
    }
  };

  const handleLedgerRowDelete = (entry: UnifiedLedgerEntry) => {
    if (entry.sourceKind === 'transaction') {
      requestDeleteTransaction(entry.id);
    } else if (entry.sourceKind === 'payment') {
      requestDeletePayment(entry.id);
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF9EC] -m-3 sm:-m-6 p-3 sm:p-6 space-y-5 overflow-x-hidden">
      {/* Clean Page Header & Navigation */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="flex items-center justify-between gap-3">
          {/* Page Heading matching sidebar: "ডিলার ব্যবস্থাপনা" */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight truncate">
              ডিলার ব্যবস্থাপনা
            </h1>
          </div>

          {/* Primary Actions — Uniform Soft-Square Icon-Only Buttons with Bangla Tooltips */}
          <div className="flex items-center gap-2 shrink-0">
            <DealerIconActionButton
              variant="primary"
              label="নতুন ডিলার যোগ করুন"
              icon={<UserPlus className="w-[18px] h-[18px]" />}
              onClick={handleOpenAddDealer}
            />

            <DealerIconActionButton
              variant="default"
              label="নতুন ক্রয় যোগ করুন"
              icon={<CartPlusIcon className="w-[18px] h-[18px]" />}
              onClick={() =>
                handleOpenAddTransaction(
                  activeView === 'profile' && selectedDealer ? selectedDealer.id : undefined
                )
              }
            />

            <DealerIconActionButton
              variant="default"
              label="পেমেন্ট রেকর্ড করুন"
              icon={<Wallet className="w-[18px] h-[18px]" />}
              tooltipAlign="right"
              onClick={() =>
                handleOpenAddPayment(
                  activeView === 'profile' && selectedDealer ? selectedDealer.id : undefined,
                  false
                )
              }
            />
          </div>
        </div>

        {/* THREE VIEWS Navigation Bar: (a) সারাংশ, (b) সব ডিলার, (c) লেনদেন + (d) ডিলার প্রোফাইল */}
        <div className="flex items-center gap-1.5 mt-3.5 pt-3 border-t border-slate-100 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveView('summary')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeView === 'summary'
                ? 'bg-[#0F766E] text-white'
                : 'bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/70'
            }`}
          >
            <LayoutDashboard className="w-4 h-4" />
            <span>সারাংশ</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('directory')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeView === 'directory'
                ? 'bg-[#0F766E] text-white'
                : 'bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/70'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>সব ডিলার ({formatBanglaCount(computation.nonArchivedDealerRows.length)})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('ledger')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeView === 'ledger'
                ? 'bg-[#0F766E] text-white'
                : 'bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/70'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>লেনদেন ({formatBanglaCount(computation.unifiedLedger.length)})</span>
          </button>

          {selectedDealer && (
            <button
              type="button"
              onClick={() => setActiveView('profile')}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'profile'
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/25'
              }`}
            >
              <span>প্রোফাইল: {selectedDealer.shopName}</span>
            </button>
          )}
        </div>
      </div>

      {/* VIEW (a): সারাংশ */}
      {activeView === 'summary' && (
        <DealerDashboardView
          computation={computation}
          onOpenNewTransaction={(dealerId) => handleOpenAddTransaction(dealerId)}
          onOpenQuickPayment={(dealerId) => handleOpenAddPayment(dealerId, true)}
          onViewDealerProfile={handleSelectDealerProfileById}
          onNavigateToLedger={() => setActiveView('ledger')}
        />
      )}

      {/* VIEW (b): সব ডিলার */}
      {activeView === 'directory' && (
        <DealerDirectoryView
          computation={computation}
          catalogCategories={catalogCategories}
          onSelectDealer={handleSelectDealerProfile}
          onEditDealer={handleOpenEditDealer}
          onQuickPayDealer={handleOpenQuickPay}
          onArchiveDealer={handleArchiveDealer}
          onAddDealer={handleOpenAddDealer}
          onPrintStatement={(dealer) => handlePrintStatement(dealer, 'all')}
          highlightedDealerId={highlightedDealerId}
        />
      )}

      {/* VIEW (c): লেনদেন (Merged Transaction List & Payment Ledger) */}
      {activeView === 'ledger' && (
        <div className="space-y-4">
          {/* Filter Bar: by dealer, by type, by date range, search */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {/* Search */}
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="ইনভয়েস, ডিলার বা বিবরণ খুঁজুন..."
                  className="w-full min-h-[44px] pl-10 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                />
                {ledgerSearch && (
                  <button
                    type="button"
                    onClick={() => setLedgerSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Dealer Filter */}
              <div className="relative">
                <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={ledgerDealerFilter}
                  onChange={(e) => setLedgerDealerFilter(e.target.value)}
                  aria-label="ডিলার ফিল্টার"
                  className="w-full min-h-[44px] pl-8 pr-6 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="all">সব ডিলার</option>
                  {dealers
                    .filter((d) => d.status !== 'archived')
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.shopName} ({d.id})
                      </option>
                    ))}
                </select>
              </div>

              {/* Entry Type Filter */}
              <div>
                <select
                  value={ledgerTypeFilter}
                  onChange={(e) =>
                    setLedgerTypeFilter(
                      e.target.value as
                        | 'all'
                        | 'ক্রয়'
                        | 'বিক্রি'
                        | 'পেমেন্ট'
                        | 'ফেরত'
                        | 'সমন্বয়'
                    )
                  }
                  aria-label="লেনদেনের ধরন ফিল্টার"
                  className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="all">সব ধরন (ক্রয় / পেমেন্ট / ফেরত / সমন্বয়)</option>
                  <option value="ক্রয়">ক্রয়</option>
                  <option value="বিক্রি">বিক্রি</option>
                  <option value="পেমেন্ট">পেমেন্ট</option>
                  <option value="ফেরত">ফেরত</option>
                  <option value="সমন্বয়">সমন্বয়</option>
                </select>
              </div>

              {/* Date Range Filter */}
              <div>
                <select
                  value={ledgerPeriodFilter}
                  onChange={(e) =>
                    setLedgerPeriodFilter(
                      e.target.value as 'all' | 'this_month' | 'last_month' | 'custom'
                    )
                  }
                  aria-label="তারিখ সীমা ফিল্টার"
                  className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="all">সব সময়</option>
                  <option value="this_month">এই মাস</option>
                  <option value="last_month">গত মাস</option>
                  <option value="custom">নির্দিষ্ট তারিখ সীমা</option>
                </select>
              </div>
            </div>

            {ledgerPeriodFilter === 'custom' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    শুরুর তারিখ
                  </label>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    শেষের তারিখ
                  </label>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800"
                  />
                </div>
              </div>
            )}

            {/* Quick Type Chips + Filter Reset */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'ক্রয়', 'পেমেন্ট', 'ফেরত', 'সমন্বয়'] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setLedgerTypeFilter(type)}
                    className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-bold transition-colors ${
                      ledgerTypeFilter === type
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    {type === 'all' ? 'সব এন্ট্রি' : type}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {hasLedgerFilters && (
                  <button
                    type="button"
                    onClick={clearLedgerFilters}
                    className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>ফিল্টার মুছুন</span>
                  </button>
                )}
                <span className="text-xs font-bold text-slate-500">
                  মোট এন্ট্রি: {formatBanglaCount(filteredMergedLedger.length)}
                </span>
              </div>
            </div>
          </div>

          {/* Merged Ledger Entries */}
          {computation.unifiedLedger.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center mx-auto mb-3">
                <BookOpen className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-slate-700 mb-3">
                খাতায় এখনো কোনো ক্রয় বা পেমেন্ট রেকর্ড করা হয়নি
              </p>
              <button
                type="button"
                onClick={() => handleOpenAddTransaction(undefined)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-dashed border-[#0F766E]/45 bg-[#0F766E]/5 text-[#0F766E] text-xs font-semibold hover:bg-[#0F766E]/10 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                <span>প্রথম লেনদেন যোগ করুন</span>
              </button>
            </div>
          ) : filteredMergedLedger.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
              <p className="text-sm font-bold text-slate-800 mb-3">
                নির্বাচিত ফিল্টারে কোনো লেনদেন পাওয়া যায়নি
              </p>
              <button
                type="button"
                onClick={clearLedgerFilters}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0D655E] transition-colors"
              >
                <X className="w-4 h-4" />
                <span>ফিল্টার মুছুন</span>
              </button>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
              <div className="divide-y divide-slate-100">
                {filteredMergedLedger.map((entry) => {
                  const chipStyle = getLedgerTypeChipStyle(entry.ledgerType);
                  const canModify =
                    entry.sourceKind === 'transaction' || entry.sourceKind === 'payment';
                  const entryDealer = dealers.find((d) => d.id === entry.dealerId);

                  return (
                    <div
                      key={entry.entryKey}
                      className="p-4 hover:bg-[#FFF9EC]/50 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${chipStyle}`}
                          >
                            {entry.ledgerType}
                          </span>

                          <button
                            type="button"
                            onClick={() =>
                              entryDealer && handleSelectDealerProfile(entryDealer)
                            }
                            className="font-bold text-slate-900 hover:text-[#0F766E] text-sm"
                          >
                            {entry.dealerShopName}
                          </button>

                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-mono font-bold">
                            {entry.dealerId}
                          </span>

                          <span className="text-xs font-mono font-bold text-slate-600">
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

                        {entry.productSummary && (
                          <p className="text-xs font-semibold text-slate-700">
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

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between lg:justify-end gap-3 shrink-0">
                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <span className="text-[10px] font-bold text-slate-500 block">
                              পরিমাণ
                            </span>
                            <span className="text-sm font-black text-slate-900">
                              {formatBanglaCurrency(entry.amount)}
                            </span>
                          </div>

                          <div className="px-3 py-1.5 rounded-xl bg-[#FFF9EC] border border-[#0F766E]/20 text-right">
                            <span className="text-[10px] font-bold text-slate-500 block">
                              ডিলার চলমান বকেয়া
                            </span>
                            <span className="text-xs font-black text-slate-900">
                              {formatBanglaCurrency(entry.runningDueAfterEntry)}
                            </span>
                          </div>
                        </div>

                        {/* Labelled Tinted Row Action Chips — Section 2 & Section 4 */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {entryDealer && (
                            <button
                              type="button"
                              onClick={() => handleSelectDealerProfile(entryDealer)}
                              className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E]/10 text-[#0F766E] hover:bg-[#0F766E]/20 text-xs font-bold"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>দেখুন</span>
                            </button>
                          )}

                          {canModify && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleLedgerRowCopy(entry)}
                                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E]/10 text-[#0F766E] hover:bg-[#0F766E]/20 text-xs font-bold"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>আগের মতো আরেকটা</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleLedgerRowEdit(entry)}
                                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 text-xs font-bold"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>এডিট</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleLedgerRowDelete(entry)}
                                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 text-xs font-bold"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>মুছুন</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW (d): DEALER PROFILE */}
      {activeView === 'profile' && selectedDealer && (
        <DealerProfileView
          dealer={selectedDealer}
          computation={computation}
          transactions={transactions}
          payments={payments}
          documents={documents}
          onBack={() => setActiveView('directory')}
          onEditDealer={handleOpenEditDealer}
          onAddTransaction={(dealerId) => handleOpenAddTransaction(dealerId)}
          onEditTransaction={handleOpenEditTransaction}
          onCopyTransaction={handleOpenCopyTransaction}
          onDeleteTransaction={requestDeleteTransaction}
          onAddPayment={(dealerId) => handleOpenAddPayment(dealerId, false)}
          onEditPayment={handleOpenEditPayment}
          onCopyPayment={handleOpenCopyPayment}
          onDeletePayment={requestDeletePayment}
          onAddDocument={(dealerId) => handleOpenAddDocument(dealerId)}
          onPreviewDocument={(doc) => setPreviewDoc(doc)}
          onPrintStatement={(dealer, period) => handlePrintStatement(dealer, period)}
          onExportCsv={(dealerId, period) => handleExportCsv(dealerId, period)}
          onSavePrivateNote={handleSavePrivateNote}
        />
      )}

      {/* Add / Edit Dealer Modal — Section 10 */}
      {isDealerModalOpen && (
        <DealerModal
          onClose={() => {
            setIsDealerModalOpen(false);
            setEditingDealer(null);
          }}
          onSave={handleSaveDealer}
          dealer={editingDealer}
          existingDealers={dealers}
          catalogCategories={catalogCategories}
        />
      )}

      {/* Add / Edit / Copy Transaction Modal — Section 4 & 6 */}
      {isTxModalOpen && (
        <DealerTransactionModal
          onClose={() => {
            setIsTxModalOpen(false);
            setEditingTx(null);
            setCopyFromTx(null);
          }}
          onSave={handleSaveNewTransaction}
          onUpdate={handleUpdateTransaction}
          dealers={dealers.filter((d) => d.status !== 'archived')}
          selectedDealerId={preselectedDealerId}
          editingTransaction={editingTx}
          templateTransaction={copyFromTx}
          products={products}
        />
      )}

      {/* Add / Quick-Pay / Edit / Copy Payment Modal — Section 4 */}
      {isPaymentModalOpen && (
        <DealerPaymentModal
          onClose={() => {
            setIsPaymentModalOpen(false);
            setEditingPayment(null);
            setCopyFromPayment(null);
            setQuickPayMode(false);
          }}
          onSave={handleSaveNewPayment}
          onUpdate={handleUpdatePayment}
          dealers={dealers.filter((d) => d.status !== 'archived')}
          transactions={transactions}
          selectedDealerId={preselectedDealerId}
          editingPayment={editingPayment}
          templatePayment={copyFromPayment}
          quickMode={quickPayMode}
        />
      )}

      {/* Document Upload Modal */}
      {isDocModalOpen && (
        <DealerDocumentModal
          onClose={() => setIsDocModalOpen(false)}
          onSave={handleSaveDocument}
          dealers={dealers.filter((d) => d.status !== 'archived')}
          transactions={transactions}
          selectedDealerId={preselectedDealerId}
        />
      )}

      {/* Document Preview Modal */}
      {previewDoc && (
        <DocumentPreviewModal
          onClose={() => setPreviewDoc(null)}
          document={previewDoc}
        />
      )}

      {/* Delete Entry Confirmation Dialog — Section 4 */}
      {pendingDeleteEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">
                  এন্ট্রি মুছে ফেলার নিশ্চিতকরণ
                </h3>
                <p className="text-xs font-semibold text-slate-600 mt-1">
                  আপনি কি নিশ্চিতভাবে{' '}
                  <span className="font-bold text-slate-900">
                    {pendingDeleteEntry.label}
                  </span>{' '}
                  মুছে ফেলতে চান? এটি মুছে ফেললে ডিলারের বকেয়া হিসাব স্বয়ংক্রিয়ভাবে পুনরায় গণনা করা হবে।
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingDeleteEntry(null)}
                className="min-h-[42px] px-4 py-2 rounded-full bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={confirmDeleteEntry}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>হ্যাঁ, মুছে ফেলুন</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
