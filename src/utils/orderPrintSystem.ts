import type {
  InvoicePrintTemplate,
  Order,
  OrderPrintDocumentType,
  Product,
  SiteSettings,
} from '../types/index.ts';
import {
  computeOrderFinancials,
  formatBanglaOrderDateTime,
  toBanglaDigits,
} from './orderStatusMachine.ts';
import { normalizeBDPhoneNumber } from './phoneUtils.ts';
import {
  generateCode128BarcodeSvg,
} from './printCodes.ts';
import {
  getPremiumPdfCss,
  getPremiumStoreIdentity,
  printHtmlInHiddenIframe,
  renderPremiumOrderDocumentUnit,
  renderPremiumPdfShell,
} from './premiumPdfTemplate.ts';
import {
  embedDocumentImagesForOrders,
  type EmbeddedDocumentImages,
} from './pdfImageEmbedder.ts';

// ============================================================================
// KenaX BD — Unified Print System (Single Source of Truth for ALL Print Types)
// 1. Customer Invoice (A4, full page)           — shared smart premium A4 template
// 2. Customer Order Receipt (A4, full page)     — shared smart premium A4 template
// 3. Half Invoice (A5 — two per A4 sheet)       — shared smart premium template (compact)
// 4. Packing Slip (A4, strictly NO prices)      — fixed clean warehouse design
// 5. Shipping Label (A6 / 100×150mm)            — fixed high-contrast parcel label
// 6. Thermal Receipt (80mm mono)                — fixed plain black-on-white POS layout
// 7. Courier Handover Manifest (A4)             — shared with Courier Khata
// ============================================================================

export interface HandoverManifestRow {
  order: Order;
  courierName: string;
  trackingId?: string;
  codAmount: number;
  areaLabel: string;
}

export interface HandoverManifestGroup {
  courierName: string;
  hubName?: string;
  rows: HandoverManifestRow[];
}

export interface PrintBuildOptions {
  documentType: OrderPrintDocumentType;
  orders: Order[];
  settings?: SiteSettings;
  products?: Product[];
  templateOverride?: InvoicePrintTemplate;
  handoverGroups?: HandoverManifestGroup[];
  handoverDateIso?: string;
  staffName?: string;
  language?: 'bn' | 'en';
  embeddedImages?: EmbeddedDocumentImages;
}

function resolveActivePrintLanguage(lang?: 'bn' | 'en'): 'bn' | 'en' {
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

export function escapePrintHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Formats BDT currency (Bangla numerals in 'bn', English numerals in 'en').
 */
export function formatBanglaCurrency(amount: number, lang: 'bn' | 'en' = 'bn'): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const isNeg = safe < 0;
  const formatted = Math.abs(safe).toLocaleString('en-IN');
  return `${isNeg ? '-' : ''}৳${lang === 'bn' ? toBanglaDigits(formatted) : formatted}`;
}

/**
 * Formats integers (Bangla numerals in 'bn', English numerals in 'en').
 */
export function formatBanglaInt(value: number, lang: 'bn' | 'en' = 'bn'): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const formatted = safe.toLocaleString('en-IN');
  return lang === 'bn' ? toBanglaDigits(formatted) : formatted;
}

/**
 * Formats date with weekday name in the active language.
 */
export function formatBanglaDateWithWeekday(
  isoDate?: string | number | Date,
  includeTime: boolean = false,
  lang: 'bn' | 'en' = 'bn'
): string {
  const iso = !isoDate
    ? new Date().toISOString()
    : isoDate instanceof Date
      ? isoDate.toISOString()
      : typeof isoDate === 'number'
        ? new Date(isoDate).toISOString()
        : String(isoDate);

  if (lang === 'en') {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return String(iso);
    const datePart = dt.toLocaleDateString('en-GB', {
      weekday: 'long',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    if (!includeTime) return datePart;
    const timePart = dt.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
    return `${datePart}, ${timePart}`;
  }

  return formatBanglaOrderDateTime(iso, true, {
    includeWeekday: true,
    includeTime,
  });
}

export interface LiveStoreIdentity {
  nameBn: string;
  nameEn: string;
  primaryName: string;
  secondaryName: string;
  logoUrl: string;
  phone: string;
  email: string;
  address: string;
}

/**
 * Pulls store identity LIVE from Store Profile (SiteSettings).
 * Never invents hardcoded fallback contact details when Store Profile provides values.
 */
export function getLiveStoreIdentity(settings?: SiteSettings): LiveStoreIdentity {
  const nameBn = String(settings?.siteNameBn || '').trim();
  const nameEn = String(settings?.siteNameEn || settings?.siteName || '').trim();
  const primaryName = nameBn || nameEn || 'KenaX BD';
  const secondaryName =
    nameBn && nameEn && nameBn.toLowerCase() !== nameEn.toLowerCase() ? nameEn : '';

  const logoUrl = String(settings?.customLogo || '').trim();
  const phone = String(
    settings?.phone ||
      settings?.helplines?.find((h) => h && h.trim()) ||
      settings?.whatsappNumber ||
      ''
  ).trim();
  const email = String(
    settings?.email ||
      settings?.officialEmails?.find((e) => e && e.trim()) ||
      ''
  ).trim();
  const address = String(
    settings?.address || settings?.experienceCenterAddress || ''
  ).trim();

  return {
    nameBn,
    nameEn,
    primaryName,
    secondaryName,
    logoUrl,
    phone,
    email,
    address,
  };
}

/**
 * Pulls a clean one-line return policy summary LIVE from Store Policies.
 * Strips HTML/Markdown cleanly; returns empty string if no policy is configured.
 */
export function getLiveReturnPolicyOneLiner(settings?: SiteSettings): string {
  if (!settings) return '';

  let raw = '';
  if (Array.isArray(settings.storePolicies) && settings.storePolicies.length > 0) {
    const returnPol = settings.storePolicies.find((p) => {
      if (!p || p.status === 'draft') return false;
      const slug = String(p.slug || p.id || '').toLowerCase();
      const title = `${p.title || ''} ${p.titleBn || ''}`.toLowerCase();
      return (
        slug.includes('return') ||
        slug.includes('refund') ||
        slug.includes('exchange') ||
        title.includes('return') ||
        title.includes('রিটার্ন') ||
        title.includes('এক্সচেঞ্জ')
      );
    });
    if (returnPol) {
      raw =
        (returnPol as { summary?: string; content?: string; contentBn?: string }).summary ||
        (returnPol as { contentBn?: string }).contentBn ||
        returnPol.content ||
        '';
    }
  }

  if (!raw) {
    raw =
      settings.returnPolicy ||
      settings.exchangePolicy ||
      settings.refundPolicy ||
      '';
  }

  const plain = String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#*_>`~[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!plain) return '';

  // Pick the first clean sentence (Bangla dari `।` or period `.`), max 155 chars
  const firstSentenceMatch = plain.match(/^[^।.\n]{12,160}[।.]?/);
  const sentence = (firstSentenceMatch ? firstSentenceMatch[0] : plain).trim();
  if (sentence.length <= 155) return sentence;
  return `${sentence.slice(0, 152).trim()}…`;
}

export function getActivePrintTemplate(
  settings?: SiteSettings,
  override?: InvoicePrintTemplate
): InvoicePrintTemplate {
  if (override === 'classic' || override === 'brand' || override === 'minimal') {
    return override;
  }
  const saved = settings?.printTemplate;
  if (saved === 'classic' || saved === 'brand' || saved === 'minimal') {
    return saved;
  }
  return 'brand';
}

function getCustomerName(order: Order): string {
  return String(order.deliveryName || order.customerName || '').trim();
}

function getCustomerPhone(order: Order): string {
  const raw = String(
    order.deliveryMobile || order.customerMobile || order.customerPhone || order.phone || ''
  ).trim();
  if (!raw) return '';
  return normalizeBDPhoneNumber(raw) || raw;
}

function getCustomerFullAddress(order: Order): string {
  const baseAddr =
    typeof order.deliveryAddress === 'object' && order.deliveryAddress !== null
      ? String((order.deliveryAddress as { fullAddress?: string }).fullAddress || '').trim()
      : String(order.fullAddress || order.deliveryAddress || order.address || '').trim();

  const parts = [baseAddr, order.upazila, order.district, order.division]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  const unique: string[] = [];
  for (const p of parts) {
    const lower = p.toLowerCase();
    if (!unique.some((u) => u.toLowerCase().includes(lower))) {
      unique.push(p);
    }
  }
  return unique.join(', ');
}

function getCustomerAreaShort(order: Order): string {
  const parts = [order.upazila, order.district, order.division]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  const full = getCustomerFullAddress(order);
  return full.length > 42 ? `${full.slice(0, 40)}…` : full;
}

function getCourierDisplay(order: Order): { name: string; trackingId: string } {
  const name = String(order.courierName || '').trim();
  const trackingId = String(order.trackingNumber || order.consignmentId || '').trim();
  return { name, trackingId };
}

function getPaymentMethodBangla(order: Order, lang: 'bn' | 'en' = 'bn'): string {
  const raw = String(order.paymentMethod || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (lower === 'cod' || lower === 'cash on delivery') {
    return lang === 'bn' ? 'ক্যাশ অন ডেলিভারি' : 'Cash on Delivery';
  }
  if (lower === 'delivery charge only') {
    return lang === 'bn' ? 'ডেলিভারি চার্জ অগ্রিম' : 'Delivery Charge Advance';
  }
  return raw;
}

function getItemVariantLabel(
  item: NonNullable<Order['items']>[number],
  lang: 'bn' | 'en' = 'bn'
): string {
  const parts: string[] = [];
  if (item.selectedColor) {
    parts.push(`${lang === 'bn' ? 'রঙ' : 'Color'}: ${item.selectedColor}`);
  }
  if (item.selectedSize) {
    parts.push(`${lang === 'bn' ? 'সাইজ' : 'Size'}: ${item.selectedSize}`);
  }
  const rawVariant = item.variant || (item as { variantName?: string }).variantName;
  if (parts.length === 0 && rawVariant) {
    parts.push(String(rawVariant));
  }
  return parts.join(' · ');
}

function renderTestBadgeHtml(order: Order, compact = false): string {
  if (!order.isTestOrder) return '';
  return `<span class="kx-test-badge ${compact ? 'kx-test-badge-sm' : ''}">TEST</span>`;
}

function renderStoreLogoOrWordmark(
  store: LiveStoreIdentity,
  inverted = false,
  compact = false,
  lang: 'bn' | 'en' = 'bn'
): string {
  const displayTitle =
    lang === 'en'
      ? store.nameEn || store.primaryName
      : store.nameBn || store.primaryName;
  const logoHtml = store.logoUrl
    ? `<img src="${escapePrintHtml(store.logoUrl)}" alt="${escapePrintHtml(displayTitle)}" class="kx-store-logo ${compact ? 'kx-store-logo-sm' : ''}" referrerpolicy="no-referrer" />`
    : '';
  return `
    <div class="kx-brand-lockup ${compact ? 'kx-brand-lockup-sm' : ''}">
      ${logoHtml}
      <div class="kx-brand-text">
        <div class="kx-brand-name ${inverted ? 'kx-text-inv' : ''}">${escapePrintHtml(displayTitle)}</div>
      </div>
    </div>
  `;
}

// ============================================================================
// 1 & 2. CUSTOMER INVOICE / ORDER RECEIPT (A4) AND HALF INVOICE (2 PER A4)
// Delegated 100% to the ONE shared smart premium template (premiumPdfTemplate.ts).
// ============================================================================
function renderCustomerInvoiceUnit(
  order: Order,
  settings: SiteSettings | undefined,
  products: Product[] | undefined,
  kind: 'invoice' | 'receipt',
  isHalf: boolean,
  lang: 'bn' | 'en' = 'bn',
  embeddedImages?: EmbeddedDocumentImages
): string {
  return renderPremiumOrderDocumentUnit({
    order,
    kind,
    settings,
    products,
    language: lang,
    compactHalf: isHalf,
    embeddedImages,
  });
}

// ============================================================================
// 3. PACKING SLIP (A4, SHARED BRAND FAMILY, STRICTLY NO PRICES)
// ============================================================================
function renderPackingSlipUnit(
  order: Order,
  settings: SiteSettings | undefined,
  lang: 'bn' | 'en' = 'bn',
  embeddedImages?: EmbeddedDocumentImages
): string {
  const isBn = lang === 'bn';
  const premiumStore = getPremiumStoreIdentity(settings, embeddedImages);
  const customerName = getCustomerName(order);
  const customerPhone = getCustomerPhone(order);
  const customerAddress = getCustomerFullAddress(order);
  const courier = getCourierDisplay(order);
  const dateText = formatBanglaDateWithWeekday(order.createdAt, false, lang);
  const totalUnits = (order.items || []).reduce(
    (sum, item) => sum + Math.max(1, Number(item.quantity || 1)),
    0
  );
  const barcodeSvg = generateCode128BarcodeSvg(order.id, {
    height: 36,
    barWidth: 1.45,
    fontSize: 10,
    maxWidth: 230,
  });

  const rowsHtml = (order.items || [])
    .map((item, idx) => {
      const qty = Math.max(1, Number(item.quantity || 1));
      const variantLabel = getItemVariantLabel(item, lang);
      return `
        <tr>
          <td class="kx-td-check"><span class="kx-checkbox" aria-hidden="true"></span></td>
          <td class="kx-td-idx">${formatBanglaInt(idx + 1, lang)}</td>
          <td class="kx-pdf-td-prod">
            <div class="kx-pdf-prod-name">${escapePrintHtml(item.productName || item.name || '')}</div>
            ${variantLabel ? `<div class="kx-pdf-td-var" style="max-width:none;margin-top:2px;">${escapePrintHtml(variantLabel)}</div>` : ''}
            ${item.sku ? `<div class="kx-pdf-prod-sku">SKU: ${escapePrintHtml(item.sku)}</div>` : ''}
          </td>
          <td class="kx-pdf-td-qty kx-pack-qty">${formatBanglaInt(qty, lang)}</td>
        </tr>
      `;
    })
    .join('');

  const leftLines: Array<{ label: string; value: string; mono?: boolean }> = [];
  if (customerPhone) {
    leftLines.push({ label: isBn ? 'ফোন' : 'Phone', value: customerPhone, mono: true });
  }
  if (customerAddress) {
    leftLines.push({ label: isBn ? 'ঠিকানা' : 'Address', value: customerAddress });
  }

  const rightLines: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: isBn ? 'অর্ডার আইডি' : 'Order ID', value: order.id, mono: true },
    { label: isBn ? 'অর্ডারের তারিখ' : 'Order Date', value: dateText },
  ];
  if (courier.name) {
    rightLines.push({ label: isBn ? 'কুরিয়ার' : 'Courier', value: courier.name });
  }
  if (courier.trackingId) {
    rightLines.push({
      label: isBn ? 'ট্র্যাকিং আইডি' : 'Tracking ID',
      value: courier.trackingId,
      mono: true,
    });
  }

  const deliveryNote = String(order.deliveryNote || order.deliveryInstructions || '').trim();

  const bodyHtml = `
    <div class="kx-pack-barcode-strip">
      <div class="kx-pack-barcode-label">${isBn ? 'অর্ডার বারকোড (স্ক্যান করুন)' : 'Order Barcode (Scan to Pack)'}</div>
      <div class="kx-pack-barcode-svg">${barcodeSvg}</div>
    </div>

    <table class="kx-pdf-table kx-pack-table">
      <thead>
        <tr>
          <th class="kx-th-check">${isBn ? 'চেক' : 'Check'}</th>
          <th class="kx-th-idx">#</th>
          <th>${isBn ? 'পণ্য ও ভ্যারিয়েন্ট' : 'Product & Variant'}</th>
          <th class="kx-pdf-th-qty">${isBn ? 'পরিমাণ' : 'Qty'}</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="kx-pack-summary">
      <div class="kx-pack-summary-counts">
        <span><strong>${isBn ? 'মোট আইটেম:' : 'Total Items:'}</strong> ${formatBanglaInt((order.items || []).length, lang)} ${isBn ? 'ধরনের' : 'types'}</span>
        <span class="kx-pack-sep">·</span>
        <span><strong>${isBn ? 'মোট পরিমাণ:' : 'Total Qty:'}</strong> ${formatBanglaInt(totalUnits, lang)} ${isBn ? 'টি' : 'pcs'}</span>
      </div>
      <div class="kx-pack-sign">${isBn ? 'প্যাক করেছেন:' : 'Packed by:'} ___________________________</div>
    </div>
  `;

  return renderPremiumPdfShell({
    language: lang,
    store: premiumStore,
    documentTitle: isBn ? 'প্যাকিং স্লিপ' : 'Packing Slip',
    documentNumber: order.id,
    dateText,
    statusPill: {
      label: `${formatBanglaInt(totalUnits, lang)} ${isBn ? 'টি পণ্য' : 'pcs'}`,
      tone: 'advance',
    },
    isTestOrder: Boolean(order.isTestOrder),
    infoSection: {
      leftTitle: isBn ? 'প্রাপক' : 'Ship To',
      leftPrimary: customerName || undefined,
      leftLines,
      rightTitle: isBn ? 'প্যাকিং তথ্য' : 'Packing Info',
      rightLines,
    },
    bodyHtml,
    noteBox: deliveryNote
      ? {
          label: isBn ? 'ডেলিভারি নোট' : 'Delivery Note',
          text: deliveryNote,
        }
      : undefined,
  });
}

// ============================================================================
// 4. SHIPPING LABEL (A6 / ~4×6 inch — 100mm × 150mm, SHARED BRAND FAMILY)
// ============================================================================
function renderShippingLabelUnit(
  order: Order,
  settings: SiteSettings | undefined,
  lang: 'bn' | 'en' = 'bn',
  embeddedImages?: EmbeddedDocumentImages
): string {
  const isBn = lang === 'bn';
  const fin = computeOrderFinancials(order);
  const premiumStore = getPremiumStoreIdentity(settings, embeddedImages);
  const customerName = getCustomerName(order);
  const customerPhone = getCustomerPhone(order);
  const customerAddress = getCustomerFullAddress(order);
  const courier = getCourierDisplay(order);
  const dateText = formatBanglaDateWithWeekday(order.createdAt, false, lang);
  const isPaidFull = fin.dueAmount <= 0;

  const barcodeSvg = generateCode128BarcodeSvg(order.id, {
    height: 36,
    barWidth: 1.4,
    fontSize: 10,
    maxWidth: 260,
  });

  const senderContactParts = [premiumStore.address, premiumStore.phone, premiumStore.email].filter(Boolean);

  return `
    <article class="kx-doc kx-shipping-label ${order.isTestOrder ? 'kx-is-test' : ''}">
      ${order.isTestOrder ? '<div class="kx-test-watermark" aria-hidden="true">TEST</div>' : ''}

      <header class="kx-lbl-brand-head">
        <div class="kx-lbl-brand-left">
          ${
            premiumStore.logoUrl
              ? `<img src="${escapePrintHtml(premiumStore.logoUrl)}" alt="${escapePrintHtml(premiumStore.displayName)}" class="kx-lbl-logo" referrerpolicy="no-referrer" />`
              : `<div class="kx-lbl-store-wordmark">${escapePrintHtml(premiumStore.displayName)}</div>`
          }
          <div class="kx-lbl-doc-tag">${isBn ? 'শিপিং লেবেল' : 'SHIPPING LABEL'}</div>
        </div>
        <div class="kx-lbl-brand-right">
          <div class="kx-lbl-order-id kx-mono">${escapePrintHtml(order.id)}</div>
          <div class="kx-lbl-date">${escapePrintHtml(dateText)}</div>
        </div>
      </header>

      <div class="kx-lbl-brand-rule" aria-hidden="true">
        <div class="kx-lbl-rule-teal"></div>
        <div class="kx-lbl-rule-gold"></div>
      </div>

      <div class="kx-lbl-top">
        <div class="kx-lbl-top-row">
          <span class="kx-lbl-courier">${escapePrintHtml(courier.name || premiumStore.displayName)}</span>
          ${renderTestBadgeHtml(order, true)}
          ${courier.trackingId ? `<span class="kx-lbl-tracking-pill kx-mono">${escapePrintHtml(courier.trackingId)}</span>` : ''}
        </div>
        <div class="kx-lbl-barcode">${barcodeSvg}</div>
      </div>

      <div class="kx-lbl-recipient">
        <div class="kx-lbl-kicker">${isBn ? 'প্রাপক / DELIVER TO' : 'DELIVER TO'}</div>
        ${customerName ? `<div class="kx-lbl-name">${escapePrintHtml(customerName)}</div>` : ''}
        ${customerPhone ? `<div class="kx-lbl-phone">${escapePrintHtml(customerPhone)}</div>` : ''}
        ${customerAddress ? `<div class="kx-lbl-address">${escapePrintHtml(customerAddress)}</div>` : ''}
      </div>

      <div class="kx-lbl-cod ${isPaidFull ? 'kx-lbl-cod-paid' : ''}">
        ${
          isPaidFull
            ? `<div class="kx-lbl-cod-tag">${isBn ? 'পেমেন্ট অবস্থা' : 'PAYMENT STATUS'}</div><div class="kx-lbl-cod-val">${isBn ? 'পরিশোধিত · PAID' : 'PAID IN FULL'}</div><div class="kx-lbl-cod-sub">${isBn ? 'কোনো টাকা আদায় করতে হবে না' : 'No Cash Collection Required'}</div>`
            : `<div class="kx-lbl-cod-tag">${isBn ? 'ক্যাশ অন ডেলিভারি (আদায়যোগ্য)' : 'CASH ON DELIVERY'}</div><div class="kx-lbl-cod-val">COD: ${formatBanglaCurrency(fin.dueAmount, lang)}</div>`
        }
      </div>

      <footer class="kx-lbl-sender">
        <div class="kx-lbl-sender-name">${isBn ? 'প্রেরক:' : 'From:'} <strong>${escapePrintHtml(premiumStore.displayName)}</strong></div>
        ${senderContactParts.length > 0 ? `<div class="kx-lbl-sender-contact">${senderContactParts.map((p) => escapePrintHtml(p)).join(' · ')}</div>` : ''}
      </footer>
    </article>
  `;
}

// ============================================================================
// 5. THERMAL RECEIPT (80mm — PLAIN BLACK ON WHITE MONO)
// ============================================================================
function renderThermalReceiptUnit(
  order: Order,
  store: LiveStoreIdentity,
  lang: 'bn' | 'en' = 'bn'
): string {
  const isBn = lang === 'bn';
  const fin = computeOrderFinancials(order);
  const customerName = getCustomerName(order);
  const customerPhone = getCustomerPhone(order);
  const dateText = formatBanglaDateWithWeekday(order.createdAt, true, lang);
  const isPaidFull = fin.dueAmount <= 0;
  const storeDisplayName = isBn
    ? store.nameBn || store.primaryName
    : store.nameEn || store.primaryName;

  const barcodeSvg = generateCode128BarcodeSvg(order.id, {
    height: 32,
    barWidth: 1.2,
    fontSize: 9,
    maxWidth: 215,
  });

  const itemsHtml = (order.items || [])
    .map((item) => {
      const qty = Math.max(1, Number(item.quantity || 1));
      const unitPrice = Math.max(0, Number(item.price || 0));
      const lineTotal = unitPrice * qty;
      const variantLabel = getItemVariantLabel(item, lang);
      return `
        <div class="kx-th-item">
          <div class="kx-th-item-name">${escapePrintHtml(item.productName || item.name || '')}</div>
          ${variantLabel ? `<div class="kx-th-item-var">${escapePrintHtml(variantLabel)}</div>` : ''}
          <div class="kx-th-item-row">
            <span>${formatBanglaInt(qty, lang)} × ${formatBanglaCurrency(unitPrice, lang)}</span>
            <strong>${formatBanglaCurrency(lineTotal, lang)}</strong>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <article class="kx-doc kx-thermal ${order.isTestOrder ? 'kx-is-test' : ''}">
      ${order.isTestOrder ? '<div class="kx-th-test">*** TEST ORDER ***</div>' : ''}
      <div class="kx-th-center">
        <div class="kx-th-store">${escapePrintHtml(storeDisplayName)}</div>
        ${store.address ? `<div class="kx-th-sub">${escapePrintHtml(store.address)}</div>` : ''}
        ${store.phone ? `<div class="kx-th-sub">${isBn ? 'ফোন:' : 'Phone:'} ${escapePrintHtml(store.phone)}</div>` : ''}
        ${store.email ? `<div class="kx-th-sub">${escapePrintHtml(store.email)}</div>` : ''}
        <div class="kx-th-doc-title">${isBn ? '— রসিদ —' : '— RECEIPT —'}</div>
      </div>

      <div class="kx-th-rule"></div>

      <div class="kx-th-meta">
        <div>${isBn ? 'অর্ডার নং:' : 'Order No:'} <strong>${escapePrintHtml(order.id)}</strong></div>
        <div>${isBn ? 'তারিখ:' : 'Date:'} ${escapePrintHtml(dateText)}</div>
        ${customerName ? `<div>${isBn ? 'গ্রাহক:' : 'Customer:'} ${escapePrintHtml(customerName)}</div>` : ''}
        ${customerPhone ? `<div>${isBn ? 'মোবাইল:' : 'Mobile:'} ${escapePrintHtml(customerPhone)}</div>` : ''}
      </div>

      <div class="kx-th-rule"></div>

      <div class="kx-th-items">${itemsHtml}</div>

      <div class="kx-th-rule"></div>

      <div class="kx-th-totals">
        <div class="kx-th-trow"><span>${isBn ? 'সাবটোটাল' : 'Subtotal'}</span><span>${formatBanglaCurrency(fin.subtotal, lang)}</span></div>
        <div class="kx-th-trow"><span>${isBn ? 'ডেলিভারি' : 'Delivery'}</span><span>${formatBanglaCurrency(fin.deliveryCharge, lang)}</span></div>
        ${
          fin.discount > 0
            ? `<div class="kx-th-trow"><span>${isBn ? 'ডিসকাউন্ট' : 'Discount'}</span><span>-${formatBanglaCurrency(fin.discount, lang)}</span></div>`
            : ''
        }
        <div class="kx-th-trow kx-th-grand"><span>${isBn ? 'সর্বমোট' : 'Total'}</span><span>${formatBanglaCurrency(fin.totalAmount, lang)}</span></div>
        ${
          fin.paidAmount > 0
            ? `<div class="kx-th-trow"><span>${isBn ? 'অগ্রিম' : 'Advance'}</span><span>-${formatBanglaCurrency(fin.paidAmount, lang)}</span></div>`
            : ''
        }
        <div class="kx-th-trow kx-th-due">
          <span>${isPaidFull ? (isBn ? 'অবস্থা' : 'Status') : isBn ? 'COD বকেয়া' : 'COD Due'}</span>
          <span>${isPaidFull ? (isBn ? 'পরিশোধিত' : 'PAID') : formatBanglaCurrency(fin.dueAmount, lang)}</span>
        </div>
      </div>

      <div class="kx-th-rule"></div>

      <div class="kx-th-barcode">${barcodeSvg}</div>
      <div class="kx-th-thanks">${isBn ? 'ধন্যবাদ! KenaX BD-তে কেনাকাটার জন্য।' : 'Thank you for shopping with KenaX BD.'}</div>
    </article>
  `;
}

// ============================================================================
// 6. COURIER HANDOVER MANIFEST (A4 — SHARED WITH COURIER KHATA)
// ============================================================================
function buildDefaultHandoverGroups(
  orders: Order[],
  lang: 'bn' | 'en' = 'bn'
): HandoverManifestGroup[] {
  const map = new Map<string, HandoverManifestRow[]>();
  const unassignedLabel = lang === 'bn' ? 'কুরিয়ার নির্ধারিত নয়' : 'Unassigned Courier';
  for (const order of orders) {
    const courierName = String(order.courierName || unassignedLabel).trim();
    const fin = computeOrderFinancials(order);
    const list = map.get(courierName) || [];
    list.push({
      order,
      courierName,
      trackingId: String(order.trackingNumber || order.consignmentId || '').trim() || undefined,
      codAmount: Math.max(0, fin.dueAmount),
      areaLabel: getCustomerAreaShort(order),
    });
    map.set(courierName, list);
  }
  return Array.from(map.entries()).map(([courierName, rows]) => ({
    courierName,
    rows,
  }));
}

function renderHandoverManifestUnit(
  group: HandoverManifestGroup,
  store: LiveStoreIdentity,
  dateIso?: string,
  staffName?: string,
  lang: 'bn' | 'en' = 'bn'
): string {
  const isBn = lang === 'bn';
  const dateText = formatBanglaDateWithWeekday(dateIso || new Date().toISOString(), false, lang);
  const totalParcels = group.rows.length;
  const totalCod = group.rows.reduce((sum, r) => sum + Math.max(0, Number(r.codAmount || 0)), 0);
  const hasTestOrder = group.rows.some((r) => Boolean(r.order.isTestOrder));

  const rowsHtml = group.rows
    .map((row, idx) => {
      const custName = getCustomerName(row.order);
      const custPhone = getCustomerPhone(row.order);
      return `
        <tr>
          <td class="kx-td-idx">${formatBanglaInt(idx + 1, lang)}</td>
          <td class="kx-td-mono">
            <div>${escapePrintHtml(row.order.id)}${row.order.isTestOrder ? ' <span class="kx-test-inline">TEST</span>' : ''}</div>
            ${row.trackingId ? `<div class="kx-prod-sku">${escapePrintHtml(row.trackingId)}</div>` : ''}
          </td>
          <td>${escapePrintHtml(custName || '—')}</td>
          <td class="kx-td-mono">${escapePrintHtml(custPhone || '—')}</td>
          <td>${escapePrintHtml(row.areaLabel || '—')}</td>
          <td class="kx-td-num kx-td-bold">${formatBanglaCurrency(row.codAmount, lang)}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <article class="kx-doc kx-manifest kx-a4-unit ${hasTestOrder ? 'kx-is-test' : ''}">
      <header class="kx-manifest-header">
        <div>
          ${renderStoreLogoOrWordmark(store, false, false, lang)}
          <div class="kx-manifest-title">${isBn ? 'কুরিয়ার পার্সেল হ্যান্ডওভার ম্যানিফেস্ট' : 'Courier Parcel Handover Manifest'}</div>
        </div>
        <div class="kx-manifest-meta">
          <div class="kx-manifest-courier">${escapePrintHtml(group.courierName)}</div>
          ${group.hubName ? `<div class="kx-meta-line">${isBn ? 'হাব:' : 'Hub:'} ${escapePrintHtml(group.hubName)}</div>` : ''}
          <div class="kx-meta-line">${isBn ? 'তারিখ:' : 'Date:'} ${escapePrintHtml(dateText)}</div>
          ${hasTestOrder ? '<div style="margin-top:4px;"><span class="kx-test-badge kx-test-badge-sm">TEST INCLUDED</span></div>' : ''}
        </div>
      </header>

      <table class="kx-table kx-manifest-table">
        <thead>
          <tr>
            <th class="kx-th-idx">#</th>
            <th>${isBn ? 'অর্ডার আইডি' : 'Order ID'}</th>
            <th>${isBn ? 'কাস্টমার' : 'Customer'}</th>
            <th>${isBn ? 'ফোন' : 'Phone'}</th>
            <th>${isBn ? 'এলাকা / ঠিকানা' : 'Area / Address'}</th>
            <th class="kx-th-num">${isBn ? 'COD টাকা' : 'COD Amount'}</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
        <tfoot>
          <tr class="kx-manifest-totals">
            <td colspan="5">${isBn ? 'মোট পার্সেল:' : 'Total Parcels:'} ${formatBanglaInt(totalParcels, lang)} ${isBn ? 'টি' : ''}</td>
            <td class="kx-td-num">${formatBanglaCurrency(totalCod, lang)}</td>
          </tr>
        </tfoot>
      </table>

      <div class="kx-sign-grid">
        <div class="kx-sign-box">
          <div class="kx-sign-line"></div>
          <div class="kx-sign-label">${isBn ? 'স্টাফের স্বাক্ষর ও তারিখ' : 'Staff Signature & Date'}</div>
          ${staffName ? `<div class="kx-sign-sub">${escapePrintHtml(staffName)}</div>` : ''}
        </div>
        <div class="kx-sign-box">
          <div class="kx-sign-line"></div>
          <div class="kx-sign-label">${isBn ? 'কুরিয়ার প্রতিনিধির স্বাক্ষর ও ফোন' : 'Courier Agent Signature & Phone'}</div>
          <div class="kx-sign-sub">${escapePrintHtml(group.courierName)}</div>
        </div>
      </div>
    </article>
  `;
}

// ============================================================================
// SHARED PRINT CSS (Applies uniformly to Preview AND Print Output)
// ============================================================================
function getPageRule(documentType: OrderPrintDocumentType): string {
  switch (documentType) {
    case 'half_invoice':
      return '@page { size: A4 portrait; margin: 7mm; }';
    case 'shipping_label':
      return '@page { size: 100mm 150mm; margin: 3.5mm; }';
    case 'thermal_receipt':
      return '@page { size: 80mm auto; margin: 2.5mm; }';
    case 'invoice':
    case 'order_receipt':
    case 'packing_slip':
      return ''; // Supplied cleanly by getPremiumPdfCss() with 40px margins + page counter
    case 'handover_manifest':
    default:
      return '@page { size: A4 portrait; margin: 11mm; }';
  }
}

export function getUnifiedPrintCss(documentType: OrderPrintDocumentType): string {
  const premiumCss =
    documentType === 'invoice' ||
    documentType === 'order_receipt' ||
    documentType === 'half_invoice' ||
    documentType === 'packing_slip'
      ? getPremiumPdfCss({ compactHalf: documentType === 'half_invoice' })
      : '';
  return `
    ${premiumCss}
    ${getPageRule(documentType)}
    .kx-print-root, .kx-print-root * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .kx-print-root {
      font-family: 'Hind Siliguri', 'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #0f172a;
      background: transparent;
      line-height: 1.42;
      font-size: 12.5px;
    }
    .kx-mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-variant-numeric: tabular-nums;
    }

    /* Page wrappers */
    .kx-page-sheet {
      background: #ffffff;
      margin: 0 auto 16px auto;
      position: relative;
      break-after: page;
      page-break-after: always;
    }
    .kx-page-sheet:last-child {
      break-after: auto;
      page-break-after: auto;
      margin-bottom: 0;
    }
    .kx-page-a4 {
      width: 100%;
      max-width: 794px;
    }
    .kx-page-a6 {
      width: 100%;
      max-width: 378px;
    }
    .kx-page-thermal {
      width: 100%;
      max-width: 302px;
    }

    /* Half-invoice 2-per-A4 sheet */
    .kx-half-sheet {
      display: flex;
      flex-direction: column;
      gap: 0;
      padding: 0;
    }
    .kx-cut-line {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 8px 0;
      color: #64748b;
      font-size: 10px;
      letter-spacing: 0.4px;
      user-select: none;
    }
    .kx-cut-line::before, .kx-cut-line::after {
      content: '';
      flex: 1;
      border-top: 1.5px dashed #94a3b8;
    }

    /* Shared document container */
    .kx-doc {
      position: relative;
      background: #ffffff;
      color: #0f172a;
      overflow: hidden;
    }
    .kx-a4-unit {
      padding: 22px 24px;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
    }
    .kx-half-unit {
      padding: 12px 16px;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      font-size: 11px;
    }

    /* TEST order mark */
    .kx-test-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 2px 9px;
      border: 1.5px solid #b91c1c;
      background: #fef2f2;
      color: #b91c1c;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1px;
      border-radius: 4px;
      text-transform: uppercase;
    }
    .kx-test-badge-sm {
      padding: 1px 6px;
      font-size: 9.5px;
    }
    .kx-test-inline {
      display: inline-block;
      margin-left: 4px;
      padding: 0 4px;
      border: 1px solid #b91c1c;
      color: #b91c1c;
      font-size: 9px;
      font-weight: 800;
      border-radius: 3px;
    }
    .kx-test-watermark {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-24deg);
      font-size: 64px;
      font-weight: 900;
      letter-spacing: 10px;
      color: rgba(185, 28, 28, 0.08);
      pointer-events: none;
      z-index: 1;
      user-select: none;
    }

    /* Store Brand Lockup */
    .kx-brand-lockup {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 4px;
    }
    .kx-brand-lockup-sm {
      gap: 7px;
      margin-bottom: 2px;
    }
    .kx-store-logo {
      height: 36px;
      width: auto;
      max-width: 130px;
      object-fit: contain;
      background: #ffffff;
      border-radius: 4px;
      padding: 2px 4px;
    }
    .kx-store-logo-sm {
      height: 24px;
      max-width: 90px;
    }
    .kx-brand-name {
      font-size: 19px;
      font-weight: 800;
      color: #0f172a;
      line-height: 1.15;
    }
    .kx-half-unit .kx-brand-name { font-size: 14.5px; }
    .kx-brand-sub {
      font-size: 11px;
      font-weight: 600;
      color: #475569;
    }
    .kx-store-meta {
      font-size: 11px;
      color: #475569;
      line-height: 1.35;
    }
    .kx-half-unit .kx-store-meta { font-size: 9.8px; }
    .kx-text-inv { color: #ffffff !important; }
    .kx-text-inv-sub { color: rgba(255, 255, 255, 0.88) !important; }

    /* Invoice Header */
    .kx-inv-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
      padding-bottom: 12px;
      margin-bottom: 14px;
      border-bottom: 1.5px solid #0f172a;
      position: relative;
      z-index: 2;
    }
    .kx-half-unit .kx-inv-header {
      padding-bottom: 8px;
      margin-bottom: 8px;
    }
    .kx-inv-header-right {
      text-align: right;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
      flex-shrink: 0;
    }
    .kx-inv-title-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .kx-doc-label {
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.6px;
      color: #0f172a;
      border: 1px solid #0f172a;
      padding: 2px 8px;
      border-radius: 4px;
    }
    .kx-half-unit .kx-doc-label {
      font-size: 10px;
      padding: 1px 6px;
    }
    .kx-barcode-box {
      background: #ffffff;
      padding: 3px 5px;
      border-radius: 4px;
      display: inline-block;
    }

    /* TEMPLATE 1: CLASSIC (Clean white, thin black/slate borders, B&W print optimal) */
    .kx-tpl-classic .kx-meta-card {
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 9px 11px;
      background: #ffffff;
    }
    .kx-tpl-classic .kx-table th {
      background: #f8fafc;
      color: #0f172a;
      border-top: 1px solid #0f172a;
      border-bottom: 1px solid #0f172a;
    }
    .kx-tpl-classic .kx-cod-highlight {
      border: 2px solid #0f172a;
      background: #f8fafc;
      color: #0f172a;
    }

    /* TEMPLATE 2: BRAND (Deep Teal #0F766E header band + Marigold #F2A007 totals accent) */
    .kx-tpl-brand.kx-a4-unit { padding: 0; border: 1px solid #cbd5e1; }
    .kx-tpl-brand.kx-half-unit { padding: 0; border: 1px solid #cbd5e1; }
    .kx-tpl-brand .kx-inv-header {
      background: #0F766E;
      color: #ffffff;
      border-bottom: 4px solid #F2A007;
      padding: 16px 22px;
      margin-bottom: 0;
    }
    .kx-tpl-brand.kx-half-unit .kx-inv-header {
      padding: 10px 14px;
      border-bottom-width: 3px;
    }
    .kx-tpl-brand .kx-inv-body {
      padding: 16px 22px 12px 22px;
    }
    .kx-tpl-brand.kx-half-unit .kx-inv-body {
      padding: 9px 14px 6px 14px;
    }
    .kx-tpl-brand .kx-inv-footer {
      padding: 10px 22px 14px 22px;
      background: #f8fafc;
      border-top: 1px solid #e2e8f0;
    }
    .kx-tpl-brand.kx-half-unit .kx-inv-footer {
      padding: 6px 14px 8px 14px;
    }
    .kx-tpl-brand .kx-doc-label-brand {
      background: #F2A007;
      color: #0f172a;
      border-color: #F2A007;
    }
    .kx-tpl-brand .kx-meta-card {
      border: 1px solid #dbe5e3;
      border-radius: 6px;
      padding: 9px 12px;
      background: #f8fbfa;
    }
    .kx-tpl-brand .kx-meta-heading {
      color: #0F766E;
    }
    .kx-tpl-brand .kx-table th {
      background: #0F766E;
      color: #ffffff;
      border-color: #0F766E;
    }
    .kx-tpl-brand .kx-cod-highlight {
      background: #FFF8E6;
      border: 2px solid #F2A007;
      color: #0f172a;
    }
    .kx-tpl-brand .kx-cod-highlight.kx-cod-paid {
      background: #ECFDF5;
      border-color: #0F766E;
      color: #065F46;
    }

    /* TEMPLATE 3: MINIMAL (Almost no borders, generous whitespace, modern editorial) */
    .kx-tpl-minimal.kx-a4-unit {
      border: none;
      padding: 24px 26px;
    }
    .kx-tpl-minimal.kx-half-unit {
      border: 1px solid #e2e8f0;
      padding: 12px 16px;
    }
    .kx-tpl-minimal .kx-inv-header {
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 14px;
      margin-bottom: 16px;
    }
    .kx-tpl-minimal .kx-doc-label {
      border: none;
      padding: 0;
      color: #64748b;
      font-size: 11px;
      letter-spacing: 1.4px;
    }
    .kx-tpl-minimal .kx-meta-card {
      border: none;
      padding: 2px 0;
      background: transparent;
    }
    .kx-tpl-minimal .kx-meta-heading {
      color: #64748b;
      border-bottom: none;
      padding-bottom: 2px;
    }
    .kx-tpl-minimal .kx-table th {
      background: transparent;
      color: #475569;
      border-top: none;
      border-bottom: 1.5px solid #0f172a;
    }
    .kx-tpl-minimal .kx-table td {
      border-bottom: 1px solid #f1f5f9;
    }
    .kx-tpl-minimal .kx-cod-highlight {
      border: none;
      border-top: 2px solid #0f172a;
      border-bottom: 2px solid #0f172a;
      border-radius: 0;
      background: transparent;
      padding-left: 0;
      padding-right: 0;
    }

    /* Meta Grid */
    .kx-meta-grid {
      display: grid;
      grid-template-columns: 1.15fr 1fr;
      gap: 12px;
      margin-bottom: 14px;
      position: relative;
      z-index: 2;
    }
    .kx-half-unit .kx-meta-grid {
      gap: 8px;
      margin-bottom: 8px;
    }
    .kx-meta-heading {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #475569;
      margin-bottom: 4px;
    }
    .kx-cust-name {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 2px;
    }
    .kx-half-unit .kx-cust-name { font-size: 12px; }
    .kx-meta-line {
      font-size: 11.5px;
      color: #1e293b;
      margin-top: 1.5px;
    }
    .kx-half-unit .kx-meta-line { font-size: 10px; }

    /* Tables */
    .kx-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
      position: relative;
      z-index: 2;
    }
    .kx-half-unit .kx-table { margin-bottom: 8px; }
    .kx-table th {
      padding: 7px 8px;
      font-size: 10.5px;
      font-weight: 800;
      text-align: left;
    }
    .kx-half-unit .kx-table th {
      padding: 4.5px 6px;
      font-size: 9.5px;
    }
    .kx-table td {
      padding: 7px 8px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
      font-size: 12px;
    }
    .kx-half-unit .kx-table td {
      padding: 4px 6px;
      font-size: 10.2px;
    }
    .kx-th-idx, .kx-td-idx { width: 28px; text-align: center; color: #64748b; }
    .kx-th-qty, .kx-td-qty { width: 58px; text-align: center; font-weight: 700; }
    .kx-th-num, .kx-td-num { width: 92px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .kx-half-unit .kx-th-num, .kx-half-unit .kx-td-num { width: 72px; }
    .kx-td-bold { font-weight: 800; color: #0f172a; }
    .kx-td-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 11px; }
    .kx-prod-title { font-weight: 700; color: #0f172a; }
    .kx-prod-var { font-size: 10.5px; color: #475569; margin-top: 1px; }
    .kx-prod-sku { font-size: 10px; color: #64748b; font-family: ui-monospace, monospace; }

    /* Bottom Split: QR + Totals */
    .kx-bottom-split {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      position: relative;
      z-index: 2;
    }
    .kx-qr-block {
      display: flex;
      align-items: center;
      gap: 10px;
      max-width: 260px;
    }
    .kx-qr-svg {
      border: 1px solid #e2e8f0;
      padding: 3px;
      border-radius: 5px;
      background: #ffffff;
      flex-shrink: 0;
    }
    .kx-qr-title { font-size: 11px; font-weight: 800; color: #0f172a; }
    .kx-qr-sub { font-size: 10px; color: #64748b; line-height: 1.3; margin-top: 1px; }
    .kx-trx-line { font-size: 9.8px; color: #334155; margin-top: 3px; }
    .kx-totals-block {
      width: 265px;
      flex-shrink: 0;
    }
    .kx-half-unit .kx-totals-block { width: 225px; }
    .kx-totals-table {
      width: 100%;
      border-collapse: collapse;
    }
    .kx-totals-table td {
      padding: 3px 4px;
      font-size: 11.5px;
      border: none;
    }
    .kx-half-unit .kx-totals-table td {
      padding: 2px 3px;
      font-size: 10px;
    }
    .kx-row-discount td { color: #047857; font-weight: 600; }
    .kx-row-advance td { color: #0F766E; font-weight: 700; }
    .kx-row-grand td {
      border-top: 1px solid #cbd5e1;
      padding-top: 5px;
      font-weight: 800;
      font-size: 12.5px;
      color: #0f172a;
    }
    .kx-half-unit .kx-row-grand td { font-size: 11px; }
    .kx-cod-highlight {
      margin-top: 6px;
      padding: 8px 11px;
      border-radius: 6px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .kx-half-unit .kx-cod-highlight {
      margin-top: 4px;
      padding: 5px 8px;
    }
    .kx-cod-label {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.3px;
    }
    .kx-cod-value {
      font-size: 18px;
      font-weight: 900;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .kx-half-unit .kx-cod-value { font-size: 14px; }

    /* Footer */
    .kx-inv-footer {
      margin-top: 14px;
      padding-top: 9px;
      border-top: 1px dashed #cbd5e1;
      text-align: center;
      position: relative;
      z-index: 2;
    }
    .kx-half-unit .kx-inv-footer {
      margin-top: 8px;
      padding-top: 5px;
    }
    .kx-thank-you {
      font-size: 11.5px;
      font-weight: 700;
      color: #0f172a;
    }
    .kx-half-unit .kx-thank-you { font-size: 10px; }
    .kx-policy-line {
      font-size: 10px;
      color: #64748b;
      margin-top: 2px;
    }
    .kx-half-unit .kx-policy-line { font-size: 9px; }

    /* 3. PACKING SLIP (SHARED PREMIUM BRAND FAMILY — NO PRICES) */
    .kx-pack-barcode-strip {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      margin-bottom: 16px;
      border-radius: 10px;
      background: #FFFFFF;
      border: 1px solid #E5E7EB;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kx-pack-barcode-label {
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #0F766E;
    }
    .kx-pack-barcode-svg {
      display: flex;
      justify-content: flex-end;
    }
    .kx-th-check, .kx-td-check { width: 48px; text-align: center !important; }
    .kx-th-idx, .kx-td-idx { width: 42px; text-align: center !important; font-weight: 700; color: #6B7280; }
    .kx-checkbox {
      display: inline-block;
      width: 17px;
      height: 17px;
      border: 2px solid #0F766E;
      border-radius: 4px;
      vertical-align: middle;
      background: #FFFFFF;
    }
    .kx-pack-qty {
      font-size: 16px !important;
      font-weight: 900 !important;
      color: #0F766E !important;
    }
    .kx-pack-summary {
      margin-top: 14px;
      padding: 13px 16px;
      border: 1.5px solid #EBDDBB;
      border-left: 4px solid #0F766E;
      border-radius: 10px;
      background: #FFF9EC;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 12.2px;
      color: #1F2937;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kx-pack-summary-counts {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .kx-pack-sep { color: #F2A007; font-weight: 900; }
    .kx-pack-sign { font-weight: 700; color: #1F2937; }

    /* 4. SHIPPING LABEL (A6 / 100×150mm — SHARED BRAND FAMILY, B&W-SAFE) */
    .kx-shipping-label {
      border: 2px solid #0F766E;
      border-radius: 10px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 515px;
      background: #FFFFFF;
      color: #1F2937;
      overflow: hidden;
    }
    .kx-lbl-brand-head {
      padding: 10px 12px 8px 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      background: #FFFFFF;
    }
    .kx-lbl-brand-left {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 3px;
      min-width: 0;
    }
    .kx-lbl-logo {
      max-height: 26px;
      max-width: 115px;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
    }
    .kx-lbl-store-wordmark {
      font-size: 15px;
      font-weight: 900;
      color: #0F766E;
      line-height: 1.1;
    }
    .kx-lbl-doc-tag {
      font-size: 9.5px;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #0F766E;
    }
    .kx-lbl-brand-right {
      text-align: right;
      flex-shrink: 0;
    }
    .kx-lbl-order-id {
      font-size: 12.5px;
      font-weight: 800;
      color: #1F2937;
    }
    .kx-lbl-date {
      font-size: 9.8px;
      color: #6B7280;
      margin-top: 1px;
    }
    .kx-lbl-brand-rule {
      width: 100%;
    }
    .kx-lbl-rule-teal { height: 3px; background: #0F766E; }
    .kx-lbl-rule-gold { height: 1px; background: #F2A007; }
    .kx-lbl-top {
      padding: 8px 12px 9px 12px;
      border-bottom: 1.5px solid #E5E7EB;
      text-align: center;
    }
    .kx-lbl-top-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      margin-bottom: 6px;
    }
    .kx-lbl-courier {
      font-size: 13.5px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      color: #0F766E;
    }
    .kx-lbl-tracking-pill {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 4px;
      border: 1px solid #EBDDBB;
      background: #FFF9EC;
      color: #1F2937;
    }
    .kx-lbl-barcode {
      display: flex;
      justify-content: center;
    }
    .kx-lbl-recipient {
      margin: 10px 12px;
      padding: 12px 13px;
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      background: #FFF9EC;
      border: 1px solid #EBDDBB;
      border-radius: 8px;
    }
    .kx-lbl-kicker {
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.8px;
      text-transform: uppercase;
      color: #0F766E;
      margin-bottom: 4px;
    }
    .kx-lbl-name {
      font-size: 23px;
      font-weight: 900;
      line-height: 1.2;
      color: #111827;
    }
    .kx-lbl-phone {
      font-size: 22px;
      font-weight: 900;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      letter-spacing: 0.7px;
      margin-top: 6px;
      color: #111827;
    }
    .kx-lbl-address {
      font-size: 14.5px;
      font-weight: 700;
      line-height: 1.42;
      margin-top: 7px;
      color: #1F2937;
    }
    .kx-lbl-cod {
      margin: 0 12px 10px 12px;
      padding: 10px 10px;
      border: 2.5px solid #0F766E;
      border-left: 6px solid #F2A007;
      border-radius: 8px;
      text-align: center;
      background: #FFF9EC;
    }
    .kx-lbl-cod-paid {
      border-color: #0F766E;
      border-left: 6px solid #0F766E;
      background: #E6F4F1;
    }
    .kx-lbl-cod-tag {
      font-size: 9.5px;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #0F766E;
      margin-bottom: 2px;
    }
    .kx-lbl-cod-val {
      font-size: 25px;
      font-weight: 900;
      line-height: 1.15;
      color: #111827;
      font-variant-numeric: tabular-nums;
    }
    .kx-lbl-cod-sub {
      font-size: 10.5px;
      font-weight: 700;
      color: #0F766E;
      margin-top: 2px;
    }
    .kx-lbl-sender {
      padding: 7px 12px;
      border-top: 1.5px solid #E5E7EB;
      background: #FAFAFA;
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 10px;
      color: #374151;
      text-align: center;
    }
    .kx-lbl-sender-name strong { color: #0F766E; }
    .kx-lbl-sender-contact {
      font-size: 9.4px;
      color: #6B7280;
    }

    /* 5. THERMAL RECEIPT (80mm PLAIN B&W MONO) */
    .kx-thermal {
      width: 100%;
      padding: 10px 10px;
      background: #ffffff;
      color: #000000;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Hind Siliguri', monospace;
      font-size: 11.5px;
      line-height: 1.38;
      border: 1px dashed #cbd5e1;
    }
    .kx-th-test {
      text-align: center;
      font-weight: 900;
      font-size: 13px;
      border: 1.5px solid #000000;
      padding: 2px 4px;
      margin-bottom: 6px;
      letter-spacing: 1px;
    }
    .kx-th-center { text-align: center; }
    .kx-th-store { font-size: 16px; font-weight: 900; color: #000000; }
    .kx-th-sub { font-size: 10.5px; color: #000000; }
    .kx-th-doc-title {
      font-size: 11.5px;
      font-weight: 900;
      letter-spacing: 0.08em;
      margin-top: 4px;
      color: #000000;
    }
    .kx-th-rule {
      border-top: 1px dashed #000000;
      margin: 7px 0;
    }
    .kx-th-meta { font-size: 11px; }
    .kx-th-item { margin-bottom: 5px; }
    .kx-th-item-name { font-weight: 700; color: #000000; }
    .kx-th-item-var { font-size: 10px; }
    .kx-th-item-row {
      display: flex;
      justify-content: space-between;
      font-variant-numeric: tabular-nums;
    }
    .kx-th-trow {
      display: flex;
      justify-content: space-between;
      padding: 1.5px 0;
      font-variant-numeric: tabular-nums;
    }
    .kx-th-grand {
      font-weight: 900;
      font-size: 13px;
      border-top: 1px solid #000000;
      margin-top: 3px;
      padding-top: 3px;
    }
    .kx-th-due {
      font-weight: 900;
      font-size: 14px;
      margin-top: 3px;
      padding: 3px 4px;
      border: 1.5px solid #000000;
    }
    .kx-th-barcode {
      display: flex;
      justify-content: center;
      margin: 6px 0 4px 0;
    }
    .kx-th-thanks {
      text-align: center;
      font-weight: 700;
      font-size: 11.5px;
      margin-top: 4px;
    }

    /* 6. COURIER HANDOVER MANIFEST */
    .kx-manifest-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
      padding-bottom: 12px;
      margin-bottom: 14px;
      border-bottom: 2px solid #0f172a;
    }
    .kx-manifest-title {
      font-size: 13px;
      font-weight: 800;
      color: #0F766E;
      margin-top: 2px;
    }
    .kx-manifest-meta { text-align: right; }
    .kx-manifest-courier {
      font-size: 17px;
      font-weight: 900;
      color: #0f172a;
    }
    .kx-manifest-table th {
      background: #0f172a;
      color: #ffffff;
    }
    .kx-manifest-totals td {
      background: #f1f5f9;
      font-weight: 900;
      font-size: 13px;
      border-top: 2px solid #0f172a;
      border-bottom: 2px solid #0f172a;
      padding: 9px 8px;
    }
    .kx-sign-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 44px;
      margin-top: 42px;
    }
    .kx-sign-box { text-align: center; }
    .kx-sign-line {
      border-top: 1.5px solid #0f172a;
      margin-bottom: 6px;
    }
    .kx-sign-label {
      font-size: 11.5px;
      font-weight: 800;
      color: #0f172a;
    }
    .kx-sign-sub {
      font-size: 10.5px;
      color: #64748b;
      margin-top: 2px;
    }

    /* Responsive adjustments for 360px mobile preview ONLY (never affects paper print) */
    @media screen and (max-width: 560px) {
      .kx-a4-unit { padding: 14px 12px; }
      .kx-tpl-brand .kx-inv-header { padding: 12px; flex-direction: column; }
      .kx-tpl-brand .kx-inv-body { padding: 12px; }
      .kx-inv-header, .kx-pack-header, .kx-manifest-header { flex-direction: column; }
      .kx-inv-header-right, .kx-manifest-meta { align-items: flex-start; text-align: left; }
      .kx-meta-grid { grid-template-columns: 1fr; }
      .kx-bottom-split { flex-direction: column; align-items: stretch; }
      .kx-totals-block { width: 100%; }
      .kx-sign-grid { grid-template-columns: 1fr; gap: 28px; }
    }

    /* Exact paper sizing on actual print */
    @media print {
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
      }
      .kx-page-sheet {
        margin: 0 !important;
        box-shadow: none !important;
        max-width: none !important;
        width: 100% !important;
      }
      .kx-a4-unit {
        border: none !important;
        border-radius: 0 !important;
        padding: 0 !important;
      }
      .kx-tpl-brand.kx-a4-unit {
        border: 1px solid #cbd5e1 !important;
      }
      .kx-half-unit {
        height: 134mm;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }
      .kx-thermal {
        border: none !important;
        padding: 0 !important;
      }
      .kx-shipping-label {
        min-height: 141mm;
      }
    }
  `;
}

/**
 * Builds the inner HTML markup for ALL 6 print types from ONE single engine.
 * Used identically inside the React Preview Modal AND inside the Print Iframe.
 */
export function buildUnifiedPrintBodyHtml(options: PrintBuildOptions): string {
  const {
    documentType,
    orders,
    settings,
    products,
    handoverGroups,
    handoverDateIso,
    staffName,
    embeddedImages,
  } = options;
  const lang = resolveActivePrintLanguage(options.language);
  const isBn = lang === 'bn';
  const store = getLiveStoreIdentity(settings);

  if (documentType === 'handover_manifest') {
    const groups =
      handoverGroups && handoverGroups.length > 0
        ? handoverGroups
        : buildDefaultHandoverGroups(orders, lang);

    if (groups.length === 0) {
      return `<div class="kx-print-root"><div class="kx-page-sheet kx-page-a4"><div class="kx-a4-unit" style="text-align:center;color:#64748b;padding:36px;">${
        isBn
          ? 'হ্যান্ডওভারের জন্য কোনো পার্সেল পাওয়া যায়নি।'
          : 'No parcels found for handover.'
      }</div></div></div>`;
    }

    const sheets = groups
      .map(
        (grp) =>
          `<div class="kx-page-sheet kx-page-a4">${renderHandoverManifestUnit(
            grp,
            store,
            handoverDateIso,
            staffName,
            lang
          )}</div>`
      )
      .join('');
    return `<div class="kx-print-root">${sheets}</div>`;
  }

  if (!orders || orders.length === 0) {
    return `<div class="kx-print-root"></div>`;
  }

  if (documentType === 'half_invoice') {
    // Pair orders two-per-A4-sheet with a crisp dashed cut line between them
    const sheets: string[] = [];
    for (let i = 0; i < orders.length; i += 2) {
      const topOrder = orders[i];
      const bottomOrder = orders[i + 1];
      const topHtml = renderCustomerInvoiceUnit(
        topOrder,
        settings,
        products,
        'invoice',
        true,
        lang,
        embeddedImages
      );
      const bottomHtml = bottomOrder
        ? `<div class="kx-cut-line">✂ ${isBn ? 'কাটার দাগ' : 'Cut Line'}</div>${renderCustomerInvoiceUnit(
            bottomOrder,
            settings,
            products,
            'invoice',
            true,
            lang,
            embeddedImages
          )}`
        : '';
      sheets.push(
        `<div class="kx-page-sheet kx-page-a4 kx-half-sheet">${topHtml}${bottomHtml}</div>`
      );
    }
    return `<div class="kx-print-root">${sheets.join('')}</div>`;
  }

  if (documentType === 'invoice' || documentType === 'order_receipt') {
    const kind = documentType === 'order_receipt' ? 'receipt' : 'invoice';
    const sheets = orders
      .map(
        (ord) =>
          `<div class="kx-page-sheet kx-page-a4">${renderCustomerInvoiceUnit(
            ord,
            settings,
            products,
            kind,
            false,
            lang,
            embeddedImages
          )}</div>`
      )
      .join('');
    return `<div class="kx-print-root">${sheets}</div>`;
  }

  if (documentType === 'packing_slip') {
    const sheets = orders
      .map(
        (ord) =>
          `<div class="kx-page-sheet kx-page-a4">${renderPackingSlipUnit(
            ord,
            settings,
            lang,
            embeddedImages
          )}</div>`
      )
      .join('');
    return `<div class="kx-print-root">${sheets}</div>`;
  }

  if (documentType === 'shipping_label') {
    const sheets = orders
      .map(
        (ord) =>
          `<div class="kx-page-sheet kx-page-a6">${renderShippingLabelUnit(
            ord,
            settings,
            lang,
            embeddedImages
          )}</div>`
      )
      .join('');
    return `<div class="kx-print-root">${sheets}</div>`;
  }

  // thermal_receipt
  const sheets = orders
    .map(
      (ord) =>
        `<div class="kx-page-sheet kx-page-thermal">${renderThermalReceiptUnit(ord, store, lang)}</div>`
    )
    .join('');
  return `<div class="kx-print-root">${sheets}</div>`;
}

/**
 * Builds a complete standalone HTML document for clean printing via hidden iframe.
 * Output contains ONLY the document — zero sidebar, zero buttons, zero admin UI.
 */
export function buildStandalonePrintDocument(
  options: PrintBuildOptions,
  documentTitle?: string
): string {
  const lang = resolveActivePrintLanguage(options.language);
  const css = getUnifiedPrintCss(options.documentType);
  const bodyHtml = buildUnifiedPrintBodyHtml(options);
  const title = documentTitle || `KenaX-Print-${options.documentType}`;

  return `<!DOCTYPE html>
<html lang="${lang === 'en' ? 'en' : 'bn'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapePrintHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    html, body { margin: 0; padding: 0; background: #ffffff; }
    ${css}
  </style>
</head>
<body>
  ${bodyHtml}
</body>
</html>`;
}

/**
 * Prints the unified document cleanly via a hidden iframe (sandbox-safe, no window.open).
 * Embeds all product & store logo images into base64 data URIs first, then waits for
 * Bangla fonts & images before triggering the print/PDF dialog.
 */
export async function executeUnifiedPrint(
  options: PrintBuildOptions,
  documentTitle?: string
): Promise<void> {
  if (typeof document === 'undefined') return;
  let embeddedImages = options.embeddedImages;
  if (!embeddedImages && options.documentType !== 'thermal_receipt') {
    embeddedImages = await embedDocumentImagesForOrders(
      options.orders || [],
      options.products,
      options.settings
    );
  }
  const html = buildStandalonePrintDocument({ ...options, embeddedImages }, documentTitle);
  printHtmlInHiddenIframe(html, documentTitle);
}
