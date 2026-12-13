import type {
  CodCollectionEntry,
  Order,
  Product,
  SiteSettings,
} from '../types/index.ts';
import type { OrderCodLedger } from './codCollectionEngine.ts';
import type { NormalizedAdvanceRecord } from './advancePaymentEngine.ts';
import { computeOrderFinancials, formatBanglaOrderDateTime } from './orderStatusMachine.ts';
import { formatDeduplicatedAddress } from './catalogueSanitizer.ts';
import { normalizeBDPhoneNumber } from './phoneUtils.ts';
import {
  embedDocumentImagesForOrders,
  fetchImageAsDataUri,
  isValidEmbeddedImageDataUri,
  makeEmbeddedOrderItemKey,
  resolveOrderItemImageCandidates,
  type EmbeddedDocumentImages,
} from './pdfImageEmbedder.ts';

// ============================================================================
// KenaX BD — Single Shared Smart Premium A4 PDF & Print Template Engine
// Used uniformly across ALL printable PDFs & receipts:
//   1. Order Invoice (Orders / Order Details / Batch / Dashboard)
//   2. Order Receipt (Order Details / Order Success)
//   3. COD Collection Receipt (Payments — COD আদায়)
//   4. Advance Payment Receipt (অগ্রিম পেমেন্ট)
//   5. Accounting & Financial Reports / Statements / Vouchers
// ============================================================================

export type PdfLanguage = 'bn' | 'en';

export interface PremiumStoreIdentity {
  displayName: string;
  logoUrl: string;
  address: string;
  phone: string;
  email: string;
}

export interface PdfMetaLine {
  label: string;
  value: string;
  mono?: boolean;
}

export interface PdfTableColumn {
  label: string;
  align?: 'left' | 'center' | 'right';
  width?: string;
}

export interface PdfTotalsRow {
  label: string;
  value: string;
  variant?: 'default' | 'discount' | 'grand' | 'advance' | 'due' | 'paid' | 'highlight_teal';
}

export interface PdfKpiCard {
  label: string;
  value: string;
  tone?: 'neutral' | 'teal' | 'marigold' | 'danger';
}

export interface PdfShellOptions {
  language: PdfLanguage;
  store: PremiumStoreIdentity;
  documentTitle: string;
  documentNumber?: string;
  dateText: string;
  statusPill?: {
    label: string;
    tone: 'paid' | 'due' | 'advance' | 'neutral' | 'danger';
  };
  isTestOrder?: boolean;
  compactHalf?: boolean;
  infoSection?: {
    leftTitle: string;
    leftPrimary?: string;
    leftLines: PdfMetaLine[];
    rightTitle: string;
    rightLines: PdfMetaLine[];
  };
  kpiCards?: PdfKpiCard[];
  bodyHtml: string;
  totalsRows?: PdfTotalsRow[];
  noteBox?: {
    label: string;
    text: string;
  };
  footerExtraLine?: string;
}

/**
 * Escapes HTML special characters safely to prevent broken markup or XSS.
 */
export function escapePdfHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Resolves the active site language cleanly ('bn' | 'en').
 */
export function resolvePdfLanguage(lang?: PdfLanguage): PdfLanguage {
  if (lang === 'bn' || lang === 'en') return lang;
  try {
    if (typeof window !== 'undefined') {
      const saved =
        localStorage.getItem('kenax_language') ||
        localStorage.getItem('reseller_dashboard_language');
      if (saved === 'en' || saved === 'bn') return saved;
    }
  } catch {}
  return 'bn';
}

/**
 * Formats every monetary amount strictly with comma separators:
 * e.g. 1260 -> "৳1,260", -500 -> "-৳500" (NEVER "৳1260").
 * Uses crisp tabular English digits with comma grouping for clean alignment.
 */
export function formatPdfCurrency(amount: number, showPlusSign: boolean = false): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const absFormatted = Math.abs(safe).toLocaleString('en-US');
  if (safe < 0) return `-৳${absFormatted}`;
  if (showPlusSign && safe > 0) return `+৳${absFormatted}`;
  return `৳${absFormatted}`;
}

/**
 * Formats integer quantities cleanly with comma grouping when >= 1,000.
 */
export function formatPdfInt(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  return safe.toLocaleString('en-US');
}

/**
 * Formats a date WITH weekday strictly in the active language:
 * BN: "বুধবার, ৩ ডিসেম্বর ২০২৬"
 * EN: "Wednesday, 3 December 2026"
 */
export function formatPdfDateWithWeekday(
  dateInput?: string | number | Date,
  lang: PdfLanguage = 'bn',
  includeTime: boolean = false
): string {
  const dt = !dateInput
    ? new Date()
    : dateInput instanceof Date
      ? dateInput
      : new Date(dateInput);

  if (Number.isNaN(dt.getTime())) {
    return String(dateInput || '');
  }

  if (lang === 'en') {
    const weekday = dt.toLocaleDateString('en-GB', {
      timeZone: 'Asia/Dhaka',
      weekday: 'long',
    });
    const day = dt.toLocaleDateString('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: 'numeric',
    });
    const month = dt.toLocaleDateString('en-GB', {
      timeZone: 'Asia/Dhaka',
      month: 'long',
    });
    const year = dt.toLocaleDateString('en-GB', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
    });
    const datePart = `${weekday}, ${day} ${month} ${year}`;
    if (!includeTime) return datePart;
    const timePart = dt.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
    });
    return `${datePart}, ${timePart}`;
  }

  return formatBanglaOrderDateTime(dt.toISOString(), true, {
    includeWeekday: true,
    includeTime,
  });
}

/**
 * Resolves a safe renderable image URL (http/https, data:image/, or root-relative /).
 * Resolves cached `media://` entries from localStorage if available; returns '' if invalid or unresolved
 * so the caller leaves the image slot clean without broken image icons or placeholder boxes.
 */
export function resolveSafePdfImageUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('media://')) {
    const mediaId = trimmed.replace('media://productImageMedia/', '').replace('media://', '');
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const cached = window.localStorage.getItem(`kenax_img_media_${mediaId}`);
        if (cached && (cached.startsWith('data:image/') || cached.startsWith('http'))) {
          return cached;
        }
      }
    } catch {}
    return '';
  }

  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }

  return '';
}

/**
 * Extracts live Store Profile identity strictly from SiteSettings.
 * If embeddedImages is supplied, uses the pre-embedded base64 logo data URI so
 * print/PDF rendering never shows a broken logo icon.
 */
export function getPremiumStoreIdentity(
  settings?: SiteSettings,
  embeddedImages?: EmbeddedDocumentImages
): PremiumStoreIdentity {
  const displayName = String(
    settings?.siteNameEn || settings?.siteName || settings?.siteNameBn || 'KenaX BD'
  ).trim();
  let logoUrl = resolveSafePdfImageUrl(settings?.customLogo);
  if (embeddedImages) {
    logoUrl =
      embeddedImages.logoDataUri && isValidEmbeddedImageDataUri(embeddedImages.logoDataUri)
        ? embeddedImages.logoDataUri
        : '';
  }
  const address = String(settings?.address || settings?.experienceCenterAddress || '').trim();
  const phone = String(
    settings?.phone ||
      settings?.helplines?.find((h) => h && h.trim()) ||
      settings?.whatsappNumber ||
      ''
  ).trim();
  const email = String(
    settings?.email || settings?.officialEmails?.find((e) => e && e.trim()) || ''
  ).trim();

  return {
    displayName: displayName || 'KenaX BD',
    logoUrl,
    address,
    phone,
    email,
  };
}

/**
 * Extracts deduplicated 1-line customer address so district/upazila never repeat.
 */
function getOrderCustomerDetails(order: Order): {
  name: string;
  phone: string;
  address: string;
} {
  const name = String(order.deliveryName || order.customerName || '').trim();
  const rawPhone = String(
    order.deliveryMobile ||
      order.deliveryPhone ||
      order.customerMobile ||
      order.customerPhone ||
      order.phone ||
      order.mobile ||
      ''
  ).trim();
  const phone = rawPhone ? normalizeBDPhoneNumber(rawPhone) || rawPhone : '';

  const baseAddr =
    typeof order.deliveryAddress === 'object' && order.deliveryAddress !== null
      ? String((order.deliveryAddress as { fullAddress?: string }).fullAddress || '').trim()
      : String(
          order.fullAddress ||
            order.shippingAddress ||
            order.deliveryAddress ||
            order.address ||
            ''
        ).trim();

  const address = formatDeduplicatedAddress([
    baseAddr,
    order.houseRoad,
    order.area,
    order.upazila,
    order.district,
    order.division,
  ]);

  return { name, phone, address };
}

/**
 * Formats payment method label while keeping brand names (COD, bKash, Nagad, Rocket) crisp.
 */
function formatOrderPaymentMethod(order: Order, lang: PdfLanguage): string {
  const raw = String(order.paymentMethod || '').trim();
  if (!raw) {
    if (order.paymentOptionType === 'cod') {
      return lang === 'bn' ? 'ক্যাশ অন ডেলিভারি (COD)' : 'Cash on Delivery (COD)';
    }
    return '';
  }
  const lower = raw.toLowerCase();
  if (lower === 'cod' || lower === 'cash on delivery') {
    return lang === 'bn' ? 'ক্যাশ অন ডেলিভারি (COD)' : 'Cash on Delivery (COD)';
  }
  if (lower === 'bkash') return 'bKash';
  if (lower === 'nagad') return 'Nagad';
  if (lower === 'rocket') return 'Rocket';
  if (lower === 'upay') return 'Upay';
  if (lower === 'delivery charge only') {
    return lang === 'bn' ? 'ডেলিভারি চার্জ অগ্রিম' : 'Delivery Charge Advance';
  }
  return raw;
}

/**
 * Formats an order item's variant cleanly without duplicating attributes.
 */
function formatPdfItemVariant(
  item: NonNullable<Order['items']>[number],
  lang: PdfLanguage
): string {
  const parts: string[] = [];
  if (item.selectedColor) {
    parts.push(`${lang === 'bn' ? 'রঙ' : 'Color'}: ${item.selectedColor}`);
  }
  if (item.selectedSize) {
    parts.push(`${lang === 'bn' ? 'সাইজ' : 'Size'}: ${item.selectedSize}`);
  }
  const extraVariant =
    item.selectedVariation ?? (item as { selectedVariant?: unknown }).selectedVariant;
  if (extraVariant && typeof extraVariant === 'object') {
    const label =
      (extraVariant as { label?: string; name?: string }).label ||
      (extraVariant as { name?: string }).name ||
      '';
    if (label && !parts.some((p) => p.includes(label))) {
      parts.push(label);
    }
  } else if (typeof extraVariant === 'string' && extraVariant.trim()) {
    if (!parts.some((p) => p.includes(extraVariant))) {
      parts.push(extraVariant.trim());
    }
  }
  if (parts.length === 0 && item.variant) {
    parts.push(String(item.variant).trim());
  }
  return parts.filter(Boolean).join(', ');
}

/**
 * Clean fixed-square KenaX BD brand mark placeholder used when a product photo
 * is missing or genuinely cannot be loaded — never shows a broken-image icon.
 */
export function renderKenaxThumbPlaceholderHtml(): string {
  return `<div class="kx-pdf-thumb-placeholder" aria-label="KenaX BD" title="KenaX BD"><svg viewBox="0 0 40 40" width="24" height="24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect x="2" y="2" width="36" height="36" rx="9" fill="#0F766E" fill-opacity="0.10" stroke="#0F766E" stroke-opacity="0.28" stroke-width="1.5"/><path d="M11 13V27M11 20L17.8 13M14.2 16.8L18.5 27" stroke="#0F766E" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M22 13L29.5 27M29.5 13L22 27" stroke="#F2A007" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`;
}

/**
 * Resolves the safest displayable thumbnail for an order item, preferring
 * pre-embedded base64 data URIs when available, else candidate URLs (variant first).
 */
function resolveOrderItemThumbSrc(
  order: Order,
  item: NonNullable<Order['items']>[number],
  itemIndex: number,
  products?: Product[],
  embeddedImages?: EmbeddedDocumentImages
): string {
  const key = makeEmbeddedOrderItemKey(order.id, itemIndex);
  const candidates = resolveOrderItemImageCandidates(item, products);

  if (embeddedImages) {
    const byKey = embeddedImages.itemImages[key];
    if (byKey && isValidEmbeddedImageDataUri(byKey)) return byKey;
    for (const candidate of candidates) {
      const byCandidate = embeddedImages.itemImages[candidate];
      if (byCandidate && isValidEmbeddedImageDataUri(byCandidate)) return byCandidate;
      if (isValidEmbeddedImageDataUri(candidate)) return candidate;
    }
    // Embedded map was built asynchronously and none of the candidates could load
    return '';
  }

  for (const candidate of candidates) {
    const safe = resolveSafePdfImageUrl(candidate);
    if (safe) return safe;
  }
  return '';
}

/**
 * Renders the standard 6-column order items table:
 * BN: ছবি | পণ্য | ভ্যারিয়েন্ট | পরিমাণ | একক দাম | মোট
 * EN: Image | Product | Variant | Qty | Unit Price | Total
 */
function renderOrderItemsTableHtml(
  order: Order,
  lang: PdfLanguage,
  products?: Product[],
  embeddedImages?: EmbeddedDocumentImages
): string {
  const isBn = lang === 'bn';
  const items = Array.isArray(order.items) ? order.items : [];

  const rowsHtml = items
    .map((item, idx) => {
      const qty = Math.max(1, Number(item.quantity || 1));
      const unitPrice = Math.max(0, Number(item.price || 0));
      const lineTotal = unitPrice * qty;
      const variantText = formatPdfItemVariant(item, lang);
      const productName = String(item.productName || item.name || '').trim();

      const resolvedImg = resolveOrderItemThumbSrc(order, item, idx, products, embeddedImages);

      const imgCellHtml = resolvedImg
        ? `<img src="${escapePdfHtml(resolvedImg)}" alt="${escapePdfHtml(productName)}" class="kx-pdf-thumb" referrerpolicy="no-referrer" />`
        : renderKenaxThumbPlaceholderHtml();

      return `
        <tr>
          <td class="kx-pdf-td-img">${imgCellHtml}</td>
          <td class="kx-pdf-td-prod">
            <div class="kx-pdf-prod-name">${escapePdfHtml(productName)}</div>
            ${item.sku ? `<div class="kx-pdf-prod-sku">SKU: ${escapePdfHtml(item.sku)}</div>` : ''}
          </td>
          <td class="kx-pdf-td-var">${variantText ? escapePdfHtml(variantText) : ''}</td>
          <td class="kx-pdf-td-qty">${formatPdfInt(qty)}</td>
          <td class="kx-pdf-td-num">${formatPdfCurrency(unitPrice)}</td>
          <td class="kx-pdf-td-num kx-pdf-td-strong">${formatPdfCurrency(lineTotal)}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <table class="kx-pdf-table">
      <thead>
        <tr>
          <th class="kx-pdf-th-img">${isBn ? 'ছবি' : 'Image'}</th>
          <th>${isBn ? 'পণ্য' : 'Product'}</th>
          <th>${isBn ? 'ভ্যারিয়েন্ট' : 'Variant'}</th>
          <th class="kx-pdf-th-qty">${isBn ? 'পরিমাণ' : 'Qty'}</th>
          <th class="kx-pdf-th-num">${isBn ? 'একক দাম' : 'Unit Price'}</th>
          <th class="kx-pdf-th-num">${isBn ? 'মোট' : 'Total'}</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

// ============================================================================
// SHARED PREMIUM A4 SHELL (HEADER + TITLE ROW + INFO BOX + BODY + TOTALS + FOOTER)
// ============================================================================
export function renderPremiumPdfShell(options: PdfShellOptions): string {
  const {
    language,
    store,
    documentTitle,
    documentNumber,
    dateText,
    statusPill,
    isTestOrder,
    compactHalf,
    infoSection,
    kpiCards,
    bodyHtml,
    totalsRows,
    noteBox,
    footerExtraLine,
  } = options;

  const isBn = language === 'bn';
  const contactParts = [store.address, store.phone, store.email].filter(Boolean);
  const contactLineHtml = contactParts.length
    ? `<div class="kx-pdf-store-contact">${contactParts.map((part) => escapePdfHtml(part)).join(' &nbsp;|&nbsp; ')}</div>`
    : '';

  const headerHtml = store.logoUrl
    ? `
      <header class="kx-pdf-header">
        <div class="kx-pdf-header-left">
          <img src="${escapePdfHtml(store.logoUrl)}" alt="${escapePdfHtml(store.displayName)}" class="kx-pdf-logo" referrerpolicy="no-referrer" />
        </div>
        <div class="kx-pdf-header-right">
          <div class="kx-pdf-store-name">${escapePdfHtml(store.displayName)}</div>
          ${contactLineHtml}
        </div>
      </header>
    `
    : `
      <header class="kx-pdf-header">
        <div class="kx-pdf-header-left">
          <div class="kx-pdf-store-name kx-pdf-store-name-hero">${escapePdfHtml(store.displayName)}</div>
        </div>
        <div class="kx-pdf-header-right">
          ${contactLineHtml}
        </div>
      </header>
    `;

  const statusPillHtml = statusPill
    ? `<span class="kx-pdf-pill kx-pdf-pill-${statusPill.tone}">${escapePdfHtml(statusPill.label)}</span>`
    : '';

  const titleRowHtml = `
    <section class="kx-pdf-title-row">
      <div class="kx-pdf-title-left">
        <h1 class="kx-pdf-doc-title">${escapePdfHtml(documentTitle)}</h1>
        ${isTestOrder ? '<span class="kx-pdf-test-badge">TEST</span>' : ''}
      </div>
      <div class="kx-pdf-meta-box">
        ${
          documentNumber
            ? `<div class="kx-pdf-meta-docno">${escapePdfHtml(documentNumber)}</div>`
            : ''
        }
        ${dateText ? `<div class="kx-pdf-meta-date">${escapePdfHtml(dateText)}</div>` : ''}
        ${statusPillHtml ? `<div class="kx-pdf-meta-pill-wrap">${statusPillHtml}</div>` : ''}
      </div>
    </section>
  `;

  let infoSectionHtml = '';
  if (infoSection) {
    const leftLinesHtml = infoSection.leftLines
      .filter((line) => line.value.trim().length > 0)
      .map(
        (line) =>
          `<div class="kx-pdf-info-line">${
            line.label ? `<span class="kx-pdf-info-lbl">${escapePdfHtml(line.label)}:</span> ` : ''
          }<span class="${line.mono ? 'kx-pdf-mono' : ''}">${escapePdfHtml(line.value)}</span></div>`
      )
      .join('');

    const rightLinesHtml = infoSection.rightLines
      .filter((line) => line.value.trim().length > 0)
      .map(
        (line) =>
          `<div class="kx-pdf-info-kv"><span class="kx-pdf-info-lbl">${escapePdfHtml(line.label)}</span><span class="kx-pdf-info-val ${
            line.mono ? 'kx-pdf-mono' : ''
          }">${escapePdfHtml(line.value)}</span></div>`
      )
      .join('');

    infoSectionHtml = `
      <section class="kx-pdf-info-grid">
        <div class="kx-pdf-info-col">
          <div class="kx-pdf-info-heading">${escapePdfHtml(infoSection.leftTitle)}</div>
          ${
            infoSection.leftPrimary
              ? `<div class="kx-pdf-info-primary">${escapePdfHtml(infoSection.leftPrimary)}</div>`
              : ''
          }
          ${leftLinesHtml}
        </div>
        <div class="kx-pdf-info-col kx-pdf-info-col-right">
          <div class="kx-pdf-info-heading">${escapePdfHtml(infoSection.rightTitle)}</div>
          ${rightLinesHtml}
        </div>
      </section>
    `;
  }

  let kpiGridHtml = '';
  if (kpiCards && kpiCards.length > 0) {
    const cols = Math.min(kpiCards.length, 4);
    kpiGridHtml = `
      <section class="kx-pdf-kpi-grid" style="grid-template-columns: repeat(${cols}, minmax(0, 1fr));">
        ${kpiCards
          .map(
            (kpi) => `
          <div class="kx-pdf-kpi-card kx-pdf-kpi-${kpi.tone || 'neutral'}">
            <div class="kx-pdf-kpi-label">${escapePdfHtml(kpi.label)}</div>
            <div class="kx-pdf-kpi-val">${escapePdfHtml(kpi.value)}</div>
          </div>
        `
          )
          .join('')}
      </section>
    `;
  }

  let totalsHtml = '';
  if (totalsRows && totalsRows.length > 0) {
    const trs = totalsRows
      .map((row) => {
        const variantClass = row.variant ? `kx-pdf-trow-${row.variant}` : '';
        return `
          <tr class="kx-pdf-trow ${variantClass}">
            <td class="kx-pdf-tlabel">${escapePdfHtml(row.label)}</td>
            <td class="kx-pdf-tval">${escapePdfHtml(row.value)}</td>
          </tr>
        `;
      })
      .join('');

    totalsHtml = `
      <section class="kx-pdf-totals-wrap">
        <div class="kx-pdf-totals-left">
          ${
            noteBox && noteBox.text.trim()
              ? `<div class="kx-pdf-note-box">
                  <div class="kx-pdf-note-label">${escapePdfHtml(noteBox.label)}</div>
                  <div class="kx-pdf-note-text">${escapePdfHtml(noteBox.text)}</div>
                </div>`
              : ''
          }
        </div>
        <div class="kx-pdf-totals-box">
          <table class="kx-pdf-totals-table">
            <tbody>
              ${trs}
            </tbody>
          </table>
        </div>
      </section>
    `;
  } else if (noteBox && noteBox.text.trim()) {
    totalsHtml = `
      <section class="kx-pdf-note-standalone">
        <div class="kx-pdf-note-box">
          <div class="kx-pdf-note-label">${escapePdfHtml(noteBox.label)}</div>
          <div class="kx-pdf-note-text">${escapePdfHtml(noteBox.text)}</div>
        </div>
      </section>
    `;
  }

  const thankYouLine = isBn
    ? `ধন্যবাদ! ${store.displayName}-তে কেনাকাটার জন্য।`
    : `Thank you for shopping with ${store.displayName}.`;
  const helpPhoneLine = store.phone
    ? isBn
      ? `যেকোনো প্রয়োজনে কল করুন: ${store.phone}`
      : `For any assistance, call: ${store.phone}`
    : '';

  return `
    <article class="kx-pdf-doc ${compactHalf ? 'kx-pdf-compact-half' : ''} ${
      isTestOrder ? 'kx-pdf-is-test' : ''
    }">
      ${isTestOrder ? '<div class="kx-pdf-test-watermark" aria-hidden="true">TEST</div>' : ''}
      ${headerHtml}
      <div class="kx-pdf-brand-rule" aria-hidden="true">
        <div class="kx-pdf-rule-teal"></div>
        <div class="kx-pdf-rule-marigold"></div>
      </div>
      ${titleRowHtml}
      ${infoSectionHtml}
      ${kpiGridHtml}
      <section class="kx-pdf-body">
        ${bodyHtml}
      </section>
      ${totalsHtml}
      <footer class="kx-pdf-footer">
        <div class="kx-pdf-footer-thanks">${escapePdfHtml(thankYouLine)}</div>
        ${helpPhoneLine ? `<div class="kx-pdf-footer-phone">${escapePdfHtml(helpPhoneLine)}</div>` : ''}
        ${
          footerExtraLine
            ? `<div class="kx-pdf-footer-extra">${escapePdfHtml(footerExtraLine)}</div>`
            : ''
        }
      </footer>
    </article>
  `;
}

// ============================================================================
// SHARED PREMIUM A4 CSS (100% Consistent across Screen Preview & PDF Print)
// ============================================================================
export function getPremiumPdfCss(options?: { compactHalf?: boolean }): string {
  const pageMargin = options?.compactHalf ? '7mm' : '40px';
  return `
    @page {
      size: A4 portrait;
      margin: ${pageMargin};
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-family: 'Hind Siliguri', 'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-size: 9.5px;
        color: #6B7280;
      }
    }

    .kx-pdf-doc, .kx-pdf-doc * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    .kx-pdf-doc {
      position: relative;
      width: 100%;
      max-width: 794px;
      margin: 0 auto;
      padding: 40px;
      background: #FFFFFF;
      color: #1F2937;
      font-family: 'Hind Siliguri', 'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px;
      line-height: 1.5;
      border: 1px solid #E5E7EB;
      border-radius: 10px;
      overflow: hidden;
    }

    .kx-pdf-mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-variant-numeric: tabular-nums;
    }

    /* TEST Order Watermark & Badge */
    .kx-pdf-test-watermark {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-24deg);
      font-size: 74px;
      font-weight: 900;
      letter-spacing: 12px;
      color: rgba(185, 28, 28, 0.07);
      pointer-events: none;
      z-index: 1;
      user-select: none;
    }
    .kx-pdf-test-badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 9px;
      border-radius: 6px;
      border: 1.5px solid #B91C1C;
      background: #FEF2F2;
      color: #B91C1C;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1px;
      text-transform: uppercase;
    }

    /* 1. HEADER */
    .kx-pdf-header {
      position: relative;
      z-index: 2;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 20px;
      padding-bottom: 14px;
    }
    .kx-pdf-header-left {
      display: flex;
      align-items: center;
      flex-shrink: 0;
    }
    .kx-pdf-logo {
      max-height: 48px;
      max-width: 175px;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
    }
    .kx-pdf-header-right {
      text-align: right;
      min-width: 0;
    }
    .kx-pdf-store-name {
      font-size: 21px;
      font-weight: 800;
      color: #0F766E;
      line-height: 1.18;
      letter-spacing: -0.01em;
    }
    .kx-pdf-store-name-hero {
      font-size: 25px;
    }
    .kx-pdf-store-contact {
      margin-top: 4px;
      font-size: 11.5px;
      color: #6B7280;
      line-height: 1.4;
      word-break: break-word;
    }

    /* Brand double divider: 3px Deep Teal + 1px Marigold */
    .kx-pdf-brand-rule {
      position: relative;
      z-index: 2;
      margin-bottom: 20px;
    }
    .kx-pdf-rule-teal {
      height: 3px;
      background: #0F766E;
      border-radius: 2px;
    }
    .kx-pdf-rule-marigold {
      height: 1px;
      background: #F2A007;
      margin-top: 2px;
    }

    /* 2. TITLE ROW */
    .kx-pdf-title-row {
      position: relative;
      z-index: 2;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-bottom: 18px;
    }
    .kx-pdf-title-left {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      padding-top: 2px;
    }
    .kx-pdf-doc-title {
      margin: 0;
      font-size: 23px;
      font-weight: 800;
      color: #1F2937;
      line-height: 1.2;
      letter-spacing: -0.01em;
    }
    .kx-pdf-meta-box {
      min-width: 210px;
      padding: 10px 14px;
      border: 1px solid #E5E7EB;
      border-radius: 10px;
      background: #FFFFFF;
      text-align: right;
      flex-shrink: 0;
    }
    .kx-pdf-meta-docno {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 13.5px;
      font-weight: 800;
      color: #0F766E;
      letter-spacing: 0.02em;
    }
    .kx-pdf-meta-date {
      margin-top: 3px;
      font-size: 11.5px;
      color: #6B7280;
    }
    .kx-pdf-meta-pill-wrap {
      margin-top: 6px;
    }
    .kx-pdf-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 3px 11px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      line-height: 1.25;
      letter-spacing: 0.01em;
    }
    .kx-pdf-pill-paid {
      background: #0F766E;
      color: #FFFFFF;
    }
    .kx-pdf-pill-advance {
      background: #E6F4F1;
      color: #0F766E;
      border: 1px solid #99D5CC;
    }
    .kx-pdf-pill-due {
      background: #F2A007;
      color: #1F2937;
    }
    .kx-pdf-pill-neutral {
      background: #F3F4F6;
      color: #374151;
    }
    .kx-pdf-pill-danger {
      background: #FEE2E2;
      color: #B91C1C;
    }

    /* 3. 2-COLUMN INFO SECTION (Warm Ivory #FFF9EC) */
    .kx-pdf-info-grid {
      position: relative;
      z-index: 2;
      display: grid;
      grid-template-columns: 1.12fr 1fr;
      gap: 20px;
      padding: 16px 20px;
      margin-bottom: 20px;
      background: #FFF9EC;
      border: 1px solid #F2E5C7;
      border-radius: 12px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kx-pdf-info-col {
      min-width: 0;
    }
    .kx-pdf-info-col-right {
      border-left: 1px solid #EBDDBB;
      padding-left: 18px;
    }
    .kx-pdf-info-heading {
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #0F766E;
      margin-bottom: 7px;
    }
    .kx-pdf-info-primary {
      font-size: 14.5px;
      font-weight: 800;
      color: #1F2937;
      margin-bottom: 4px;
      line-height: 1.3;
    }
    .kx-pdf-info-line {
      font-size: 12.2px;
      color: #1F2937;
      margin-top: 3px;
      line-height: 1.45;
      word-break: break-word;
    }
    .kx-pdf-info-kv {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 10px;
      font-size: 12px;
      padding: 2.5px 0;
    }
    .kx-pdf-info-lbl {
      color: #6B7280;
      font-weight: 600;
      flex-shrink: 0;
    }
    .kx-pdf-info-val {
      color: #1F2937;
      font-weight: 700;
      text-align: right;
      word-break: break-word;
    }

    /* Optional KPI Grid for Accounting / Financial Reports */
    .kx-pdf-kpi-grid {
      position: relative;
      z-index: 2;
      display: grid;
      gap: 10px;
      margin-bottom: 18px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kx-pdf-kpi-card {
      padding: 12px 14px;
      border-radius: 10px;
      background: #FFF9EC;
      border: 1px solid #F2E5C7;
    }
    .kx-pdf-kpi-label {
      font-size: 11px;
      font-weight: 700;
      color: #6B7280;
      margin-bottom: 4px;
    }
    .kx-pdf-kpi-val {
      font-size: 15.5px;
      font-weight: 800;
      color: #1F2937;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .kx-pdf-kpi-teal .kx-pdf-kpi-val { color: #0F766E; }
    .kx-pdf-kpi-marigold .kx-pdf-kpi-val { color: #B45309; }
    .kx-pdf-kpi-danger .kx-pdf-kpi-val { color: #B91C1C; }

    /* 4. ITEMS / DATA TABLE */
    .kx-pdf-body {
      position: relative;
      z-index: 2;
    }
    .kx-pdf-section-title {
      font-size: 13.5px;
      font-weight: 800;
      color: #0F766E;
      margin: 18px 0 8px 0;
      padding-bottom: 4px;
      border-bottom: 1px solid #E5E7EB;
    }
    .kx-pdf-section-title:first-child {
      margin-top: 0;
    }
    .kx-pdf-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 16px;
      font-size: 12.2px;
    }
    .kx-pdf-table thead {
      display: table-header-group;
    }
    .kx-pdf-table tfoot {
      display: table-footer-group;
    }
    .kx-pdf-table tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kx-pdf-table th {
      background: #0F766E;
      color: #FFFFFF;
      font-weight: 700;
      font-size: 11.5px;
      padding: 10px 10px;
      text-align: left;
      white-space: nowrap;
    }
    .kx-pdf-table th:first-child {
      border-top-left-radius: 8px;
    }
    .kx-pdf-table th:last-child {
      border-top-right-radius: 8px;
    }
    .kx-pdf-table td {
      padding: 10px 10px;
      border-bottom: 1px solid #E5E7EB;
      color: #1F2937;
      vertical-align: middle;
    }
    .kx-pdf-table tbody tr:nth-child(even) {
      background: #FFFDF7;
    }
    .kx-pdf-table tfoot td {
      background: #FFF9EC;
      font-weight: 800;
      border-top: 1.5px solid #0F766E;
      border-bottom: 1.5px solid #0F766E;
      color: #1F2937;
    }
    .kx-pdf-th-img, .kx-pdf-td-img {
      width: 62px;
      text-align: center;
      padding-left: 8px !important;
      padding-right: 6px !important;
    }
    .kx-pdf-thumb {
      width: 48px;
      height: 48px;
      border-radius: 8px;
      object-fit: cover;
      border: 1px solid #E5E7EB;
      display: block;
      margin: 0 auto;
      background: #FFFFFF;
    }
    .kx-pdf-thumb-placeholder {
      width: 48px;
      height: 48px;
      border-radius: 8px;
      border: 1px solid #EBDDBB;
      background: #FFF9EC;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto;
      flex-shrink: 0;
    }
    .kx-pdf-thumb-placeholder svg {
      width: 26px;
      height: 26px;
      display: block;
    }
    .kx-pdf-prod-name {
      font-weight: 700;
      color: #1F2937;
      line-height: 1.35;
    }
    .kx-pdf-prod-sku {
      margin-top: 2px;
      font-size: 10.5px;
      color: #6B7280;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .kx-pdf-td-var {
      color: #6B7280;
      font-size: 11.5px;
      max-width: 145px;
      word-break: break-word;
    }
    .kx-pdf-th-qty, .kx-pdf-td-qty {
      width: 64px;
      text-align: center !important;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .kx-pdf-th-num, .kx-pdf-td-num {
      width: 104px;
      text-align: right !important;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .kx-pdf-td-strong {
      font-weight: 700;
      color: #1F2937;
    }
    .kx-pdf-text-teal { color: #0F766E !important; font-weight: 700; }
    .kx-pdf-text-danger { color: #B91C1C !important; font-weight: 700; }
    .kx-pdf-text-muted { color: #6B7280 !important; font-size: 11px; }

    /* 5. TOTALS BOX (Right-aligned below table) */
    .kx-pdf-totals-wrap {
      position: relative;
      z-index: 2;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 20px;
      margin-top: 6px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kx-pdf-totals-left {
      flex: 1;
      min-width: 0;
    }
    .kx-pdf-note-box {
      padding: 11px 14px;
      border-radius: 10px;
      background: #FFF9EC;
      border: 1px solid #F2E5C7;
      font-size: 11.8px;
    }
    .kx-pdf-note-label {
      font-size: 11px;
      font-weight: 800;
      color: #0F766E;
      margin-bottom: 3px;
    }
    .kx-pdf-note-text {
      color: #1F2937;
      line-height: 1.45;
    }
    .kx-pdf-note-standalone {
      margin-top: 8px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kx-pdf-totals-box {
      width: 305px;
      flex-shrink: 0;
      margin-left: auto;
      padding: 12px 16px;
      border: 1px solid #E5E7EB;
      border-radius: 12px;
      background: #FFFFFF;
    }
    .kx-pdf-totals-table {
      width: 100%;
      border-collapse: collapse;
    }
    .kx-pdf-trow td {
      padding: 5px 0;
      font-size: 12.5px;
      color: #1F2937;
    }
    .kx-pdf-tlabel {
      color: #6B7280;
      font-weight: 600;
      padding-right: 12px !important;
    }
    .kx-pdf-tval {
      text-align: right;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .kx-pdf-trow-discount .kx-pdf-tlabel,
    .kx-pdf-trow-discount .kx-pdf-tval {
      color: #0F766E;
    }
    .kx-pdf-trow-grand td {
      border-top: 2px solid #0F766E;
      padding-top: 9px;
      padding-bottom: 6px;
      font-size: 15.5px;
      font-weight: 800;
      color: #0F766E;
    }
    .kx-pdf-trow-grand .kx-pdf-tlabel {
      color: #0F766E;
      font-weight: 800;
    }
    .kx-pdf-trow-highlight_teal td {
      padding-top: 8px;
      padding-bottom: 7px;
      border-top: 1.5px solid #0F766E;
      font-size: 14.5px;
      font-weight: 800;
      color: #0F766E;
    }
    .kx-pdf-trow-highlight_teal .kx-pdf-tlabel {
      color: #0F766E;
      font-weight: 800;
    }
    .kx-pdf-trow-advance .kx-pdf-tlabel,
    .kx-pdf-trow-advance .kx-pdf-tval {
      color: #0F766E;
      font-weight: 700;
    }
    .kx-pdf-trow-due td {
      border-top: 1.5px solid #F2A007;
      padding-top: 8px;
      padding-bottom: 4px;
      font-size: 14.5px;
      font-weight: 800;
      color: #B45309;
    }
    .kx-pdf-trow-due .kx-pdf-tlabel {
      color: #B45309;
      font-weight: 800;
    }
    .kx-pdf-trow-paid td {
      border-top: 1px solid #E5E7EB;
      padding-top: 7px;
      font-size: 13.5px;
      font-weight: 800;
      color: #0F766E;
    }
    .kx-pdf-trow-paid .kx-pdf-tlabel {
      color: #0F766E;
      font-weight: 800;
    }

    /* 6. FOOTER */
    .kx-pdf-footer {
      position: relative;
      z-index: 2;
      margin-top: 26px;
      padding-top: 14px;
      border-top: 1px solid #E5E7EB;
      text-align: center;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kx-pdf-footer-thanks {
      font-size: 12.2px;
      font-weight: 700;
      color: #1F2937;
    }
    .kx-pdf-footer-phone {
      margin-top: 3px;
      font-size: 11px;
      color: #6B7280;
    }
    .kx-pdf-footer-extra {
      margin-top: 3px;
      font-size: 10.5px;
      color: #6B7280;
    }

    /* Compact Half-A4 Variant (2 invoices per A4 sheet) */
    .kx-pdf-compact-half {
      padding: 16px 20px;
      font-size: 11px;
      border-radius: 6px;
    }
    .kx-pdf-compact-half .kx-pdf-header { padding-bottom: 8px; }
    .kx-pdf-compact-half .kx-pdf-logo { max-height: 30px; max-width: 120px; }
    .kx-pdf-compact-half .kx-pdf-store-name { font-size: 15px; }
    .kx-pdf-compact-half .kx-pdf-store-contact { font-size: 9.8px; margin-top: 2px; }
    .kx-pdf-compact-half .kx-pdf-brand-rule { margin-bottom: 10px; }
    .kx-pdf-compact-half .kx-pdf-title-row { margin-bottom: 10px; }
    .kx-pdf-compact-half .kx-pdf-doc-title { font-size: 16px; }
    .kx-pdf-compact-half .kx-pdf-meta-box { padding: 6px 10px; min-width: 165px; }
    .kx-pdf-compact-half .kx-pdf-meta-docno { font-size: 11.5px; }
    .kx-pdf-compact-half .kx-pdf-meta-date { font-size: 9.8px; }
    .kx-pdf-compact-half .kx-pdf-info-grid { padding: 9px 12px; gap: 12px; margin-bottom: 10px; }
    .kx-pdf-compact-half .kx-pdf-info-primary { font-size: 12px; }
    .kx-pdf-compact-half .kx-pdf-info-line,
    .kx-pdf-compact-half .kx-pdf-info-kv { font-size: 10.2px; }
    .kx-pdf-compact-half .kx-pdf-table { margin-bottom: 8px; font-size: 10.4px; }
    .kx-pdf-compact-half .kx-pdf-table th { padding: 6px 7px; font-size: 9.8px; }
    .kx-pdf-compact-half .kx-pdf-table td { padding: 5.5px 7px; }
    .kx-pdf-compact-half .kx-pdf-thumb,
    .kx-pdf-compact-half .kx-pdf-thumb-placeholder { width: 32px; height: 32px; border-radius: 5px; }
    .kx-pdf-compact-half .kx-pdf-thumb-placeholder svg { width: 18px; height: 18px; }
    .kx-pdf-compact-half .kx-pdf-th-img,
    .kx-pdf-compact-half .kx-pdf-td-img { width: 42px; }
    .kx-pdf-compact-half .kx-pdf-totals-box { width: 240px; padding: 8px 11px; }
    .kx-pdf-compact-half .kx-pdf-trow td { padding: 2.5px 0; font-size: 10.5px; }
    .kx-pdf-compact-half .kx-pdf-trow-grand td { font-size: 12.5px; padding-top: 5px; }
    .kx-pdf-compact-half .kx-pdf-trow-due td { font-size: 12px; padding-top: 5px; }
    .kx-pdf-compact-half .kx-pdf-footer { margin-top: 10px; padding-top: 7px; }
    .kx-pdf-compact-half .kx-pdf-footer-thanks { font-size: 10.2px; }
    .kx-pdf-compact-half .kx-pdf-footer-phone { font-size: 9.5px; }

    /* Responsive mobile screen preview ONLY — never affects A4 PDF print output */
    @media screen and (max-width: 600px) {
      .kx-pdf-doc {
        padding: 18px 14px;
      }
      .kx-pdf-header,
      .kx-pdf-title-row,
      .kx-pdf-totals-wrap {
        flex-direction: column;
        align-items: stretch;
      }
      .kx-pdf-header-right,
      .kx-pdf-meta-box {
        text-align: left;
      }
      .kx-pdf-info-grid {
        grid-template-columns: 1fr;
        padding: 12px 14px;
      }
      .kx-pdf-info-col-right {
        border-left: none;
        border-top: 1px solid #EBDDBB;
        padding-left: 0;
        padding-top: 10px;
      }
      .kx-pdf-totals-box {
        width: 100%;
      }
      .kx-pdf-kpi-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
      }
    }

    /* Clean A4 PDF / Print Output (Desktop & Mobile alike) */
    @media print {
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #FFFFFF !important;
        width: 100% !important;
      }
      .kx-pdf-doc {
        max-width: none !important;
        width: 100% !important;
        padding: 0 !important;
        border: none !important;
        border-radius: 0 !important;
        box-shadow: none !important;
        overflow: visible !important;
      }
      .kx-pdf-compact-half {
        border: 1px solid #E5E7EB !important;
        padding: 12px 16px !important;
        height: 134mm;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }
    }
  `;
}

// ============================================================================
// STANDALONE DOCUMENT WRAPPER + SANDBOX-SAFE PRINT EXECUTOR
// ============================================================================
export function wrapPremiumStandaloneHtml(
  innerHtml: string,
  title: string,
  language: PdfLanguage = 'bn',
  options?: { compactHalf?: boolean; extraCss?: string }
): string {
  const css = getPremiumPdfCss({ compactHalf: options?.compactHalf });
  return `<!DOCTYPE html>
<html lang="${language === 'en' ? 'en' : 'bn'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapePdfHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    html, body {
      margin: 0;
      padding: 0;
      background: #FFFFFF;
      color: #1F2937;
      font-family: 'Hind Siliguri', 'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    }
    ${css}
    ${options?.extraCss || ''}
  </style>
</head>
<body>
  ${innerHtml}
</body>
</html>`;
}

/**
 * Waits cleanly for web fonts & product/logo images inside a hidden print iframe,
 * then opens the browser Print / Save-as-PDF dialog without window.open or alerts.
 */
export function printHtmlInHiddenIframe(html: string, documentTitle?: string): void {
  if (typeof document === 'undefined') return;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const frameWin = iframe.contentWindow;
  const frameDoc = frameWin?.document;
  if (!frameWin || !frameDoc) {
    document.body.removeChild(iframe);
    return;
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  const prevTitle = document.title;
  if (documentTitle) {
    document.title = documentTitle;
  }

  let printed = false;
  const cleanup = () => {
    if (documentTitle) document.title = prevTitle;
    window.setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1200);
  };

  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      frameWin.focus();
      frameWin.print();
    } finally {
      cleanup();
    }
  };

  const waitForResources = async () => {
    try {
      const fontsReady =
        frameDoc.fonts && frameDoc.fonts.ready
          ? frameDoc.fonts.ready.catch(() => undefined)
          : Promise.resolve();

      const imgs = Array.from(frameDoc.querySelectorAll('img'));
      const imgPromises = imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise<void>((resolve) => {
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
        });
      });

      await Promise.race([
        Promise.all([fontsReady, ...imgPromises]),
        new Promise<void>((resolve) => window.setTimeout(resolve, 2600)),
      ]);

      // Safety net: replace any broken <img> inside the print frame so no broken-image icon can ever print
      const postImgs = Array.from(frameDoc.querySelectorAll('img'));
      for (const img of postImgs) {
        if (!img.complete || img.naturalWidth === 0) {
          if (img.classList.contains('kx-pdf-thumb')) {
            const wrapper = frameDoc.createElement('div');
            wrapper.innerHTML = renderKenaxThumbPlaceholderHtml();
            if (wrapper.firstElementChild) {
              img.replaceWith(wrapper.firstElementChild);
            }
          } else {
            img.style.display = 'none';
          }
        }
      }
    } catch {}
    // Brief layout settle tick before invoking print dialog
    window.setTimeout(triggerPrint, 120);
  };

  void waitForResources();
}

// ============================================================================
// DOCUMENT 1 & 2: ORDER INVOICE & ORDER RECEIPT (A4 & HALF-A4)
// ============================================================================
export function renderPremiumOrderDocumentUnit(params: {
  order: Order;
  kind: 'invoice' | 'receipt';
  settings?: SiteSettings;
  products?: Product[];
  language?: PdfLanguage;
  compactHalf?: boolean;
  embeddedImages?: EmbeddedDocumentImages;
}): string {
  const { order, kind, settings, products, compactHalf, embeddedImages } = params;
  const lang = resolvePdfLanguage(params.language);
  const isBn = lang === 'bn';
  const store = getPremiumStoreIdentity(settings, embeddedImages);
  const fin = computeOrderFinancials(order);
  const customer = getOrderCustomerDetails(order);
  const dateText = formatPdfDateWithWeekday(order.createdAt, lang, false);
  const paymentMethod = formatOrderPaymentMethod(order, lang);
  const courierName = String(order.courierName || '').trim();
  const trackingNumber = String(order.trackingNumber || order.consignmentId || '').trim();
  const isPaidFull = fin.dueAmount <= 0;
  const isCodOrder =
    order.paymentOptionType === 'cod' ||
    String(order.paymentMethod || '').toLowerCase().includes('cod') ||
    String(order.paymentMethod || '').toLowerCase().includes('cash');

  const documentTitle =
    kind === 'receipt'
      ? isBn
        ? 'রসিদ'
        : 'Receipt'
      : isBn
        ? 'ইনভয়েস'
        : 'Invoice';

  let statusPill: PdfShellOptions['statusPill'];
  if (isPaidFull) {
    statusPill = { label: isBn ? 'পরিশোধিত' : 'Paid', tone: 'paid' };
  } else if (fin.paidAmount > 0 && fin.dueAmount > 0) {
    statusPill = {
      label: isBn ? 'অগ্রিম পরিশোধিত · বাকি আছে' : 'Advance Paid · Due',
      tone: 'advance',
    };
  } else if (isCodOrder) {
    statusPill = { label: isBn ? 'COD · বাকি আছে' : 'COD · Due', tone: 'due' };
  } else {
    statusPill = { label: isBn ? 'বাকি আছে' : 'Due', tone: 'due' };
  }

  const leftLines: PdfMetaLine[] = [];
  if (customer.phone) {
    leftLines.push({ label: isBn ? 'ফোন' : 'Phone', value: customer.phone, mono: true });
  }
  if (customer.address) {
    leftLines.push({ label: isBn ? 'ঠিকানা' : 'Address', value: customer.address });
  }

  const rightLines: PdfMetaLine[] = [
    { label: isBn ? 'অর্ডার আইডি' : 'Order ID', value: order.id, mono: true },
    { label: isBn ? 'অর্ডারের তারিখ' : 'Order Date', value: dateText },
  ];
  if (paymentMethod) {
    rightLines.push({ label: isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method', value: paymentMethod });
  }
  if (courierName) {
    rightLines.push({ label: isBn ? 'কুরিয়ার' : 'Courier', value: courierName });
  }
  if (trackingNumber) {
    rightLines.push({ label: isBn ? 'ট্র্যাকিং আইডি' : 'Tracking ID', value: trackingNumber, mono: true });
  }
  if (order.paymentTransactionId) {
    rightLines.push({
      label: 'TrxID',
      value: String(order.paymentTransactionId).trim(),
      mono: true,
    });
  }

  const totalsRows: PdfTotalsRow[] = [
    {
      label: isBn ? 'সাবটোটাল' : 'Subtotal',
      value: formatPdfCurrency(fin.subtotal),
    },
    {
      label: isBn ? 'ডেলিভারি চার্জ' : 'Delivery Charge',
      value: formatPdfCurrency(fin.deliveryCharge),
    },
  ];

  if (fin.discount > 0) {
    totalsRows.push({
      label: isBn ? 'ডিসকাউন্ট' : 'Discount',
      value: `-${formatPdfCurrency(fin.discount)}`,
      variant: 'discount',
    });
  }

  totalsRows.push({
    label: isBn ? 'সর্বমোট' : 'Grand Total',
    value: formatPdfCurrency(fin.totalAmount),
    variant: 'grand',
  });

  if (fin.paidAmount > 0) {
    totalsRows.push({
      label: isBn ? 'অগ্রিম পরিশোধ' : 'Advance Paid',
      value: formatPdfCurrency(fin.paidAmount),
      variant: 'advance',
    });
    if (fin.dueAmount > 0) {
      totalsRows.push({
        label: isBn ? 'বাকি' : 'Due',
        value: formatPdfCurrency(fin.dueAmount),
        variant: 'due',
      });
    } else {
      totalsRows.push({
        label: isBn ? 'বাকি' : 'Due',
        value: formatPdfCurrency(0),
        variant: 'paid',
      });
    }
  } else if (kind === 'receipt' && fin.dueAmount > 0) {
    totalsRows.push({
      label: isBn ? 'ডেলিভারিতে বাকি' : 'Due on Delivery',
      value: formatPdfCurrency(fin.dueAmount),
      variant: 'due',
    });
  }

  const bodyHtml = renderOrderItemsTableHtml(order, lang, products, embeddedImages);

  return renderPremiumPdfShell({
    language: lang,
    store,
    documentTitle,
    documentNumber: order.id,
    dateText,
    statusPill,
    isTestOrder: Boolean(order.isTestOrder),
    compactHalf,
    infoSection: {
      leftTitle: isBn ? 'কাস্টমার' : 'Customer',
      leftPrimary: customer.name || undefined,
      leftLines,
      rightTitle: isBn ? 'অর্ডারের তথ্য' : 'Order Info',
      rightLines,
    },
    bodyHtml,
    totalsRows,
  });
}

export function buildOrderInvoiceStandaloneHtml(params: {
  order: Order;
  settings?: SiteSettings;
  products?: Product[];
  language?: PdfLanguage;
  embeddedImages?: EmbeddedDocumentImages;
}): string {
  const lang = resolvePdfLanguage(params.language);
  const inner = renderPremiumOrderDocumentUnit({
    ...params,
    kind: 'invoice',
    language: lang,
  });
  return wrapPremiumStandaloneHtml(inner, `KenaX-Invoice-${params.order.id}`, lang);
}

export function buildOrderReceiptStandaloneHtml(params: {
  order: Order;
  settings?: SiteSettings;
  products?: Product[];
  language?: PdfLanguage;
  embeddedImages?: EmbeddedDocumentImages;
}): string {
  const lang = resolvePdfLanguage(params.language);
  const inner = renderPremiumOrderDocumentUnit({
    ...params,
    kind: 'receipt',
    language: lang,
  });
  return wrapPremiumStandaloneHtml(inner, `KenaX-Receipt-${params.order.id}`, lang);
}

export async function printPremiumOrderInvoice(params: {
  order: Order;
  settings?: SiteSettings;
  products?: Product[];
  language?: PdfLanguage;
  embeddedImages?: EmbeddedDocumentImages;
}): Promise<void> {
  const embeddedImages =
    params.embeddedImages ||
    (await embedDocumentImagesForOrders([params.order], params.products, params.settings));
  const html = buildOrderInvoiceStandaloneHtml({ ...params, embeddedImages });
  printHtmlInHiddenIframe(html, `KenaX-Invoice-${params.order.id}`);
}

export async function printPremiumOrderReceipt(params: {
  order: Order;
  settings?: SiteSettings;
  products?: Product[];
  language?: PdfLanguage;
  embeddedImages?: EmbeddedDocumentImages;
}): Promise<void> {
  const embeddedImages =
    params.embeddedImages ||
    (await embedDocumentImagesForOrders([params.order], params.products, params.settings));
  const html = buildOrderReceiptStandaloneHtml({ ...params, embeddedImages });
  printHtmlInHiddenIframe(html, `KenaX-Receipt-${params.order.id}`);
}

// ============================================================================
// DOCUMENT 3: COD COLLECTION RECEIPT (Payment / COD আদায় Tab)
// ============================================================================
export interface CodCollectionReceiptParams {
  order: Order;
  ledger: OrderCodLedger;
  entry?: CodCollectionEntry | null;
  settings?: SiteSettings;
  products?: Product[];
  language?: PdfLanguage;
  embeddedImages?: EmbeddedDocumentImages;
}

export function buildCodCollectionReceiptHtml(params: CodCollectionReceiptParams): string {
  const { order, ledger, entry, settings, products, embeddedImages } = params;
  const lang = resolvePdfLanguage(params.language);
  const isBn = lang === 'bn';
  const store = getPremiumStoreIdentity(settings, embeddedImages);
  const customer = getOrderCustomerDetails(order);

  // Sort active collect entries chronologically ascending so "previously collected" is always exact
  const activeCollectEntries = (ledger.entries || [])
    .filter((e) => e.type === 'collect' && !ledger.reversedEntryIds.has(e.id))
    .slice()
    .sort((a, b) => {
      const ta = Date.parse(a.collectedAt || '') || 0;
      const tb = Date.parse(b.collectedAt || '') || 0;
      return ta - tb;
    });
  const targetEntry = entry || activeCollectEntries[activeCollectEntries.length - 1] || null;

  const thisCollectionAmount = targetEntry
    ? Math.max(0, Number(targetEntry.amount || 0))
    : Math.max(0, Number(ledger.collectedAmount || 0));

  // Previously collected strictly before this entry
  let previouslyCollected = 0;
  if (targetEntry) {
    const idx = activeCollectEntries.findIndex((e) => e.id === targetEntry.id);
    if (idx > 0) {
      previouslyCollected = activeCollectEntries
        .slice(0, idx)
        .reduce((sum, e) => sum + Math.max(0, Number(e.amount || 0)), 0);
    } else if (idx === -1) {
      previouslyCollected = Math.max(0, ledger.collectedAmount - thisCollectionAmount);
    }
  }

  const remainingDue = targetEntry
    ? Math.max(0, ledger.collectableTotal - previouslyCollected - thisCollectionAmount)
    : Math.max(0, ledger.remainingAmount);

  const isPartial = remainingDue > 0 && thisCollectionAmount > 0;
  const isPaidFull = remainingDue <= 0;
  const collectionDateIso = targetEntry?.collectedAt || order.updatedAt || order.createdAt;
  const dateText = formatPdfDateWithWeekday(collectionDateIso, lang, false);
  const orderDateText = formatPdfDateWithWeekday(order.createdAt, lang, false);
  const docNo = targetEntry?.id
    ? `${order.id} · ${targetEntry.id.slice(-6).toUpperCase()}`
    : order.id;

  const courierName = String(
    order.courierName ||
      (ledger.courier?.courierDisplayBn && ledger.courier.courierDisplayBn !== 'নির্ধারিত নয়'
        ? ledger.courier.courierDisplayBn
        : '')
  ).trim();

  const leftLines: PdfMetaLine[] = [];
  if (customer.phone) {
    leftLines.push({ label: isBn ? 'ফোন' : 'Phone', value: customer.phone, mono: true });
  }
  if (customer.address) {
    leftLines.push({ label: isBn ? 'ঠিকানা' : 'Address', value: customer.address });
  }

  const rightLines: PdfMetaLine[] = [
    { label: isBn ? 'অর্ডার আইডি' : 'Order ID', value: order.id, mono: true },
    { label: isBn ? 'অর্ডারের তারিখ' : 'Order Date', value: orderDateText },
    {
      label: isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method',
      value: isBn ? 'ক্যাশ অন ডেলিভারি (COD)' : 'Cash on Delivery (COD)',
    },
  ];
  if (courierName) {
    rightLines.push({ label: isBn ? 'কুরিয়ার' : 'Courier', value: courierName });
  }
  if (targetEntry?.staffName) {
    rightLines.push({
      label: isBn ? 'আদায়কারী' : 'Collected By',
      value: targetEntry.staffName,
    });
  }
  if (targetEntry?.batchId) {
    rightLines.push({
      label: isBn ? 'ব্যাচ আইডি' : 'Batch ID',
      value: targetEntry.batchId,
      mono: true,
    });
  }

  const totalsRows: PdfTotalsRow[] = [
    {
      label: isBn ? 'মোট আদায়যোগ্য (COD)' : 'Total Collectable (COD)',
      value: formatPdfCurrency(ledger.collectableTotal),
    },
    {
      label: isBn ? 'আদায়ের পরিমাণ' : 'Collection Amount',
      value: formatPdfCurrency(thisCollectionAmount),
      variant: 'highlight_teal',
    },
  ];

  if (previouslyCollected > 0) {
    totalsRows.push({
      label: isBn ? 'আগে আদায় হয়েছে' : 'Previously Collected',
      value: formatPdfCurrency(previouslyCollected),
      variant: 'advance',
    });
  }

  totalsRows.push({
    label: isBn ? 'বাকি' : 'Remaining Due',
    value: formatPdfCurrency(remainingDue),
    variant: remainingDue > 0 ? 'due' : 'paid',
  });

  const partialReasonText = String(targetEntry?.reason || '').trim();
  const noteBox =
    isPartial && partialReasonText
      ? {
          label: isBn ? 'আংশিক আদায়ের কারণ' : 'Partial Collection Reason',
          text: partialReasonText,
        }
      : partialReasonText
        ? {
            label: isBn ? 'আদায়ের নোট' : 'Collection Note',
            text: partialReasonText,
          }
        : undefined;

  const bodyHtml = renderOrderItemsTableHtml(order, lang, products, embeddedImages);

  const innerHtml = renderPremiumPdfShell({
    language: lang,
    store,
    documentTitle: isBn ? 'COD আদায় রসিদ' : 'COD Collection Receipt',
    documentNumber: docNo,
    dateText,
    statusPill: isPaidFull
      ? { label: isBn ? 'পরিশোধিত' : 'Paid', tone: 'paid' }
      : { label: isBn ? 'বাকি আছে' : 'Due', tone: 'due' },
    isTestOrder: Boolean(order.isTestOrder),
    infoSection: {
      leftTitle: isBn ? 'কাস্টমার' : 'Customer',
      leftPrimary: customer.name || undefined,
      leftLines,
      rightTitle: isBn ? 'আদায়ের তথ্য' : 'Collection Info',
      rightLines,
    },
    bodyHtml,
    totalsRows,
    noteBox,
  });

  return wrapPremiumStandaloneHtml(innerHtml, `KenaX-COD-Receipt-${order.id}`, lang);
}

export async function printCodCollectionReceipt(params: CodCollectionReceiptParams): Promise<void> {
  const embeddedImages =
    params.embeddedImages ||
    (await embedDocumentImagesForOrders([params.order], params.products, params.settings));
  const html = buildCodCollectionReceiptHtml({ ...params, embeddedImages });
  printHtmlInHiddenIframe(html, `KenaX-COD-Receipt-${params.order.id}`);
}

// ============================================================================
// DOCUMENT 4: ADVANCE PAYMENT RECEIPT (অগ্রিম পেমেন্ট Tab)
// ============================================================================
export interface AdvancePaymentReceiptParams {
  record: NormalizedAdvanceRecord;
  settings?: SiteSettings;
  products?: Product[];
  language?: PdfLanguage;
  embeddedImages?: EmbeddedDocumentImages;
}

function formatAdvanceGatewayDisplay(gateway: string, lang: PdfLanguage): string {
  const lower = String(gateway || '').toLowerCase();
  if (lower === 'bkash') return 'bKash';
  if (lower === 'nagad') return 'Nagad';
  if (lower === 'rocket') return 'Rocket';
  if (lower === 'upay') return 'Upay';
  if (lower === 'bank') return lang === 'bn' ? 'ব্যাংক ট্রান্সফার' : 'Bank Transfer';
  if (lower === 'cash') return lang === 'bn' ? 'নগদ (ক্যাশ)' : 'Cash';
  return gateway || '';
}

export function buildAdvancePaymentReceiptHtml(params: AdvancePaymentReceiptParams): string {
  const { record, settings, products, embeddedImages } = params;
  const order = record.order;
  const lang = resolvePdfLanguage(params.language);
  const isBn = lang === 'bn';
  const store = getPremiumStoreIdentity(settings, embeddedImages);
  const fin = computeOrderFinancials(order);
  const customer = getOrderCustomerDetails(order);

  const advanceDateIso = record.entry.verifiedAt || record.entry.recordedAt || order.createdAt;
  const dateText = formatPdfDateWithWeekday(advanceDateIso, lang, false);
  const orderDateText = formatPdfDateWithWeekday(order.createdAt, lang, false);
  const gatewayLabel = formatAdvanceGatewayDisplay(record.gateway, lang);
  const courierName = String(order.courierName || '').trim();
  const isRefunded = record.displayStatus === 'refunded';
  const isCancelled = record.displayStatus === 'cancelled';
  const remainingDue = isRefunded || isCancelled ? fin.totalAmount : Math.max(0, record.linkedCodDue);

  let statusPill: PdfShellOptions['statusPill'];
  if (isRefunded) {
    statusPill = { label: isBn ? 'ফেরত দেওয়া হয়েছে' : 'Refunded', tone: 'neutral' };
  } else if (isCancelled) {
    statusPill = { label: isBn ? 'বাতিল' : 'Cancelled', tone: 'danger' };
  } else if (remainingDue <= 0) {
    statusPill = { label: isBn ? 'পরিশোধিত' : 'Paid', tone: 'paid' };
  } else {
    statusPill = { label: isBn ? 'বাকি আছে' : 'Due', tone: 'due' };
  }

  const leftLines: PdfMetaLine[] = [];
  if (customer.phone) {
    leftLines.push({ label: isBn ? 'ফোন' : 'Phone', value: customer.phone, mono: true });
  }
  if (customer.address) {
    leftLines.push({ label: isBn ? 'ঠিকানা' : 'Address', value: customer.address });
  }

  const rightLines: PdfMetaLine[] = [
    { label: isBn ? 'অর্ডার আইডি' : 'Order ID', value: order.id, mono: true },
    { label: isBn ? 'অর্ডারের তারিখ' : 'Order Date', value: orderDateText },
  ];
  if (gatewayLabel) {
    rightLines.push({ label: isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method', value: gatewayLabel });
  }
  if (record.senderNumber) {
    rightLines.push({
      label: isBn ? 'প্রেরক নম্বর' : 'Sender Number',
      value: record.senderNumber,
      mono: true,
    });
  }
  if (record.transactionId) {
    rightLines.push({ label: 'TrxID', value: record.transactionId, mono: true });
  }
  if (courierName) {
    rightLines.push({ label: isBn ? 'কুরিয়ার' : 'Courier', value: courierName });
  }

  const totalsRows: PdfTotalsRow[] = [
    {
      label: isBn ? 'সাবটোটাল' : 'Subtotal',
      value: formatPdfCurrency(fin.subtotal),
    },
    {
      label: isBn ? 'ডেলিভারি চার্জ' : 'Delivery Charge',
      value: formatPdfCurrency(fin.deliveryCharge),
    },
  ];

  if (fin.discount > 0) {
    totalsRows.push({
      label: isBn ? 'ডিসকাউন্ট' : 'Discount',
      value: `-${formatPdfCurrency(fin.discount)}`,
      variant: 'discount',
    });
  }

  totalsRows.push({
    label: isBn ? 'সর্বমোট' : 'Grand Total',
    value: formatPdfCurrency(fin.totalAmount),
    variant: 'grand',
  });

  totalsRows.push({
    label: isBn ? 'অগ্রিম পরিশোধ' : 'Advance Paid',
    value: formatPdfCurrency(record.amount),
    variant: 'advance',
  });

  totalsRows.push({
    label: isBn ? 'বাকি' : 'Due',
    value: formatPdfCurrency(remainingDue),
    variant: remainingDue > 0 ? 'due' : 'paid',
  });

  const entryWithReasons = record.entry as {
    note?: string;
    refundReason?: string;
    cancelReason?: string;
  };
  const noteText = String(
    entryWithReasons.note || entryWithReasons.refundReason || entryWithReasons.cancelReason || ''
  ).trim();
  const noteBox = noteText
    ? {
        label: isBn ? 'নোট' : 'Note',
        text: noteText,
      }
    : undefined;

  const docNo = record.entry.id
    ? `${order.id} · ${record.entry.id.slice(-6).toUpperCase()}`
    : order.id;

  const bodyHtml = renderOrderItemsTableHtml(order, lang, products, embeddedImages);

  const innerHtml = renderPremiumPdfShell({
    language: lang,
    store,
    documentTitle: isBn ? 'অগ্রিম পেমেন্ট রসিদ' : 'Advance Payment Receipt',
    documentNumber: docNo,
    dateText,
    statusPill,
    isTestOrder: Boolean(order.isTestOrder),
    infoSection: {
      leftTitle: isBn ? 'কাস্টমার' : 'Customer',
      leftPrimary: customer.name || undefined,
      leftLines,
      rightTitle: isBn ? 'অগ্রিম তথ্য' : 'Advance Info',
      rightLines,
    },
    bodyHtml,
    totalsRows,
    noteBox,
  });

  return wrapPremiumStandaloneHtml(innerHtml, `KenaX-Advance-Receipt-${order.id}`, lang);
}

export async function printAdvancePaymentReceipt(params: AdvancePaymentReceiptParams): Promise<void> {
  const embeddedImages =
    params.embeddedImages ||
    (await embedDocumentImagesForOrders([params.record.order], params.products, params.settings));
  const html = buildAdvancePaymentReceiptHtml({ ...params, embeddedImages });
  printHtmlInHiddenIframe(html, `KenaX-Advance-Receipt-${params.record.order.id}`);
}

// ============================================================================
// DOCUMENT 5: ACCOUNTING & FINANCIAL REPORTS / STATEMENTS / VOUCHERS
// ============================================================================
export interface PremiumReportTableSection {
  title?: string;
  columns: PdfTableColumn[];
  rows: Array<{
    cells: Array<{
      text: string;
      subtext?: string;
      align?: 'left' | 'center' | 'right';
      tone?: 'default' | 'teal' | 'danger' | 'bold';
    }>;
  }>;
  footerCells?: Array<{
    text: string;
    align?: 'left' | 'center' | 'right';
    tone?: 'default' | 'teal' | 'danger';
  }>;
  emptyText?: string;
}

export interface PremiumReportDocumentParams {
  settings?: SiteSettings;
  storeNameFallback?: string;
  language?: PdfLanguage;
  documentTitle: string;
  documentNumber?: string;
  dateIso?: string;
  statusPill?: PdfShellOptions['statusPill'];
  infoSection?: PdfShellOptions['infoSection'];
  kpiCards?: PdfKpiCard[];
  tables: PremiumReportTableSection[];
  totalsRows?: PdfTotalsRow[];
  noteBox?: { label: string; text: string };
  embeddedImages?: EmbeddedDocumentImages;
}

export function buildPremiumReportStandaloneHtml(params: PremiumReportDocumentParams): string {
  const lang = resolvePdfLanguage(params.language);
  const store = getPremiumStoreIdentity(params.settings, params.embeddedImages);
  if (!params.settings?.siteName && !params.settings?.siteNameEn && params.storeNameFallback) {
    store.displayName = params.storeNameFallback;
  }

  const dateText = formatPdfDateWithWeekday(params.dateIso || new Date().toISOString(), lang, false);

  const tablesHtml = params.tables
    .map((tbl) => {
      const theadCells = tbl.columns
        .map((col) => {
          const alignClass =
            col.align === 'right'
              ? 'kx-pdf-th-num'
              : col.align === 'center'
                ? 'kx-pdf-th-qty'
                : '';
          const widthStyle = col.width ? ` style="width:${escapePdfHtml(col.width)};"` : '';
          return `<th class="${alignClass}"${widthStyle}>${escapePdfHtml(col.label)}</th>`;
        })
        .join('');

      const tbodyRows =
        tbl.rows.length === 0
          ? `<tr><td colspan="${tbl.columns.length}" style="text-align:center;color:#6B7280;padding:18px;">${escapePdfHtml(
              tbl.emptyText || (lang === 'bn' ? 'কোনো তথ্য পাওয়া যায়নি' : 'No records found')
            )}</td></tr>`
          : tbl.rows
              .map((row) => {
                const tds = row.cells
                  .map((cell, idx) => {
                    const colAlign = cell.align || tbl.columns[idx]?.align || 'left';
                    const alignClass =
                      colAlign === 'right'
                        ? 'kx-pdf-td-num'
                        : colAlign === 'center'
                          ? 'kx-pdf-td-qty'
                          : '';
                    const toneClass =
                      cell.tone === 'teal'
                        ? 'kx-pdf-text-teal'
                        : cell.tone === 'danger'
                          ? 'kx-pdf-text-danger'
                          : cell.tone === 'bold'
                            ? 'kx-pdf-td-strong'
                            : '';
                    const sub = cell.subtext
                      ? `<div class="kx-pdf-text-muted">${escapePdfHtml(cell.subtext)}</div>`
                      : '';
                    return `<td class="${alignClass} ${toneClass}">${escapePdfHtml(cell.text)}${sub}</td>`;
                  })
                  .join('');
                return `<tr>${tds}</tr>`;
              })
              .join('');

      const tfootHtml =
        tbl.footerCells && tbl.footerCells.length > 0
          ? `<tfoot><tr>${tbl.footerCells
              .map((cell, idx) => {
                const colAlign = cell.align || tbl.columns[idx]?.align || 'left';
                const alignClass =
                  colAlign === 'right'
                    ? 'kx-pdf-td-num'
                    : colAlign === 'center'
                      ? 'kx-pdf-td-qty'
                      : '';
                const toneClass =
                  cell.tone === 'teal'
                    ? 'kx-pdf-text-teal'
                    : cell.tone === 'danger'
                      ? 'kx-pdf-text-danger'
                      : '';
                return `<td class="${alignClass} ${toneClass}">${escapePdfHtml(cell.text)}</td>`;
              })
              .join('')}</tr></tfoot>`
          : '';

      return `
        ${tbl.title ? `<h2 class="kx-pdf-section-title">${escapePdfHtml(tbl.title)}</h2>` : ''}
        <table class="kx-pdf-table">
          <thead><tr>${theadCells}</tr></thead>
          <tbody>${tbodyRows}</tbody>
          ${tfootHtml}
        </table>
      `;
    })
    .join('');

  const innerHtml = renderPremiumPdfShell({
    language: lang,
    store,
    documentTitle: params.documentTitle,
    documentNumber: params.documentNumber,
    dateText,
    statusPill: params.statusPill,
    infoSection: params.infoSection,
    kpiCards: params.kpiCards,
    bodyHtml: tablesHtml,
    totalsRows: params.totalsRows,
    noteBox: params.noteBox,
  });

  const safeFileTitle = `KenaX-${params.documentNumber || 'Report'}`;
  return wrapPremiumStandaloneHtml(innerHtml, safeFileTitle, lang);
}

export async function printPremiumReportDocument(params: PremiumReportDocumentParams): Promise<void> {
  let embeddedImages = params.embeddedImages;
  if (!embeddedImages && params.settings?.customLogo) {
    const logoDataUri = await fetchImageAsDataUri(params.settings.customLogo);
    embeddedImages = { logoDataUri, itemImages: {} };
  }
  const html = buildPremiumReportStandaloneHtml({ ...params, embeddedImages });
  const safeFileTitle = `KenaX-${params.documentNumber || 'Report'}`;
  printHtmlInHiddenIframe(html, safeFileTitle);
}
