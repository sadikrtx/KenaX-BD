import {
  formatDashboardNumber,
  formatDashboardTaka,
  toBanglaDigits,
} from './dashboardOverviewHelpers';
import { formatReportBnDateTime, ReportAnalyticsDataset } from './reportAnalyticsEngine';

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  fillColor: string,
  borderColor?: string
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
  }
  ctx.closePath();
  if (fillColor) {
    ctx.fillStyle = fillColor;
    ctx.fill();
  }
  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

async function loadImageSafe(srcList: string[]): Promise<HTMLImageElement | null> {
  for (const src of srcList) {
    if (!src) continue;
    const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
    if (loaded) return loaded;
  }
  return null;
}

function drawCurvedSealText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  angleStep: number,
  color: string
) {
  ctx.save();
  ctx.font = 'bold 10px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < text.length; i++) {
    const angle = startAngle + i * angleStep;
    ctx.save();
    ctx.translate(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
    ctx.rotate(angle + Math.PI / 2);
    ctx.fillText(text[i], 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function drawOfficialOrTestSeal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  storeName: string,
  hasTestData: boolean
) {
  ctx.save();
  const primary = hasTestData ? '#B46900' : '#0F766E';
  const secondary = hasTestData ? '#DC2626' : '#B46900';

  ctx.strokeStyle = primary;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 74, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, 69, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 52, 0, Math.PI * 2);
  ctx.stroke();

  const ringLabel = hasTestData ? '★ TEST DATA PREVIEW ★' : `★ ${storeName.toUpperCase().slice(0, 14)} OFFICIAL ★`;
  drawCurvedSealText(ctx, ringLabel, cx, cy, 60, -Math.PI * 0.84, 0.14, primary);

  ctx.textAlign = 'center';
  ctx.fillStyle = primary;
  ctx.font = '900 13px system-ui, -apple-system, sans-serif';
  ctx.fillText(storeName.slice(0, 18), cx, cy - 16);

  ctx.fillStyle = secondary;
  ctx.font = '900 15px system-ui, -apple-system, sans-serif';
  ctx.fillText(hasTestData ? 'TEST MODE' : 'প্রত্যয়িত', cx, cy + 8);

  ctx.fillStyle = primary;
  ctx.font = 'bold 9px system-ui, -apple-system, sans-serif';
  ctx.fillText(hasTestData ? 'অফিসিয়াল সিল প্রযোজ্য নয়' : 'অনুমোদিত স্টেটমেন্ট', cx, cy + 30);
  ctx.restore();
}

export async function downloadReportStatementPng(
  dataset: ReportAnalyticsDataset,
  datePreset: string
): Promise<void> {
  const canvas = document.createElement('canvas');
  const width = 1200;
  const height = 1680;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { statementMeta, summaryStrip, pnlReport, salesReport, courierReport } = dataset;
  const isTest = statementMeta.hasTestOrdersIncluded;
  const storeName = statementMeta.storeName || 'KenaX BD';

  const [logoImg, sealImg] = await Promise.all([
    loadImageSafe([statementMeta.storeLogo, '/kenax-logo.svg', '/kenax-logo.png']),
    isTest ? Promise.resolve(null) : loadImageSafe(['/kenax-seal.svg', '/kenax-seal.png']),
  ]);

  // Background
  ctx.fillStyle = '#FFF9EC';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#EAE0C8';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, width - 8, height - 8);

  // Header Banner
  const bannerColor = isTest ? '#92400E' : '#0F766E';
  drawRoundRect(ctx, 40, 40, width - 80, 210, 22, bannerColor);

  // Store Logo Box
  drawRoundRect(ctx, 65, 58, 86, 86, 14, '#FFFFFF', '#EAE0C8');
  if (logoImg) {
    try {
      ctx.drawImage(logoImg, 71, 64, 74, 74);
    } catch {
      ctx.fillStyle = '#0F766E';
      ctx.font = '900 22px system-ui, sans-serif';
      ctx.fillText(storeName.slice(0, 4).toUpperCase(), 78, 108);
    }
  } else {
    ctx.fillStyle = '#0F766E';
    ctx.font = '900 22px system-ui, sans-serif';
    ctx.fillText(storeName.slice(0, 4).toUpperCase(), 78, 108);
  }

  // Right Status Badge (TEST vs OFFICIAL)
  drawRoundRect(ctx, width - 310, 56, 240, 38, 10, isTest ? '#FEF3C7' : '#F2A007');
  ctx.fillStyle = isTest ? '#991B1B' : '#0F172A';
  ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    isTest ? 'TEST — পরীক্ষাধীন রিপোর্ট' : 'লাভ-ক্ষতি ও আর্থিক স্টেটমেন্ট',
    width - 292,
    80
  );

  drawRoundRect(ctx, width - 310, 104, 240, 34, 10, '#115E59');
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
  ctx.fillText(`সময়কাল: ${statementMeta.periodLabelBn}`, width - 292, 126);

  // Store Identity Header Text
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${storeName} — রিপোর্ট ও বিশ্লেষণ`, 170, 92);

  ctx.fillStyle = '#FDE68A';
  ctx.font = 'bold 15px system-ui, -apple-system, sans-serif';
  const contactLine = [statementMeta.storePhone, statementMeta.storeAddress]
    .filter(Boolean)
    .join(' · ');
  ctx.fillText(contactLine || `সময়কাল: ${statementMeta.periodLabelBn}`, 170, 124);

  const generatedLabel = formatReportBnDateTime(new Date(statementMeta.generatedAtIso));
  ctx.fillStyle = '#E6F4F1';
  ctx.font = '14px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `তৈরির তারিখ: ${generatedLabel}  |  টেস্ট ডেটা অন্তর্ভুক্ত: ${isTest ? 'হ্যাঁ' : 'না'}`,
    65,
    182
  );
  ctx.fillText(
    `সক্রিয় অর্ডার: ${formatDashboardNumber(summaryStrip.ordersCount, true)}টি  |  রেফারেন্স: ${statementMeta.refCode}`,
    65,
    212
  );

  // Subtle TEST watermark across canvas when test orders are included
  if (isTest) {
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-Math.PI / 6);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.08)';
    ctx.font = '900 130px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TEST DATA', 0, 0);
    ctx.restore();
  }

  // 1. Summary Strip Metrics
  let y = 285;
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.fillText('১. সারসংক্ষেপ (এক নজরে)', 40, y);
  y += 20;

  const summaryBoxes = [
    { label: 'মোট বিক্রয় (Gross)', val: formatDashboardTaka(summaryStrip.grossSales, true), color: '#0F766E' },
    { label: 'নিট বিক্রয় (পণ্য)', val: formatDashboardTaka(summaryStrip.netProductSales, true), color: '#0F172A' },
    { label: 'নিট লাভ', val: formatDashboardTaka(summaryStrip.netProfit, true), color: summaryStrip.netProfit >= 0 ? '#0F766E' : '#DC2626' },
    { label: 'মোট খরচ', val: formatDashboardTaka(summaryStrip.totalExpenses, true), color: '#B46900' },
  ];

  summaryBoxes.forEach((box, i) => {
    const bx = 40 + i * 285;
    drawRoundRect(ctx, bx, y, 265, 118, 16, '#FFFFFF', '#EAE0C8');
    ctx.fillStyle = '#64748B';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText(box.label, bx + 20, y + 36);
    ctx.fillStyle = box.color;
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.fillText(box.val, bx + 20, y + 84);
  });

  // 2. P&L Breakdown Table
  y += 160;
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.fillText('২. লাভ-ক্ষতি বিবরণী (P&L Statement)', 40, y);
  y += 20;

  const pnlBoxHeight = Math.max(360, pnlReport.rows.length * 42 + 40);
  drawRoundRect(ctx, 40, y, 1120, pnlBoxHeight, 18, '#FFFFFF', '#EAE0C8');

  pnlReport.rows.forEach((row, idx) => {
    const ry = y + 34 + idx * 42;
    const isTotal = row.operator === 'total' || row.operator === 'subtotal';
    if (isTotal) {
      drawRoundRect(ctx, 60, ry - 24, 1080, 34, 8, '#FFF9EC');
    }
    const prefix = row.operator === 'minus' ? '(−) ' : row.operator === 'plus' ? '(+) ' : row.operator === 'total' || row.operator === 'subtotal' ? '(=) ' : '';
    ctx.fillStyle = isTotal ? '#0F172A' : '#334155';
    ctx.font = `${isTotal ? 'bold' : 'normal'} 15px system-ui, sans-serif`;
    ctx.fillText(`${prefix}${row.labelBn}`, 76, ry);

    ctx.textAlign = 'right';
    ctx.fillStyle =
      row.operator === 'total'
        ? row.amount >= 0
          ? '#0F766E'
          : '#DC2626'
        : row.operator === 'minus'
        ? '#B46900'
        : '#0F172A';
    ctx.font = `bold 16px system-ui, sans-serif`;
    const marginText =
      row.marginPct !== undefined ? ` (${toBanglaDigits(row.marginPct)}%)` : '';
    ctx.fillText(`${formatDashboardTaka(row.amount, true)}${marginText}`, 1120, ry);
    ctx.textAlign = 'left';
  });

  // 3. Top Categories & Courier Snapshot
  y += pnlBoxHeight + 42;
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.fillText('৩. ক্যাটাগরি ও কুরিয়ার সারাংশ', 40, y);
  y += 20;

  drawRoundRect(ctx, 40, y, 540, 210, 18, '#FFFFFF', '#EAE0C8');
  ctx.fillStyle = '#0F766E';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('ক্যাটাগরি অনুযায়ী বিক্রয় (নিট অংশ)', 65, y + 36);
  if (salesReport.categoryBreakdown.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText('এই সময়ে কোনো ক্যাটাগরি বিক্রয় নেই', 65, y + 78);
  } else {
    salesReport.categoryBreakdown.slice(0, 4).forEach((cat, idx) => {
      ctx.fillStyle = '#334155';
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(
        `${toBanglaDigits(idx + 1)}. ${cat.name}: ${formatDashboardTaka(cat.revenue, true)} (${toBanglaDigits(cat.sharePct)}%)`,
        65,
        y + 72 + idx * 32
      );
    });
  }

  drawRoundRect(ctx, 620, y, 540, 210, 18, '#FFFFFF', '#EAE0C8');
  ctx.fillStyle = '#0F766E';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('কুরিয়ার ও সিওডি অবস্থা', 645, y + 36);
  if (courierReport.rows.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText('এই সময়ে কোনো কুরিয়ার পার্সেল নেই', 645, y + 78);
  } else {
    courierReport.rows.slice(0, 4).forEach((c, idx) => {
      ctx.fillStyle = '#334155';
      ctx.font = '14px system-ui, sans-serif';
      const rateStr =
        c.successRatePct !== null ? `${toBanglaDigits(c.successRatePct)}% সফল` : 'তথ্য অপেক্ষমাণ';
      ctx.fillText(
        `${c.courierName}: ${formatDashboardNumber(c.totalParcels, true)}টি (${rateStr}) · বাকি ${formatDashboardTaka(c.codPending, true)}`,
        645,
        y + 72 + idx * 32
      );
    });
  }

  // 4. Certification / Test Declaration Box
  y += 250;
  drawRoundRect(ctx, 40, y, 1120, 240, 20, '#FFFFFF', isTest ? '#F59E0B' : '#EAE0C8');

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText(
    isTest ? 'পরীক্ষাধীন স্টেটমেন্ট ঘোষণা (TEST)' : 'অফিসিয়াল স্টেটমেন্ট প্রত্যয়ন',
    70,
    y + 44
  );

  ctx.fillStyle = '#475569';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText(`স্টোর: ${storeName}`, 70, y + 78);
  ctx.fillText(`সময়কাল: ${statementMeta.periodLabelBn}`, 70, y + 104);
  ctx.fillText(`তৈরির তারিখ: ${generatedLabel}`, 70, y + 130);
  ctx.fillText(`টেস্ট ডেটা অন্তর্ভুক্ত: ${isTest ? 'হ্যাঁ' : 'না'}`, 70, y + 156);

  if (isTest) {
    drawRoundRect(ctx, 70, y + 178, 360, 40, 10, '#FEF2F2', '#DC2626');
    ctx.fillStyle = '#B91C1C';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText('TEST DATA INCLUDED — অফিসিয়াল হিসেবে গণ্য নয়', 86, y + 203);
  } else {
    drawRoundRect(ctx, 70, y + 178, 280, 40, 10, '#E6F4F1', '#0F766E');
    ctx.fillStyle = '#0F766E';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText('✓ প্রকৃত ডেটা থেকে প্রত্যয়িত', 86, y + 203);
  }

  const sealCenterX = 950;
  const sealCenterY = y + 96;
  if (!isTest && sealImg) {
    try {
      ctx.drawImage(sealImg, sealCenterX - 78, y + 14, 156, 156);
    } catch {
      drawOfficialOrTestSeal(ctx, sealCenterX, sealCenterY, storeName, false);
    }
  } else {
    drawOfficialOrTestSeal(ctx, sealCenterX, sealCenterY, storeName, isTest);
  }

  ctx.beginPath();
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.5;
  ctx.moveTo(sealCenterX - 85, y + 190);
  ctx.lineTo(sealCenterX + 85, y + 190);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText(isTest ? 'পরীক্ষামূলক প্রিভিউ' : 'অনুমোদিত স্বাক্ষর', sealCenterX, y + 212);
  ctx.textAlign = 'left';

  // Trigger download
  const imageURI = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = imageURI;
  const tag = isTest ? 'test' : 'official';
  link.download = `report_${tag}_${datePreset}_${new Date().toISOString().split('T')[0]}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
