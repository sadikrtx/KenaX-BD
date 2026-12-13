import type {
  AccountingIncome,
  AccountingSpend,
  SiteSettings,
} from '../types/index.ts';
import {
  formatBanglaDate,
  formatBanglaMonthShort,
  formatPercentBn,
  type AccountingPeriodRange,
  type AutomaticOrderIncomeRow,
  type PartnerSummaryRow,
} from './accountingEngine.ts';
import {
  formatAccountingPaymentMethodBn,
  normalizeIncomeSource,
  normalizeSpendCategory,
  type AccountingMonthlyStatement,
} from './accountingMerge.ts';
import {
  buildPremiumReportStandaloneHtml,
  formatPdfCurrency,
  printPremiumReportDocument,
  type PdfLanguage,
  type PremiumReportDocumentParams,
} from './premiumPdfTemplate.ts';

// ============================================================================
// ACCOUNTING EXPORT & PRINT UTILITIES
// - Printable summaries & monthly statements use the ONE shared smart premium A4 template
// - UTF-8 BOM CSV downloads with formula-injection neutralization
// ============================================================================

function escapeCsvCell(raw: unknown): string {
  let str = String(raw ?? '');
  // Neutralize CSV formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: (string | number)[][]): void {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  // UTF-8 BOM ensures Bangla renders cleanly in Microsoft Excel
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function exportAccountingSpendsCsv(
  spends: AccountingSpend[],
  range: AccountingPeriodRange
): void {
  const headers = [
    'তারিখ',
    'কে খরচ করেছে',
    'ধরন',
    'ক্যাটাগরি',
    'উদ্দেশ্য',
    'প্রাপক / কুরিয়ার',
    'পেমেন্ট মাধ্যম',
    'রেফারেন্স',
    'নিয়মিত খরচ',
    'পরিমাণ (৳)',
    'নোট',
    'লগ করেছেন',
  ];
  const rows = spends.map((s) => [
    s.date,
    s.spenderName,
    s.spenderType === 'partner' ? 'পার্টনার' : 'অন্যান্য/ব্যবসা',
    normalizeSpendCategory(s.category),
    s.purpose,
    s.recipient || '',
    s.paymentMethod ? formatAccountingPaymentMethodBn(s.paymentMethod) : '',
    s.reference || '',
    s.isRecurring ? (s.recurringPeriod === 'weekly' ? 'সাপ্তাহিক' : 'মাসিক') : '',
    s.amount,
    s.note || '',
    s.createdBy,
  ]);
  downloadCsvFile(`kenax_spends_${range.from}_to_${range.to}.csv`, headers, rows);
}

export function exportAccountingIncomesCsv(
  orderRows: AutomaticOrderIncomeRow[],
  manualIncomes: AccountingIncome[],
  range: AccountingPeriodRange
): void {
  const headers = [
    'তারিখ',
    'ধরন',
    'উৎস / অর্ডার নম্বর',
    'শিরোনাম',
    'উৎস / কে দিল',
    'পেমেন্ট মাধ্যম',
    'রেফারেন্স',
    'মূল পরিমাণ (৳)',
    'সংশোধন (৳)',
    'নিট পরিমাণ (৳)',
    'নোট',
    'লগ করেছেন',
  ];

  const rows: (string | number)[][] = [];

  for (const ord of orderRows) {
    const adjNotes = ord.adjustments
      .map((a) => `${a.amount >= 0 ? '+' : ''}${a.amount} (${a.note || ''})`)
      .join(' | ');
    rows.push([
      ord.deliveredDate,
      'অর্ডার থেকে আয় (স্বয়ংক্রিয়)',
      `#${ord.orderId} — ${ord.customerName}`,
      '',
      '',
      '',
      '',
      ord.originalFinalTotal,
      ord.adjustmentTotal,
      ord.effectiveTotal,
      adjNotes,
      'সিস্টেম (ডেলিভার্ড অর্ডার)',
    ]);
  }

  for (const inc of manualIncomes) {
    rows.push([
      inc.date,
      'ম্যানুয়াল আয়',
      normalizeIncomeSource(inc.sourceName),
      inc.title || '',
      inc.sourceOrigin || '',
      inc.paymentMethod ? formatAccountingPaymentMethodBn(inc.paymentMethod) : '',
      inc.reference || '',
      inc.amount,
      0,
      inc.amount,
      inc.note || '',
      inc.createdBy,
    ]);
  }

  downloadCsvFile(`kenax_incomes_${range.from}_to_${range.to}.csv`, headers, rows);
}

export interface AccountingPeriodSummaryPrintParams {
  storeName: string;
  settings?: SiteSettings;
  language?: PdfLanguage;
  range: AccountingPeriodRange;
  activeRuleName: string;
  totalInvestment: number;
  periodIncome: number;
  orderIncome: number;
  manualIncome: number;
  periodSpend: number;
  netProfit: number;
  cashPosition: number;
  partnerRows: PartnerSummaryRow[];
}

function buildAccountingSummaryReportConfig(
  params: AccountingPeriodSummaryPrintParams
): PremiumReportDocumentParams {
  const {
    storeName,
    settings,
    range,
    activeRuleName,
    totalInvestment,
    periodIncome,
    orderIncome,
    manualIncome,
    periodSpend,
    netProfit,
    cashPosition,
    partnerRows,
  } = params;
  const lang: PdfLanguage = params.language === 'en' ? 'en' : 'bn';
  const isBn = lang === 'bn';

  return {
    settings,
    storeNameFallback: storeName,
    language: lang,
    documentTitle: isBn ? 'হিসাবখাতা সারসংক্ষেপ' : 'Accounting Summary',
    documentNumber: `ACC-${range.from}`,
    dateIso: new Date().toISOString(),
    infoSection: {
      leftTitle: isBn ? 'রিপোর্টের সময়কাল' : 'Report Period',
      leftPrimary: range.labelBn,
      leftLines: [
        {
          label: isBn ? 'তারিখ সীমা' : 'Date Range',
          value: `${formatBanglaDate(range.from)} – ${formatBanglaDate(range.to)}`,
        },
      ],
      rightTitle: isBn ? 'হিসাবের তথ্য' : 'Ledger Info',
      rightLines: [
        {
          label: isBn ? 'সক্রিয় লাভের নিয়ম' : 'Active Profit Rule',
          value: activeRuleName,
        },
        {
          label: isBn ? 'মোট ইনভেস্টমেন্ট' : 'Total Investment',
          value: formatPdfCurrency(totalInvestment),
          mono: true,
        },
      ],
    },
    kpiCards: [
      {
        label: isBn ? 'মোট ইনকাম' : 'Total Income',
        value: formatPdfCurrency(periodIncome),
        tone: 'teal',
      },
      {
        label: isBn ? 'মোট স্পেন্ড' : 'Total Spend',
        value: formatPdfCurrency(periodSpend),
        tone: 'danger',
      },
      {
        label: isBn ? 'নেট লাভ / ক্ষতি' : 'Net Profit / Loss',
        value: formatPdfCurrency(netProfit, true),
        tone: netProfit >= 0 ? 'teal' : 'danger',
      },
      {
        label: isBn ? 'ক্যাশ পজিশন' : 'Cash Position',
        value: formatPdfCurrency(cashPosition),
        tone: 'neutral',
      },
    ],
    tables: [
      {
        title: isBn ? 'আয়ের বিভাজন' : 'Income Breakdown',
        columns: [
          { label: isBn ? 'উৎস' : 'Source', align: 'left' },
          { label: isBn ? 'পরিমাণ' : 'Amount', align: 'right', width: '140px' },
        ],
        rows: [
          {
            cells: [
              {
                text: isBn
                  ? 'অর্ডার থেকে আয় (ডেলিভার্ড + সংশোধন)'
                  : 'Order Income (Delivered + Adjustments)',
              },
              { text: formatPdfCurrency(orderIncome), align: 'right' },
            ],
          },
          {
            cells: [
              { text: isBn ? 'ম্যানুয়াল আয়' : 'Manual Income' },
              { text: formatPdfCurrency(manualIncome), align: 'right' },
            ],
          },
        ],
        footerCells: [
          { text: isBn ? 'সর্বমোট ইনকাম' : 'Total Income', align: 'left' },
          { text: formatPdfCurrency(periodIncome), align: 'right', tone: 'teal' },
        ],
      },
      {
        title: isBn ? 'পার্টনারভিত্তিক হিসাব ও লাভের অংশ' : 'Partner Summary & Profit Share',
        columns: [
          { label: isBn ? 'পার্টনার' : 'Partner', align: 'left' },
          { label: isBn ? 'ইনভেস্টমেন্ট' : 'Invested', align: 'right' },
          { label: isBn ? 'স্পেন্ড' : 'Spend', align: 'right' },
          { label: isBn ? 'লাভের %' : 'Share %', align: 'right' },
          { label: isBn ? 'লাভের অংশ' : 'Profit Share', align: 'right' },
          { label: isBn ? 'গৃহীত বণ্টন' : 'Distributed', align: 'right' },
        ],
        emptyText: isBn ? 'কোনো পার্টনার যুক্ত করা হয়নি' : 'No partners recorded',
        rows: partnerRows.map((row) => ({
          cells: [
            {
              text: row.partner.name,
              subtext:
                row.partner.status === 'active'
                  ? isBn
                    ? 'সক্রিয়'
                    : 'Active'
                  : isBn
                    ? 'নিষ্ক্রিয়'
                    : 'Inactive',
              tone: 'bold',
            },
            { text: formatPdfCurrency(row.netInvested), align: 'right' },
            { text: formatPdfCurrency(row.periodSpent), align: 'right' },
            {
              text: isBn
                ? formatPercentBn(row.activeSharePercent)
                : `${row.activeSharePercent.toFixed(1)}%`,
              align: 'right',
            },
            {
              text: formatPdfCurrency(row.periodProfitShare),
              align: 'right',
              tone: row.periodProfitShare >= 0 ? 'teal' : 'danger',
            },
            { text: formatPdfCurrency(row.totalDistributedReceived), align: 'right' },
          ],
        })),
      },
    ],
  };
}

export function buildAccountingPeriodSummaryHtml(
  params: AccountingPeriodSummaryPrintParams
): string {
  return buildPremiumReportStandaloneHtml(buildAccountingSummaryReportConfig(params));
}

export function printAccountingPeriodSummary(
  params: AccountingPeriodSummaryPrintParams
): void {
  printPremiumReportDocument(buildAccountingSummaryReportConfig(params));
}

export interface AccountingMonthlyStatementPrintParams {
  storeName: string;
  settings?: SiteSettings;
  language?: PdfLanguage;
  range: AccountingPeriodRange;
  statement: AccountingMonthlyStatement;
}

function buildAccountingMonthlyReportConfig(
  params: AccountingMonthlyStatementPrintParams
): PremiumReportDocumentParams {
  const { storeName, settings, range, statement } = params;
  const lang: PdfLanguage = params.language === 'en' ? 'en' : 'bn';
  const isBn = lang === 'bn';

  return {
    settings,
    storeNameFallback: storeName,
    language: lang,
    documentTitle: isBn ? 'মাসিক আয়-ব্যয় স্টেটমেন্ট' : 'Monthly Income & Expense Statement',
    documentNumber: `STMT-${statement.fromYm}`,
    dateIso: new Date().toISOString(),
    infoSection: {
      leftTitle: isBn ? 'স্টেটমেন্ট সময়কাল' : 'Statement Period',
      leftPrimary: `${formatBanglaMonthShort(statement.fromYm)} – ${formatBanglaMonthShort(
        statement.toYm
      )}`,
      leftLines: [
        {
          label: isBn ? 'ফিল্টার' : 'Filter',
          value: range.labelBn,
        },
      ],
      rightTitle: isBn ? 'সমাপনী সারসংক্ষেপ' : 'Closing Summary',
      rightLines: [
        {
          label: isBn ? 'নিট ফলাফল' : 'Net Result',
          value: formatPdfCurrency(statement.totalNet, true),
          mono: true,
        },
        {
          label: isBn ? 'সমাপনী ব্যালেন্স' : 'Closing Balance',
          value: formatPdfCurrency(statement.closingBalance),
          mono: true,
        },
      ],
    },
    kpiCards: [
      {
        label: isBn ? 'মোট ইনকাম' : 'Total Income',
        value: formatPdfCurrency(statement.totalIncome),
        tone: 'teal',
      },
      {
        label: isBn ? 'মোট স্পেন্ড' : 'Total Spend',
        value: formatPdfCurrency(statement.totalSpend),
        tone: 'danger',
      },
      {
        label: isBn ? 'নিট ফলাফল' : 'Net Result',
        value: formatPdfCurrency(statement.totalNet, true),
        tone: statement.totalNet >= 0 ? 'teal' : 'danger',
      },
      {
        label: isBn ? 'সমাপনী ব্যালেন্স' : 'Closing Balance',
        value: formatPdfCurrency(statement.closingBalance),
        tone: 'neutral',
      },
    ],
    tables: [
      {
        columns: [
          { label: isBn ? 'মাস' : 'Month', align: 'left' },
          { label: isBn ? 'অর্ডার আয়' : 'Order Inc.', align: 'right' },
          { label: isBn ? 'ম্যানুয়াল আয়' : 'Manual Inc.', align: 'right' },
          { label: isBn ? 'মোট ইনকাম' : 'Total Inc.', align: 'right' },
          { label: isBn ? 'মোট স্পেন্ড' : 'Total Spend', align: 'right' },
          { label: isBn ? 'মাসিক নিট' : 'Monthly Net', align: 'right' },
          { label: isBn ? 'চলমান ব্যালেন্স' : 'Balance', align: 'right' },
        ],
        emptyText: isBn ? 'কোনো মাসিক লেনদেন পাওয়া যায়নি' : 'No monthly transactions found',
        rows: statement.rows.map((r) => ({
          cells: [
            { text: r.labelBn, tone: 'bold' },
            { text: formatPdfCurrency(r.orderIncome), align: 'right' },
            { text: formatPdfCurrency(r.manualIncome), align: 'right' },
            { text: formatPdfCurrency(r.totalIncome), align: 'right', tone: 'teal' },
            { text: formatPdfCurrency(r.spend), align: 'right', tone: 'danger' },
            {
              text: formatPdfCurrency(r.net, true),
              align: 'right',
              tone: r.net >= 0 ? 'teal' : 'danger',
            },
            {
              text: formatPdfCurrency(r.runningBalance),
              align: 'right',
              tone: r.runningBalance >= 0 ? 'bold' : 'danger',
            },
          ],
        })),
        footerCells: [
          { text: isBn ? 'সর্বমোট' : 'Total', align: 'left' },
          { text: formatPdfCurrency(statement.totalOrderIncome), align: 'right' },
          { text: formatPdfCurrency(statement.totalManualIncome), align: 'right' },
          { text: formatPdfCurrency(statement.totalIncome), align: 'right', tone: 'teal' },
          { text: formatPdfCurrency(statement.totalSpend), align: 'right', tone: 'danger' },
          {
            text: formatPdfCurrency(statement.totalNet, true),
            align: 'right',
            tone: statement.totalNet >= 0 ? 'teal' : 'danger',
          },
          { text: formatPdfCurrency(statement.closingBalance), align: 'right' },
        ],
      },
    ],
  };
}

export function buildAccountingMonthlyStatementHtml(
  params: AccountingMonthlyStatementPrintParams
): string {
  return buildPremiumReportStandaloneHtml(buildAccountingMonthlyReportConfig(params));
}

export function printAccountingMonthlyStatement(
  params: AccountingMonthlyStatementPrintParams
): void {
  printPremiumReportDocument(buildAccountingMonthlyReportConfig(params));
}
