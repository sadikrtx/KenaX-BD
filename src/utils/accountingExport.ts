import type {
  AccountingIncome,
  AccountingSpend,
} from '../types/index.ts';
import {
  formatBanglaDate,
  formatBanglaMonthShort,
  formatPercentBn,
  formatTakaBn,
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

// ============================================================================
// ACCOUNTING EXPORT & PRINT UTILITIES
// - Hidden-iframe safe printing (no window.open popup blockers, XSS HTML-escaped)
// - UTF-8 BOM CSV downloads with formula-injection neutralization
// ============================================================================

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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

function printHtmlViaHiddenIframe(html: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  };
  setTimeout(triggerPrint, 250);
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

export function printAccountingPeriodSummary(params: {
  storeName: string;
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
}): void {
  const {
    storeName,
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

  const partnerRowsHtml =
    partnerRows.length === 0
      ? `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:14px;">কোনো পার্টনার যুক্ত করা হয়নি</td></tr>`
      : partnerRows
          .map(
            (row) => `
          <tr>
            <td><strong>${escapeHtml(row.partner.name)}</strong><br/><span style="font-size:11px;color:#64748b;">${escapeHtml(row.partner.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়')}</span></td>
            <td style="text-align:right;">${escapeHtml(formatTakaBn(row.netInvested))}</td>
            <td style="text-align:right;">${escapeHtml(formatTakaBn(row.periodSpent))}</td>
            <td style="text-align:right;">${escapeHtml(formatPercentBn(row.activeSharePercent))}</td>
            <td style="text-align:right;font-weight:700;color:${row.periodProfitShare >= 0 ? '#0F766E' : '#BE123C'};">${escapeHtml(formatTakaBn(row.periodProfitShare))}</td>
            <td style="text-align:right;">${escapeHtml(formatTakaBn(row.totalDistributedReceived))}</td>
          </tr>
        `
          )
          .join('');

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <title>হিসাবখাতা সারসংক্ষেপ — ${escapeHtml(storeName)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: 'Hind Siliguri', 'Noto Sans Bengali', system-ui, -apple-system, sans-serif; color: #0f172a; margin: 24px; background: #fff; }
    .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0F766E; padding-bottom: 12px; margin-bottom: 20px; }
    .header h1 { margin: 0; font-size: 22px; color: #0F766E; }
    .meta { font-size: 12px; color: #475569; text-align: right; line-height: 1.5; }
    .kpi-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 22px; }
    .kpi { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; background: #FFF9EC; }
    .kpi-label { font-size: 11px; color: #475569; font-weight: 600; margin-bottom: 4px; }
    .kpi-val { font-size: 16px; font-weight: 800; color: #0f172a; }
    .section-title { font-size: 15px; font-weight: 700; color: #0f172a; margin: 18px 0 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { border: 1px solid #e2e8f0; padding: 8px 10px; }
    th { background: #f8fafc; text-align: left; font-weight: 700; color: #334155; }
    .footer { margin-top: 26px; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; padding-top: 10px; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${escapeHtml(storeName)} — হিসাবখাতা সারসংক্ষেপ</h1>
    </div>
    <div class="meta">
      <div>সময়কাল: <strong>${escapeHtml(range.labelBn)}</strong> (${escapeHtml(formatBanglaDate(range.from))} – ${escapeHtml(formatBanglaDate(range.to))})</div>
      <div>সক্রিয় লাভের নিয়ম: <strong>${escapeHtml(activeRuleName)}</strong></div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi"><div class="kpi-label">মোট ইনভেস্টমেন্ট</div><div class="kpi-val">${escapeHtml(formatTakaBn(totalInvestment))}</div></div>
    <div class="kpi"><div class="kpi-label">মোট ইনকাম</div><div class="kpi-val" style="color:#059669;">${escapeHtml(formatTakaBn(periodIncome))}</div></div>
    <div class="kpi"><div class="kpi-label">মোট স্পেন্ড</div><div class="kpi-val" style="color:#BE123C;">${escapeHtml(formatTakaBn(periodSpend))}</div></div>
    <div class="kpi"><div class="kpi-label">নেট লাভ / ক্ষতি</div><div class="kpi-val" style="color:${netProfit >= 0 ? '#0F766E' : '#BE123C'};">${escapeHtml(formatTakaBn(netProfit))}</div></div>
    <div class="kpi"><div class="kpi-label">ক্যাশ পজিশন</div><div class="kpi-val">${escapeHtml(formatTakaBn(cashPosition))}</div></div>
  </div>

  <div class="section-title">আয়ের বিভাজন</div>
  <table style="margin-bottom:18px;">
    <thead><tr><th>উৎস</th><th style="text-align:right;">পরিমাণ</th></tr></thead>
    <tbody>
      <tr><td>অর্ডার থেকে আয় (ডেলিভার্ড + সংশোধন)</td><td style="text-align:right;">${escapeHtml(formatTakaBn(orderIncome))}</td></tr>
      <tr><td>ম্যানুয়াল আয়</td><td style="text-align:right;">${escapeHtml(formatTakaBn(manualIncome))}</td></tr>
      <tr style="font-weight:700;background:#f8fafc;"><td>সর্বমোট ইনকাম</td><td style="text-align:right;">${escapeHtml(formatTakaBn(periodIncome))}</td></tr>
    </tbody>
  </table>

  <div class="section-title">পার্টনারভিত্তিক হিসাব ও লাভের অংশ</div>
  <table>
    <thead>
      <tr>
        <th>পার্টনার</th>
        <th style="text-align:right;">মোট ইনভেস্টমেন্ট</th>
        <th style="text-align:right;">সময়কালের স্পেন্ড</th>
        <th style="text-align:right;">লাভের %</th>
        <th style="text-align:right;">সম্ভাব্য লাভের অংশ</th>
        <th style="text-align:right;">গৃহীত বণ্টন</th>
      </tr>
    </thead>
    <tbody>${partnerRowsHtml}</tbody>
  </table>

  <div class="footer">
    <span>প্রস্তুতকৃত: ${escapeHtml(storeName)} হিসাবখাতা</span>
    <span>তারিখ: ${escapeHtml(formatBanglaDate(new Date().toISOString()))}</span>
  </div>
</body>
</html>`;

  printHtmlViaHiddenIframe(html);
}

export function printAccountingMonthlyStatement(params: {
  storeName: string;
  range: AccountingPeriodRange;
  statement: AccountingMonthlyStatement;
}): void {
  const { storeName, range, statement } = params;

  const rowsHtml =
    statement.rows.length === 0
      ? `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:14px;">কোনো মাসিক লেনদেন পাওয়া যায়নি</td></tr>`
      : statement.rows
          .map(
            (r) => `
          <tr>
            <td><strong>${escapeHtml(r.labelBn)}</strong></td>
            <td style="text-align:right;">${escapeHtml(formatTakaBn(r.orderIncome))}</td>
            <td style="text-align:right;">${escapeHtml(formatTakaBn(r.manualIncome))}</td>
            <td style="text-align:right;font-weight:700;color:#059669;">${escapeHtml(formatTakaBn(r.totalIncome))}</td>
            <td style="text-align:right;font-weight:700;color:#BE123C;">${escapeHtml(formatTakaBn(r.spend))}</td>
            <td style="text-align:right;font-weight:700;color:${r.net >= 0 ? '#0F766E' : '#BE123C'};">${escapeHtml(formatTakaBn(r.net, true))}</td>
            <td style="text-align:right;font-weight:800;color:${r.runningBalance >= 0 ? '#0f172a' : '#BE123C'};">${escapeHtml(formatTakaBn(r.runningBalance))}</td>
          </tr>
        `
          )
          .join('');

  const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <title>মাসিক স্টেটমেন্ট — ${escapeHtml(storeName)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: 'Hind Siliguri', 'Noto Sans Bengali', system-ui, -apple-system, sans-serif; color: #0f172a; margin: 24px; background: #fff; }
    .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0F766E; padding-bottom: 12px; margin-bottom: 20px; }
    .header h1 { margin: 0; font-size: 21px; color: #0F766E; }
    .meta { font-size: 12px; color: #475569; text-align: right; line-height: 1.5; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 20px; }
    .kpi { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; background: #FFF9EC; }
    .kpi-label { font-size: 11px; color: #475569; font-weight: 600; margin-bottom: 4px; }
    .kpi-val { font-size: 16px; font-weight: 800; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { border: 1px solid #e2e8f0; padding: 8px 10px; }
    th { background: #f8fafc; text-align: left; font-weight: 700; color: #334155; }
    tfoot td { background: #f8fafc; font-weight: 800; border-top: 2px solid #cbd5e1; }
    .footer { margin-top: 24px; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; padding-top: 10px; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${escapeHtml(storeName)} — মাসিক আয়-ব্যয় স্টেটমেন্ট</h1>
    </div>
    <div class="meta">
      <div>সময়কাল: <strong>${escapeHtml(formatBanglaMonthShort(statement.fromYm))} – ${escapeHtml(formatBanglaMonthShort(statement.toYm))}</strong></div>
      <div>ফিল্টার: ${escapeHtml(range.labelBn)}</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi"><div class="kpi-label">মোট ইনকাম</div><div class="kpi-val" style="color:#059669;">${escapeHtml(formatTakaBn(statement.totalIncome))}</div></div>
    <div class="kpi"><div class="kpi-label">মোট স্পেন্ড</div><div class="kpi-val" style="color:#BE123C;">${escapeHtml(formatTakaBn(statement.totalSpend))}</div></div>
    <div class="kpi"><div class="kpi-label">নিট ফলাফল</div><div class="kpi-val" style="color:${statement.totalNet >= 0 ? '#0F766E' : '#BE123C'};">${escapeHtml(formatTakaBn(statement.totalNet, true))}</div></div>
    <div class="kpi"><div class="kpi-label">সমাপনী ব্যালেন্স</div><div class="kpi-val">${escapeHtml(formatTakaBn(statement.closingBalance))}</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>মাস</th>
        <th style="text-align:right;">অর্ডার আয়</th>
        <th style="text-align:right;">ম্যানুয়াল আয়</th>
        <th style="text-align:right;">মোট ইনকাম</th>
        <th style="text-align:right;">মোট স্পেন্ড</th>
        <th style="text-align:right;">মাসিক নিট</th>
        <th style="text-align:right;">চলমান ব্যালেন্স</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td>সর্বমোট</td>
        <td style="text-align:right;">${escapeHtml(formatTakaBn(statement.totalOrderIncome))}</td>
        <td style="text-align:right;">${escapeHtml(formatTakaBn(statement.totalManualIncome))}</td>
        <td style="text-align:right;color:#059669;">${escapeHtml(formatTakaBn(statement.totalIncome))}</td>
        <td style="text-align:right;color:#BE123C;">${escapeHtml(formatTakaBn(statement.totalSpend))}</td>
        <td style="text-align:right;color:${statement.totalNet >= 0 ? '#0F766E' : '#BE123C'};">${escapeHtml(formatTakaBn(statement.totalNet, true))}</td>
        <td style="text-align:right;">${escapeHtml(formatTakaBn(statement.closingBalance))}</td>
      </tr>
    </tfoot>
  </table>

  <div class="footer">
    <span>প্রস্তুতকৃত: ${escapeHtml(storeName)} হিসাবখাতা</span>
    <span>তারিখ: ${escapeHtml(formatBanglaDate(new Date().toISOString()))}</span>
  </div>
</body>
</html>`;

  printHtmlViaHiddenIframe(html);
}
