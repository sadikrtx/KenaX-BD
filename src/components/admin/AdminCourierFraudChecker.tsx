import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ShieldCheck,
  Search,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Truck,
  Phone,
  User,
  ShoppingBag,
  MessageCircle,
  ExternalLink,
  Clock,
  Info,
  ArrowRight,
  Filter,
  Plug,
} from 'lucide-react';
import {
  CourierFraudReport,
  SiteSettings,
  Order,
  CustomerRecord,
} from '../../types';
import {
  checkCourierFraud,
  formatAdvanceDeliveryMessage,
} from '../../lib/courierFraudService';
import {
  SINGLE_COURIER_REGISTRY,
  computeUnifiedCourierParcelStats,
  getAllRegisteredCouriers,
  isCourierConnectedInHub,
  normalizeCourierBrandName,
  CourierRegistryEntry,
  CourierHubStatusMap,
} from '../../utils/deliveryZoneHelper';
import type { CustomCourierEntry } from '../../lib/integrationCatalogue';
import { useCourierIntegrationStatus } from '../../hooks/useCourierIntegrationStatus';

export type CourierBrandName = string;

export interface AdminCourierFraudCheckerProps {
  siteSettings?: SiteSettings;
  onUpdateSettings?: (newSettings: SiteSettings) => Promise<void> | void;
  canManageSettings?: boolean;
  orders?: Order[];
  customers?: CustomerRecord[];
  initialReport?: CourierFraudReport | null;
  onNavigateToOrdersWithPhone?: (phone: string) => void;
  onNavigateToIntegration?: () => void;
}

export const RECENT_CHECKS_STORAGE_KEY = 'kenax_courier_fraud_recent_checks_v5';
export const MAX_RECENT_CHECKS = 5;

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BN_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function toAsciiDigits(value: string): string {
  return String(value).replace(/[০-৯]/g, (d) => {
    const idx = BN_DIGITS.indexOf(d);
    return idx >= 0 ? String(idx) : d;
  });
}

/**
 * Formats an ISO timestamp or Date into a full Bangla date: দিন + মাস + বছর (and optional সময়).
 */
export function formatBanglaFullDate(isoOrDate?: string | Date, includeTime = true): string {
  if (!isoOrDate) return 'তারিখ নেই';
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return 'তারিখ নেই';

  const day = toBanglaDigits(d.getDate());
  const month = BN_MONTHS[d.getMonth()] || '';
  const year = toBanglaDigits(d.getFullYear());

  if (!includeTime) {
    return `${day} ${month} ${year}`;
  }

  let hours = d.getHours();
  const minutes = toBanglaDigits(String(d.getMinutes()).padStart(2, '0'));
  const period =
    hours < 6
      ? 'রাত'
      : hours < 12
        ? 'সকাল'
        : hours < 15
          ? 'দুপুর'
          : hours < 18
            ? 'বিকাল'
            : 'সন্ধ্যা';
  hours = hours % 12 || 12;
  const hoursBn = toBanglaDigits(String(hours).padStart(2, '0'));

  return `${day} ${month} ${year}, ${period} ${hoursBn}:${minutes}`;
}

/**
 * Validates and normalizes a Bangladeshi mobile number (11 digits starting with 013-019, accepting +880/880 and Bangla digits).
 */
export function validateAndNormalizeBDPhone(rawInput: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const ascii = toAsciiDigits(rawInput || '').trim();
  if (!ascii) {
    return {
      valid: false,
      normalized: '',
      error: 'অনুগ্রহ করে গ্রাহকের ১১ সংখ্যার মোবাইল নম্বর লিখুন।',
    };
  }

  let cleaned = ascii.replace(/[\s\-().]/g, '');
  if (cleaned.startsWith('+880')) {
    cleaned = '0' + cleaned.slice(4);
  } else if (cleaned.startsWith('880') && cleaned.length === 13) {
    cleaned = '0' + cleaned.slice(3);
  }

  if (!/^\d+$/.test(cleaned)) {
    return {
      valid: false,
      normalized: '',
      error: 'মোবাইল নম্বরে শুধুমাত্র সংখ্যা ব্যবহার করুন (যেমন: 017XXXXXXXX)।',
    };
  }

  if (!/^01[3-9]\d{8}$/.test(cleaned)) {
    return {
      valid: false,
      normalized: '',
      error: 'সঠিক ১১ সংখ্যার বাংলাদেশী মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।',
    };
  }

  return {
    valid: true,
    normalized: cleaned,
  };
}

/**
 * Masks a phone number to first 3 + last 2 digits: 017••••••97
 */
export function maskCustomerPhone(phone: string): string {
  const ascii = toAsciiDigits(phone || '').replace(/[^0-9]/g, '');
  let normalized = ascii;
  if (normalized.startsWith('880') && normalized.length === 13) {
    normalized = '0' + normalized.slice(3);
  } else if (normalized.length === 10 && normalized.startsWith('1')) {
    normalized = '0' + normalized;
  }
  if (normalized.length >= 5) {
    const first3 = normalized.slice(0, 3);
    const last2 = normalized.slice(-2);
    return `${first3}••••••${last2}`;
  }
  return '•••';
}

export type RiskBandKey = 'safe' | 'caution' | 'high_risk' | 'no_data';
export type CourierRowDisplayState = 'data' | 'no_data' | 'not_configured';

export interface CourierRowStat {
  courierId: string;
  courierName: CourierBrandName;
  totalOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  successRate: number;
  cancelledRate: number;
  hasData: boolean;
  isConfigured: boolean;
  state: CourierRowDisplayState;
}

export interface FraudEvaluationOptions {
  registeredCouriers?: CourierRegistryEntry[];
  hubStatusMap?: CourierHubStatusMap | null;
  settings?: SiteSettings | null;
  orders?: ReadonlyArray<Order> | null;
  configuredCourierIds?: Set<string> | string[] | null;
}

export interface FraudEvaluationResult {
  bandKey: RiskBandKey;
  bandLabel: 'নিরাপদ' | 'সতর্ক' | 'উচ্চ ঝুঁকি' | 'তথ্য নেই';
  adviceText: string;
  aggregateTotal: number;
  aggregateDelivered: number;
  aggregateCancelled: number;
  overallSuccessRate: number;
  overallCancelRate: number;
  courierRows: CourierRowStat[];
  configuredCourierCount: number;
  noConfiguredCouriers: boolean;
  threshold: number;
  advanceFee: number;
}

export interface ContactActionsVisibility {
  showCall: boolean;
  showWhatsApp: boolean;
}

/**
 * ADDENDUM (FC2): Risk-band governed contact actions ("রিস্ক অনুযায়ী").
 * - নিরাপদ (safe): NO contact buttons
 * - সতর্ক (caution): Call icon ONLY
 * - উচ্চ ঝুঁকি (high_risk): WhatsApp + Call icons
 * - তথ্য নেই (no_data): Call icon ONLY (unless no couriers are configured)
 */
export function getContactActionsForBand(
  bandKey: RiskBandKey,
  noConfiguredCouriers = false
): ContactActionsVisibility {
  if (noConfiguredCouriers) {
    return { showCall: false, showWhatsApp: false };
  }
  switch (bandKey) {
    case 'safe':
      return { showCall: false, showWhatsApp: false };
    case 'caution':
      return { showCall: true, showWhatsApp: false };
    case 'high_risk':
      return { showCall: true, showWhatsApp: true };
    case 'no_data':
    default:
      return { showCall: true, showWhatsApp: false };
  }
}

export function buildTelHref(rawPhone?: string): string {
  if (!rawPhone) return '#';
  const v = validateAndNormalizeBDPhone(rawPhone);
  const norm = v.valid ? v.normalized : toAsciiDigits(rawPhone).replace(/[^0-9+]/g, '');
  return norm ? `tel:${norm}` : '#';
}

export function buildWhatsAppAdvanceHref(
  rawPhone: string,
  customerName: string | null,
  advanceFee: number,
  siteSettings?: SiteSettings | null
): string {
  if (!rawPhone) return '#';
  const v = validateAndNormalizeBDPhone(rawPhone);
  const norm = v.valid ? v.normalized : toAsciiDigits(rawPhone).replace(/[^0-9]/g, '');
  if (!norm) return '#';
  const intlPhone = norm.startsWith('0') ? `88${norm}` : norm;
  const msg = formatAdvanceDeliveryMessage(
    customerName || 'গ্রাহক',
    advanceFee,
    undefined,
    {
      siteName: siteSettings?.siteName || 'KenaX BD',
      bkash: siteSettings?.bkashNumber || siteSettings?.paymentMethods?.bkash?.number,
      nagad: siteSettings?.nagadNumber || siteSettings?.paymentMethods?.nagad?.number,
    }
  );
  return `https://wa.me/${intlPhone}?text=${encodeURIComponent(msg)}`;
}

/**
 * Reads live shared threshold & advance delivery fee from Order Settings (read-only).
 */
export function getSharedFraudSettings(siteSettings?: SiteSettings | null): {
  threshold: number;
  advanceFee: number;
} {
  const rawThreshold =
    siteSettings?.orderSecuritySettings?.courierSuccessRatioThreshold ??
    siteSettings?.fraudAlertThresholdPercent ??
    siteSettings?.fraudRiskThreshold;
  const threshold =
    typeof rawThreshold === 'number' && !Number.isNaN(rawThreshold) && rawThreshold > 0
      ? rawThreshold
      : 70;

  const rawFee =
    siteSettings?.orderSecuritySettings?.advanceDeliveryFeeAmount ??
    siteSettings?.advanceDeliveryFeeAmount ??
    siteSettings?.fraudAdvanceFee;
  const advanceFee =
    typeof rawFee === 'number' && !Number.isNaN(rawFee) && rawFee > 0 ? rawFee : 120;

  return { threshold, advanceFee };
}

/**
 * Merges the single courier registry (SteadFast, Pathao, RedX, Carrybee + custom couriers from
 * Delivery settings) with custom API couriers registered in the Integration tab.
 */
export function buildMergedCourierRegistry(
  siteSettings?: SiteSettings | null,
  hubCustomCouriers?: CustomCourierEntry[] | null
): CourierRegistryEntry[] {
  const baseList = getAllRegisteredCouriers(siteSettings);
  const list: CourierRegistryEntry[] = [...baseList];
  const seenIds = new Set<string>(list.map((c) => c.id.toLowerCase()));
  const seenNames = new Set<string>(list.map((c) => c.name.toLowerCase()));

  if (Array.isArray(hubCustomCouriers)) {
    for (const cc of hubCustomCouriers) {
      const cleanName = String(cc?.name || '').trim();
      const id = String(cc?.id || '').trim();
      if (!cleanName || !id) continue;
      if (seenIds.has(id.toLowerCase()) || seenNames.has(cleanName.toLowerCase())) continue;
      seenIds.add(id.toLowerCase());
      seenNames.add(cleanName.toLowerCase());
      list.push({
        id,
        name: cleanName,
        nameBn: cleanName,
        matchKeys: [cleanName.toLowerCase(), id.toLowerCase()],
        trackingUrlPattern: '',
        portalUrl: '',
        defaultApiBaseUrl: '',
        isCustom: true,
      });
    }
  }

  return list;
}

/**
 * Determines whether a courier has a working integration in the Integration tab's
 * "কুরিয়ার ইন্টিগ্রেশন" group (ADDENDUM FC).
 */
export function isCourierConfiguredForFraudCheck(
  courierId: string,
  options?: FraudEvaluationOptions
): boolean {
  const idRaw = String(courierId || '').trim();
  const idLower = idRaw.toLowerCase();

  if (options?.configuredCourierIds) {
    const set =
      options.configuredCourierIds instanceof Set
        ? options.configuredCourierIds
        : new Set(options.configuredCourierIds.map((x) => String(x).toLowerCase()));
    return set.has(idRaw) || set.has(idLower);
  }

  return isCourierConnectedInHub(
    idRaw,
    options?.settings,
    options?.hubStatusMap,
    options?.orders
  );
}

function matchCourierToRegistry(
  rawCourier: string | undefined,
  registry: CourierRegistryEntry[]
): CourierRegistryEntry | null {
  const raw = String(rawCourier || '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower.includes('kenax') || lower.includes('order history')) {
    return null;
  }

  const canonical = normalizeCourierBrandName(raw);
  const canonicalLower = canonical.toLowerCase();

  for (const reg of registry) {
    if (
      reg.id.toLowerCase() === lower ||
      reg.name.toLowerCase() === lower ||
      (canonicalLower && reg.name.toLowerCase() === canonicalLower) ||
      reg.matchKeys.some((k) => lower.includes(k))
    ) {
      return reg;
    }
  }
  return null;
}

/**
 * Evaluates a CourierFraudReport against the live shared threshold, advance fee,
 * courier registry, and live Integration Hub configured status (ADDENDUM FC).
 * Unconfigured couriers NEVER contribute to the overall aggregate and are marked 'not_configured'.
 */
export function computeFraudEvaluation(
  report: CourierFraudReport,
  threshold: number,
  advanceFee: number,
  options?: FraudEvaluationOptions
): FraudEvaluationResult {
  const registry =
    options?.registeredCouriers && options.registeredCouriers.length > 0
      ? options.registeredCouriers
      : options?.settings
        ? getAllRegisteredCouriers(options.settings)
        : [...SINGLE_COURIER_REGISTRY];

  const breakdownList = Array.isArray(report.courierBreakdown) ? report.courierBreakdown : [];
  const courierMap = new Map<
    string,
    { total: number; delivered: number; cancelled: number }
  >();

  for (const reg of registry) {
    courierMap.set(reg.id, { total: 0, delivered: 0, cancelled: 0 });
  }

  for (const item of breakdownList) {
    const matched = matchCourierToRegistry(item.courier, registry);
    if (!matched) continue;
    const tot = Math.max(0, Number(item.totalOrders || 0));
    const del = Math.max(0, Number(item.deliveredOrders || 0));
    const can = Math.max(0, Number(item.cancelledOrders ?? Math.max(0, tot - del)));
    const prev = courierMap.get(matched.id) || { total: 0, delivered: 0, cancelled: 0 };
    courierMap.set(matched.id, {
      total: prev.total + tot,
      delivered: prev.delivered + del,
      cancelled: prev.cancelled + can,
    });
  }

  // If breakdown was empty but top-level courier parcels exist from a real courier source, attribute to that courier
  const sumFromBreakdown = Array.from(courierMap.values()).reduce((s, v) => s + v.total, 0);
  const topTotal = Math.max(0, Number(report.totalOrders || 0));
  const topDelivered = Math.max(0, Number(report.deliveredOrders || 0));
  const topCancelled = Math.max(
    0,
    Number(report.cancelledOrders ?? report.returnedOrders ?? Math.max(0, topTotal - topDelivered))
  );

  if (sumFromBreakdown === 0 && topTotal > 0) {
    const sourceText = String(report.courierSource || '').trim();
    const isShopFallbackSource =
      sourceText.toLowerCase().includes('kenax') ||
      sourceText.toLowerCase().includes('order history');
    if (!isShopFallbackSource) {
      const inferred =
        matchCourierToRegistry(sourceText, registry) ||
        registry.find((r) => r.id === 'steadfast') ||
        null;
      if (inferred) {
        courierMap.set(inferred.id, {
          total: topTotal,
          delivered: topDelivered,
          cancelled: topCancelled,
        });
      }
    }
  }

  const courierRows: CourierRowStat[] = registry.map((reg) => {
    const isConfigured = isCourierConfiguredForFraudCheck(reg.id, options);
    if (!isConfigured) {
      return {
        courierId: reg.id,
        courierName: reg.name,
        totalOrders: 0,
        deliveredOrders: 0,
        cancelledOrders: 0,
        successRate: 0,
        cancelledRate: 0,
        hasData: false,
        isConfigured: false,
        state: 'not_configured',
      };
    }

    const stat = courierMap.get(reg.id) || { total: 0, delivered: 0, cancelled: 0 };
    const hasData = stat.total > 0;
    const successRate = hasData ? Math.round((stat.delivered / stat.total) * 100) : 0;
    const cancelledRate = hasData
      ? Math.min(100, Math.max(0, Math.round((stat.cancelled / stat.total) * 100)))
      : 0;

    return {
      courierId: reg.id,
      courierName: reg.name,
      totalOrders: stat.total,
      deliveredOrders: stat.delivered,
      cancelledOrders: stat.cancelled,
      successRate,
      cancelledRate,
      hasData,
      isConfigured: true,
      state: hasData ? 'data' : 'no_data',
    };
  });

  const configuredRows = courierRows.filter((r) => r.isConfigured);
  const configuredCourierCount = configuredRows.length;
  const noConfiguredCouriers = configuredCourierCount === 0;

  // ADDENDUM (FC): Aggregate strictly from CONFIGURED couriers only
  const aggregateTotal = configuredRows.reduce((s, r) => s + r.totalOrders, 0);
  const aggregateDelivered = configuredRows.reduce((s, r) => s + r.deliveredOrders, 0);
  const aggregateCancelled = configuredRows.reduce((s, r) => s + r.cancelledOrders, 0);

  const overallSuccessRate =
    aggregateTotal > 0 ? Math.round((aggregateDelivered / aggregateTotal) * 100) : 0;
  const overallCancelRate =
    aggregateTotal > 0
      ? Math.min(100, Math.max(0, Math.round((aggregateCancelled / aggregateTotal) * 100)))
      : 0;

  if (noConfiguredCouriers) {
    return {
      bandKey: 'no_data',
      bandLabel: 'তথ্য নেই',
      adviceText: 'কুরিয়ার তথ্য দেখতে Integration-এ গিয়ে কুরিয়ার সংযুক্ত করুন',
      aggregateTotal: 0,
      aggregateDelivered: 0,
      aggregateCancelled: 0,
      overallSuccessRate: 0,
      overallCancelRate: 0,
      courierRows,
      configuredCourierCount: 0,
      noConfiguredCouriers: true,
      threshold,
      advanceFee,
    };
  }

  if (aggregateTotal === 0) {
    return {
      bandKey: 'no_data',
      bandLabel: 'তথ্য নেই',
      adviceText: 'নতুন নম্বর — প্রয়োজনে ফোনে নিশ্চিত করে নিন',
      aggregateTotal: 0,
      aggregateDelivered: 0,
      aggregateCancelled: 0,
      overallSuccessRate: 0,
      overallCancelRate: 0,
      courierRows,
      configuredCourierCount,
      noConfiguredCouriers: false,
      threshold,
      advanceFee,
    };
  }

  const safeFloor = Math.min(100, threshold + 10);

  if (overallSuccessRate < threshold) {
    return {
      bandKey: 'high_risk',
      bandLabel: 'উচ্চ ঝুঁকি',
      adviceText: `আগে ৳${toBanglaDigits(advanceFee)} অগ্রিম ডেলিভারি চার্জ নিন`,
      aggregateTotal,
      aggregateDelivered,
      aggregateCancelled,
      overallSuccessRate,
      overallCancelRate,
      courierRows,
      configuredCourierCount,
      noConfiguredCouriers: false,
      threshold,
      advanceFee,
    };
  }

  if (overallSuccessRate < safeFloor) {
    return {
      bandKey: 'caution',
      bandLabel: 'সতর্ক',
      adviceText: 'অর্ডার পাঠানোর আগে ফোনে একবার নিশ্চিত করুন',
      aggregateTotal,
      aggregateDelivered,
      aggregateCancelled,
      overallSuccessRate,
      overallCancelRate,
      courierRows,
      configuredCourierCount,
      noConfiguredCouriers: false,
      threshold,
      advanceFee,
    };
  }

  return {
    bandKey: 'safe',
    bandLabel: 'নিরাপদ',
    adviceText: 'নিশ্চিন্তে ডেলিভারি দিন',
    aggregateTotal,
    aggregateDelivered,
    aggregateCancelled,
    overallSuccessRate,
    overallCancelRate,
    courierRows,
    configuredCourierCount,
    noConfiguredCouriers: false,
    threshold,
    advanceFee,
  };
}

/**
 * Selects the "সেরা" courier ID strictly when at least 2 CONFIGURED couriers have real parcel data.
 */
export function selectBestConfiguredCourierId(rows: CourierRowStat[]): string | null {
  const configuredWithData = rows.filter(
    (c) => c.isConfigured && c.hasData && c.totalOrders > 0
  );
  if (configuredWithData.length < 2) return null;
  const sorted = [...configuredWithData].sort((a, b) => {
    if (b.successRate !== a.successRate) return b.successRate - a.successRate;
    return b.totalOrders - a.totalOrders;
  });
  return sorted[0]?.courierId || null;
}

/**
 * Reads and normalizes the capped 5-entry recent checks list from localStorage.
 * Completely separate from per-order aggregates — never modifies orders[].
 */
export function loadCappedRecentChecks(orders?: Order[]): CourierFraudReport[] {
  const mergedByPhone = new Map<string, CourierFraudReport>();

  const considerReport = (rep: CourierFraudReport | null | undefined) => {
    if (!rep || !rep.phone || rep.checkFailed || !rep.checkedAt) return;
    const v = validateAndNormalizeBDPhone(rep.phone);
    const key = v.valid ? v.normalized : rep.phone;
    const existing = mergedByPhone.get(key);
    const incomingTs = Date.parse(rep.checkedAt) || 0;
    const existingTs = existing ? Date.parse(existing.checkedAt) || 0 : -1;
    if (!existing || incomingTs >= existingTs) {
      mergedByPhone.set(key, { ...rep, phone: key });
    }
  };

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(RECENT_CHECKS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && typeof item.phone === 'string') {
              considerReport(item as CourierFraudReport);
            }
          }
        }
      }
    }
  } catch {
    // Ignore storage read error
  }

  if (Array.isArray(orders) && orders.length > 0) {
    for (const order of orders) {
      if (!order) continue;
      if (order.courierFraudReport && order.courierFraudReport.checkedAt && !order.courierFraudReport.checkFailed) {
        considerReport(order.courierFraudReport);
      } else if (order.courierCheckSummary && order.courierCheckSummary.checkedAt) {
        const summary = order.courierCheckSummary;
        const phone =
          order.deliveryMobile || order.customerMobile || order.customerPhone || (order as any).phone || '';
        if (phone) {
          const total = Math.max(0, Number(summary.totalOrders || 0));
          const delivered = Math.max(0, Number(summary.deliveredOrders || 0));
          const cancelled = Math.max(0, Number(summary.cancelledOrders ?? summary.returnedOrders ?? 0));
          considerReport({
            phone,
            totalOrders: total,
            deliveredOrders: delivered,
            cancelledOrders: cancelled,
            returnedOrders: Number(summary.returnedOrders ?? cancelled),
            successRate: Number(summary.successRate || 0),
            cancelledRate: total > 0 ? Math.round((cancelled / total) * 100) : 0,
            riskLevel: (summary.riskLevel as any) || 'unknown',
            courierSource: order.courierName || 'SteadFast',
            checkedAt: summary.checkedAt,
          });
        }
      }
    }
  }

  const sorted = Array.from(mergedByPhone.values())
    .sort((a, b) => (Date.parse(b.checkedAt) || 0) - (Date.parse(a.checkedAt) || 0))
    .slice(0, MAX_RECENT_CHECKS);

  if (sorted.length > 0) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(RECENT_CHECKS_STORAGE_KEY, JSON.stringify(sorted));
      }
    } catch {
      // Ignore storage write error
    }
  }

  return sorted;
}

/**
 * Saves a report into the recent checks history, strictly capped at 5 entries (oldest beyond 5 deleted).
 */
export function saveToCappedRecentChecks(
  report: CourierFraudReport,
  currentList: CourierFraudReport[]
): CourierFraudReport[] {
  const v = validateAndNormalizeBDPhone(report.phone);
  const normPhone = v.valid ? v.normalized : report.phone;
  const normalizedReport: CourierFraudReport = {
    ...report,
    phone: normPhone,
    checkedAt: report.checkedAt || new Date().toISOString(),
  };

  const filtered = currentList.filter((item) => {
    const iv = validateAndNormalizeBDPhone(item.phone);
    const iPhone = iv.valid ? iv.normalized : item.phone;
    return iPhone !== normPhone;
  });

  const next = [normalizedReport, ...filtered].slice(0, MAX_RECENT_CHECKS);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECENT_CHECKS_STORAGE_KEY, JSON.stringify(next));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('kenax:recent-fraud-checks-updated'));
    }
  } catch {
    // Ignore storage error
  }
  return next;
}

/**
 * Looks up customer name and our shop's own order history for a normalized 11-digit BD phone number.
 */
function isFraudCheckTestOrderRecord(o: any): boolean {
  if (!o) return false;
  if (
    o.isTestOrder === true ||
    o.isTest === true ||
    String(o.dataMode || '').toLowerCase() === 'test' ||
    String(o.environment || '').toLowerCase() === 'test'
  ) {
    return true;
  }
  const name = String(o.customerName || o.deliveryName || '').trim().toLowerCase();
  if (/^test(\s|$)/.test(name) || name.includes('test customer') || name.includes('টেস্ট')) {
    return true;
  }
  return false;
}

export function isTestOrZeroRealDeliveryEntry(
  evaluation: FraudEvaluationResult,
  ownShopInfo: {
    isTestCustomerData?: boolean;
    totalOwnOrders?: number;
    realDeliveredOwnOrders?: number;
  }
): boolean {
  if (ownShopInfo.isTestCustomerData) return true;
  if (evaluation.noConfiguredCouriers) return false;
  const hasRealCourierDeliveries = evaluation.aggregateDelivered > 0;
  const hasRealOwnDeliveries = (ownShopInfo.realDeliveredOwnOrders || 0) > 0;
  if (!hasRealCourierDeliveries && !hasRealOwnDeliveries && (ownShopInfo.totalOwnOrders || 0) > 0) {
    return true;
  }
  return false;
}

export function lookupOwnShopCustomerAndOrders(
  normalizedPhone: string,
  orders?: Order[],
  customers?: CustomerRecord[]
): {
  knownCustomerName: string | null;
  totalOwnOrders: number;
  deliveredOwnOrders: number;
  realDeliveredOwnOrders: number;
  cancelledOrReturnedOwnOrders: number;
  activeOwnOrders: number;
  isTestCustomerData: boolean;
} {
  if (!normalizedPhone || normalizedPhone.length < 10) {
    return {
      knownCustomerName: null,
      totalOwnOrders: 0,
      deliveredOwnOrders: 0,
      realDeliveredOwnOrders: 0,
      cancelledOrReturnedOwnOrders: 0,
      activeOwnOrders: 0,
      isTestCustomerData: false,
    };
  }

  const last10 = normalizedPhone.slice(-10);
  let knownCustomerName: string | null = null;
  let isTestCustomerFlag = false;

  if (Array.isArray(customers)) {
    const matchedCustomer = customers.find((c) => {
      const cDigits = toAsciiDigits(String(c.phone || '')).replace(/[^0-9]/g, '');
      return cDigits.length >= 10 && cDigits.slice(-10) === last10;
    });
    if (matchedCustomer) {
      if (matchedCustomer.name?.trim()) {
        knownCustomerName = matchedCustomer.name.trim();
      }
      if (
        (matchedCustomer as any).isTest === true ||
        (matchedCustomer as any).isTestCustomer === true ||
        String((matchedCustomer as any).dataMode || '').toLowerCase() === 'test' ||
        /\btest\b|টেস্ট/i.test(String(matchedCustomer.name || ''))
      ) {
        isTestCustomerFlag = true;
      }
    }
  }

  const matchingOrders = (Array.isArray(orders) ? orders : []).filter((o) => {
    const raw =
      (o as any).customerMobile ||
      (o as any).deliveryMobile ||
      o.customerPhone ||
      (o as any).phone ||
      '';
    const oDigits = toAsciiDigits(String(raw)).replace(/[^0-9]/g, '');
    return oDigits.length >= 10 && oDigits.slice(-10) === last10;
  });

  if (!knownCustomerName && matchingOrders.length > 0) {
    for (const ord of matchingOrders) {
      const nameCandidate = (ord.customerName || (ord as any).deliveryName || '').trim();
      if (nameCandidate) {
        knownCustomerName = nameCandidate;
        break;
      }
    }
  }

  let deliveredOwnOrders = 0;
  let realDeliveredOwnOrders = 0;
  let cancelledOrReturnedOwnOrders = 0;
  let testOrdersCount = 0;

  for (const ord of matchingOrders) {
    const isTestOrd = isFraudCheckTestOrderRecord(ord);
    if (isTestOrd) testOrdersCount += 1;
    const st = String(ord.orderStatus || ord.status || '').toLowerCase();
    if (st === 'delivered' || st === 'completed') {
      deliveredOwnOrders += 1;
      if (!isTestOrd) realDeliveredOwnOrders += 1;
    } else if (st === 'cancelled' || st === 'returned' || st === 'rejected') {
      cancelledOrReturnedOwnOrders += 1;
    }
  }

  const totalOwnOrders = matchingOrders.length;
  const activeOwnOrders = Math.max(
    0,
    totalOwnOrders - deliveredOwnOrders - cancelledOrReturnedOwnOrders
  );
  const allMatchedOrdersAreTest = totalOwnOrders > 0 && testOrdersCount === totalOwnOrders;
  const isTestCustomerData =
    isTestCustomerFlag ||
    allMatchedOrdersAreTest ||
    /\btest\b|টেস্ট/i.test(String(knownCustomerName || ''));

  return {
    knownCustomerName,
    totalOwnOrders,
    deliveredOwnOrders,
    realDeliveredOwnOrders,
    cancelledOrReturnedOwnOrders,
    activeOwnOrders,
    isTestCustomerData,
  };
}

export interface CourierFraudCheckSharedViewProps {
  siteSettings?: SiteSettings;
  orders?: Order[];
  customers?: CustomerRecord[];
  activeReport: CourierFraudReport | null;
  onReportChange: (report: CourierFraudReport) => void;
  selectedCourierId: string | null;
  onSelectCourierId?: (courierId: string | null) => void;
  onNavigateToOrdersWithPhone?: (phone: string) => void;
  onNavigateToIntegration?: () => void;
  onOpenFullPageWithReport?: (report: CourierFraudReport) => void;
  hubStatusMap?: CourierHubStatusMap;
  hubCustomCouriers?: CustomCourierEntry[];
  compact?: boolean;
}

/**
 * Shared Check Input + Result Component used by both the main Courier Fraud Checker page
 * and the compact Header Quick-Check Popup (Section 7 + ADDENDUM FC2) so check logic is never duplicated.
 */
export const CourierFraudCheckSharedView: React.FC<CourierFraudCheckSharedViewProps> = ({
  siteSettings,
  orders,
  customers,
  activeReport,
  onReportChange,
  selectedCourierId,
  onSelectCourierId,
  onNavigateToOrdersWithPhone,
  onNavigateToIntegration,
  onOpenFullPageWithReport,
  hubStatusMap: externalHubStatusMap,
  hubCustomCouriers: externalHubCustomCouriers,
  compact = false,
}) => {
  const internalHub = useCourierIntegrationStatus();
  const hubStatusMap =
    externalHubStatusMap !== undefined ? externalHubStatusMap : internalHub.hubStatusMap;
  const hubCustomCouriers =
    externalHubCustomCouriers !== undefined
      ? externalHubCustomCouriers
      : internalHub.hubCustomCouriers;

  const [phoneInput, setPhoneInput] = useState<string>(activeReport?.phone || '');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState<boolean>(false);

  useEffect(() => {
    if (activeReport?.phone) {
      setPhoneInput(activeReport.phone);
      setValidationError(null);
      setApiError(null);
    }
  }, [activeReport]);

  useEffect(() => {
    try {
      const prefill = sessionStorage.getItem('kenax_prefill_fraud_phone');
      if (prefill) {
        setPhoneInput(prefill);
        sessionStorage.removeItem('kenax_prefill_fraud_phone');
      }
    } catch {}
  }, []);

  const { threshold, advanceFee } = useMemo(
    () => getSharedFraudSettings(siteSettings),
    [siteSettings]
  );

  const registeredCouriers = useMemo(
    () => buildMergedCourierRegistry(siteSettings, hubCustomCouriers),
    [siteSettings, hubCustomCouriers]
  );

  const evalOptions = useMemo<FraudEvaluationOptions>(
    () => ({
      registeredCouriers,
      hubStatusMap,
      settings: siteSettings,
      orders,
    }),
    [registeredCouriers, hubStatusMap, siteSettings, orders]
  );

  const configuredCount = useMemo(
    () =>
      registeredCouriers.filter((c) => isCourierConfiguredForFraudCheck(c.id, evalOptions))
        .length,
    [registeredCouriers, evalOptions]
  );

  const handleRunCheck = useCallback(
    async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      setApiError(null);

      const validation = validateAndNormalizeBDPhone(phoneInput);
      if (!validation.valid) {
        setValidationError(validation.error || 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।');
        return;
      }

      setValidationError(null);
      setPhoneInput(validation.normalized);

      // ADDENDUM (FC): If zero couriers are configured, do not fabricate results — record empty check cleanly
      if (configuredCount === 0 && !internalHub.loading) {
        const noCourierReport: CourierFraudReport = {
          phone: validation.normalized,
          totalOrders: 0,
          deliveredOrders: 0,
          cancelledOrders: 0,
          returnedOrders: 0,
          successRate: 0,
          cancelledRate: 0,
          riskLevel: 'unknown',
          courierSource: 'unconfigured',
          courierBreakdown: [],
          checkedAt: new Date().toISOString(),
        };
        onReportChange(noCourierReport);
        return;
      }

      setIsChecking(true);

      try {
        const result = await checkCourierFraud(validation.normalized, {
          forceFresh: true,
          throwOnError: true,
        });

        const normalizedReport: CourierFraudReport = {
          ...result,
          phone: validation.normalized,
          checkedAt: result.checkedAt || new Date().toISOString(),
        };

        onReportChange(normalizedReport);
      } catch {
        setApiError(
          'কুরিয়ার সার্ভার থেকে এই মুহূর্তে তথ্য আনা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।'
        );
      } finally {
        setIsChecking(false);
      }
    },
    [phoneInput, configuredCount, internalHub.loading, onReportChange]
  );

  const evaluation = useMemo(() => {
    if (!activeReport) return null;
    return computeFraudEvaluation(activeReport, threshold, advanceFee, evalOptions);
  }, [activeReport, threshold, advanceFee, evalOptions]);

  const ownShopInfo = useMemo(() => {
    if (!activeReport?.phone) {
      return {
        knownCustomerName: null,
        totalOwnOrders: 0,
        deliveredOwnOrders: 0,
        realDeliveredOwnOrders: 0,
        cancelledOrReturnedOwnOrders: 0,
        activeOwnOrders: 0,
        isTestCustomerData: false,
      };
    }
    const v = validateAndNormalizeBDPhone(activeReport.phone);
    const norm = v.valid ? v.normalized : activeReport.phone;
    return lookupOwnShopCustomerAndOrders(norm, orders, customers);
  }, [activeReport?.phone, orders, customers]);

  const isTestDataProfile = useMemo(
    () => (evaluation ? isTestOrZeroRealDeliveryEntry(evaluation, ownShopInfo) : false),
    [evaluation, ownShopInfo]
  );

  const visibleCourierRows = useMemo(() => {
    if (!evaluation) return [];
    if (!selectedCourierId || compact) return evaluation.courierRows;
    return evaluation.courierRows.filter((r) => r.courierId === selectedCourierId);
  }, [evaluation, selectedCourierId, compact]);

  const telHref = useMemo(
    () => buildTelHref(activeReport?.phone),
    [activeReport?.phone]
  );

  const whatsappDraftUrl = useMemo(() => {
    if (!activeReport?.phone) return '#';
    return buildWhatsAppAdvanceHref(
      activeReport.phone,
      ownShopInfo.knownCustomerName,
      advanceFee,
      siteSettings
    );
  }, [activeReport?.phone, ownShopInfo.knownCustomerName, advanceFee, siteSettings]);

  const getBandColorClasses = (bandKey: RiskBandKey) => {
    switch (bandKey) {
      case 'safe':
        return {
          cardBorder: 'border-emerald-200',
          badgeBg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
          percentText: 'text-emerald-700',
          adviceBox: 'bg-emerald-50/70 border-emerald-200 text-emerald-900',
          icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />,
        };
      case 'caution':
        return {
          cardBorder: 'border-amber-200',
          badgeBg: 'bg-amber-50 text-amber-800 border-amber-200',
          percentText: 'text-amber-700',
          adviceBox: 'bg-amber-50/70 border-amber-200 text-amber-900',
          icon: <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0" />,
        };
      case 'high_risk':
        return {
          cardBorder: 'border-red-200',
          badgeBg: 'bg-red-50 text-red-700 border-red-200',
          percentText: 'text-red-700',
          adviceBox: 'bg-red-50/70 border-red-200 text-red-900',
          icon: <XCircle className="w-4 h-4 text-red-600 shrink-0" />,
        };
      case 'no_data':
      default:
        return {
          cardBorder: 'border-slate-200',
          badgeBg: 'bg-slate-100 text-slate-700 border-slate-200',
          percentText: 'text-slate-600',
          adviceBox: 'bg-slate-100/80 border-slate-200 text-slate-800',
          icon: <Info className="w-4 h-4 text-slate-500 shrink-0" />,
        };
    }
  };

  /* --------------------------------------------------------------------------
   * COMPACT MODE (ADDENDUM FC2 — Small Header Quick-Check Dropdown / Sheet)
   * ------------------------------------------------------------------------ */
  if (compact) {
    const style = evaluation ? getBandColorClasses(evaluation.bandKey) : null;
    const contactActions = evaluation
      ? getContactActionsForBand(evaluation.bandKey, evaluation.noConfiguredCouriers)
      : { showCall: false, showWhatsApp: false };

    return (
      <div className="space-y-3">
        {/* Compact Search Input */}
        <form onSubmit={handleRunCheck} noValidate className="space-y-2">
          <div className="flex items-stretch gap-2">
            <div className="relative flex-1 min-w-0">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="quick-fraud-phone-input"
                type="tel"
                inputMode="numeric"
                value={phoneInput}
                onChange={(e) => {
                  setPhoneInput(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="017XXXXXXXX"
                aria-label="গ্রাহকের মোবাইল নম্বর"
                className={`w-full min-h-[44px] pl-9 pr-3 py-2 text-sm font-semibold text-slate-900 bg-white border rounded-xl focus:outline-none transition-colors ${
                  validationError
                    ? 'border-red-400 focus:border-red-600 focus:ring-2 focus:ring-red-500/15'
                    : 'border-slate-300 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15'
                }`}
              />
            </div>
            <button
              type="submit"
              disabled={isChecking}
              className="min-h-[44px] px-4 py-2 rounded-full bg-[#0F766E] hover:bg-[#0D665F] disabled:opacity-60 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors shrink-0 cursor-pointer"
            >
              {isChecking ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              <span>{isChecking ? 'যাচাই...' : 'যাচাই করুন'}</span>
            </button>
          </div>

          {validationError && (
            <p role="alert" className="text-xs font-medium text-red-600 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{validationError}</span>
            </p>
          )}
          {apiError && (
            <p role="alert" className="text-xs font-medium text-red-600 flex items-center gap-1">
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{apiError}</span>
            </p>
          )}
        </form>

        {/* Compact Result (NO own-store history inside popup) */}
        {activeReport && evaluation && style && (
          <div className={`bg-white rounded-xl border ${style.cardBorder} p-3 space-y-2.5`}>
            {/* Band Chip + Overall % */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-800 tabular-nums truncate">
                  {activeReport.phone}
                </div>
                {ownShopInfo.knownCustomerName && (
                  <div className="text-[11px] font-medium text-slate-500 truncate">
                    {ownShopInfo.knownCustomerName}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!evaluation.noConfiguredCouriers && evaluation.bandKey !== 'no_data' && !isTestDataProfile && (
                  <span
                    className={`text-lg font-extrabold tabular-nums ${style.percentText}`}
                  >
                    {toBanglaDigits(evaluation.overallSuccessRate)}%
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                    isTestDataProfile
                      ? 'bg-amber-50 text-amber-900 border-amber-200'
                      : style.badgeBg
                  }`}
                >
                  {isTestDataProfile ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  ) : (
                    style.icon
                  )}
                  <span>
                    {isTestDataProfile
                      ? 'টেস্ট ডেটা — আসল ডেলিভারি হয়নি'
                      : evaluation.noConfiguredCouriers
                        ? 'কনফিগার করা নেই'
                        : evaluation.bandLabel}
                  </span>
                </span>
              </div>
            </div>

            {/* No Configured Couriers Notice OR Compact Per-Courier 1-line List */}
            {evaluation.noConfiguredCouriers ? (
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700">
                  কোনো কুরিয়ার কনফিগার করা নেই
                </span>
                {onNavigateToIntegration && (
                  <button
                    type="button"
                    onClick={onNavigateToIntegration}
                    className="text-xs font-bold text-[#0F766E] hover:underline shrink-0 cursor-pointer"
                  >
                    Integration-এ যান
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {visibleCourierRows.map((row) => (
                  <div
                    key={row.courierId}
                    className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-semibold text-slate-800 truncate">
                      {row.courierName}
                    </span>

                    {row.state === 'data' ? (
                      <span className="font-semibold tabular-nums shrink-0 text-slate-700">
                        <span className="text-emerald-700">
                          সফল {toBanglaDigits(row.successRate)}%
                        </span>
                        <span className="mx-1 text-slate-300">·</span>
                        <span className="text-red-600">
                          বাতিল {toBanglaDigits(row.cancelledRate)}%
                        </span>
                      </span>
                    ) : row.state === 'no_data' ? (
                      <span className="text-[11px] font-medium text-slate-400 shrink-0">
                        তথ্য নেই
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 shrink-0">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-semibold">
                          কনফিগার করা নেই
                        </span>
                        {onNavigateToIntegration && (
                          <button
                            type="button"
                            onClick={onNavigateToIntegration}
                            className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                          >
                            Integration-এ যান
                          </button>
                        )}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* One-line করণীয় + Risk-Band Icon-Only Contact Actions */}
            <div
              className={`rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 ${style.adviceBox}`}
            >
              <div className="text-xs font-bold leading-snug min-w-0">
                <span className="mr-1">করণীয়:</span>
                <span>{evaluation.adviceText}</span>
              </div>

              {(contactActions.showCall || contactActions.showWhatsApp) && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {contactActions.showWhatsApp && (
                    <a
                      href={whatsappDraftUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="হোয়াটসঅ্যাপ মেসেজ"
                      title="হোয়াটসঅ্যাপ মেসেজ"
                      className="min-h-[40px] min-w-[40px] rounded-lg bg-[#0F766E] hover:bg-[#0D665F] text-white flex items-center justify-center transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </a>
                  )}
                  {contactActions.showCall && (
                    <a
                      href={telHref}
                      aria-label="কল করুন"
                      title="কল করুন"
                      className="min-h-[40px] min-w-[40px] rounded-lg bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 flex items-center justify-center transition-colors"
                    >
                      <Phone className="w-4 h-4 text-[#0F766E]" />
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Action: বিস্তারিত দেখুন */}
            {onOpenFullPageWithReport && (
              <button
                type="button"
                onClick={() => onOpenFullPageWithReport(activeReport)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#FFF9EC] hover:bg-[#F5ECD4] text-[#0F766E] border border-[#EAE0C8] text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>বিস্তারিত দেখুন</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  /* --------------------------------------------------------------------------
   * FULL PAGE MODE (Sections 1 & 2 + ADDENDUM FC + ADDENDUM FC2)
   * ------------------------------------------------------------------------ */
  return (
    <div className="space-y-4">
      {/* SECTION 1 — THE CHECK */}
      <div className="bg-white rounded-2xl border border-[#EAE0C8] shadow-2xs p-4 sm:p-6">
        <form onSubmit={handleRunCheck} noValidate className="max-w-2xl mx-auto">
          <label
            htmlFor="main-fraud-phone-input"
            className="block text-sm font-semibold text-slate-800 mb-2"
          >
            গ্রাহকের মোবাইল নম্বর
          </label>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="main-fraud-phone-input"
                type="tel"
                inputMode="numeric"
                value={phoneInput}
                onChange={(e) => {
                  setPhoneInput(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="017XXXXXXXX"
                className={`w-full min-h-[46px] pl-10 pr-4 py-2.5 text-base font-medium text-slate-900 bg-white border rounded-xl focus:outline-none transition-colors ${
                  validationError
                    ? 'border-red-400 focus:border-red-600 focus:ring-2 focus:ring-red-500/15'
                    : 'border-slate-300 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15'
                }`}
              />
            </div>
            <button
              type="submit"
              disabled={isChecking}
              className="min-h-[46px] px-6 py-2.5 rounded-full bg-[#0F766E] hover:bg-[#0D665F] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shrink-0 cursor-pointer"
            >
              {isChecking ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>যাচাই করা হচ্ছে...</span>
                </>
              ) : (
                <>
                  <Search className="w-4 h-4" />
                  <span>যাচাই করুন</span>
                </>
              )}
            </button>
          </div>

          {validationError && (
            <p
              role="alert"
              className="mt-2.5 text-sm font-medium text-red-600 flex items-center gap-1.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </p>
          )}

          {apiError && (
            <p
              role="alert"
              className="mt-2.5 text-sm font-medium text-red-600 flex items-center gap-1.5"
            >
              <XCircle className="w-4 h-4 shrink-0" />
              <span>{apiError}</span>
            </p>
          )}
        </form>
      </div>

      {/* SECTION 2 — THE RESULT */}
      {activeReport &&
        evaluation &&
        (() => {
          const style = getBandColorClasses(evaluation.bandKey);
          const contactActions = getContactActionsForBand(
            evaluation.bandKey,
            evaluation.noConfiguredCouriers
          );
          const showHighRiskOrdersBtn =
            evaluation.bandKey === 'high_risk' &&
            !evaluation.noConfiguredCouriers &&
            ownShopInfo.totalOwnOrders > 0 &&
            Boolean(onNavigateToOrdersWithPhone);

          return (
            <div
              className={`bg-white rounded-2xl border ${style.cardBorder} shadow-2xs p-4 sm:p-6 space-y-5`}
            >
              {/* Top Header: Checked Number, Known Customer Name, Risk Band Badge */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight tabular-nums">
                      {activeReport.phone}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs sm:text-sm font-bold border ${
                        isTestDataProfile
                          ? 'bg-amber-50 text-amber-900 border-amber-200'
                          : style.badgeBg
                      }`}
                    >
                      {isTestDataProfile ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      ) : (
                        style.icon
                      )}
                      <span>
                        {isTestDataProfile
                          ? 'টেস্ট ডেটা — আসল ডেলিভারি হয়নি'
                          : evaluation.noConfiguredCouriers
                            ? 'কনফিগার করা নেই'
                            : evaluation.bandLabel}
                      </span>
                    </span>
                  </div>

                  {ownShopInfo.knownCustomerName && (
                    <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700 pt-0.5">
                      <User className="w-4 h-4 text-[#0F766E] shrink-0" />
                      <span>গ্রাহকের নাম:</span>
                      <span className="font-semibold text-slate-900">
                        {ownShopInfo.knownCustomerName}
                      </span>
                    </div>
                  )}
                </div>

                <div className="text-xs text-slate-500 flex items-center gap-1.5 shrink-0">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>{formatBanglaFullDate(activeReport.checkedAt, true)}</span>
                </div>
              </div>

              {/* State 0: ZERO Configured Couriers (ADDENDUM FC) */}
              {evaluation.noConfiguredCouriers ? (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start sm:items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-slate-200/80 text-slate-600 flex items-center justify-center shrink-0">
                      <Plug className="w-4 h-4" />
                    </span>
                    <p className="text-sm sm:text-base font-semibold text-slate-800">
                      কোনো কুরিয়ার ইন্টিগ্রেশন কনফিগার করা নেই
                    </p>
                  </div>
                  {onNavigateToIntegration && (
                    <button
                      type="button"
                      onClick={onNavigateToIntegration}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D665F] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                    >
                      <span>Integration-এ যান</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : evaluation.bandKey === 'no_data' ? (
                /* State (b): Configured Couriers Exist, No History For This Number */
                <div className="space-y-4">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 text-center">
                    <p className="text-base sm:text-lg font-semibold text-slate-700">
                      এই নম্বরের কোনো ডেলিভারি ইতিহাস পাওয়া যায়নি
                    </p>
                  </div>

                  {/* Per-Courier Breakdown showing configured ("তথ্য নেই") vs unconfigured ("কনফিগার করা নেই") */}
                  <div className="bg-white border border-slate-200/80 rounded-xl p-4">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="text-sm font-bold text-slate-800">
                        কুরিয়ার-ভিত্তিক অবস্থা
                      </span>
                      {selectedCourierId && onSelectCourierId && (
                        <button
                          type="button"
                          onClick={() => onSelectCourierId(null)}
                          className="text-xs font-semibold text-[#0F766E] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Filter className="w-3.5 h-3.5" />
                          <span>সব কুরিয়ার দেখুন</span>
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-slate-100">
                      {visibleCourierRows.map((row) => (
                        <div
                          key={row.courierId}
                          className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2 text-sm"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Truck className="w-4 h-4 text-[#0F766E] shrink-0" />
                            <span className="font-semibold text-slate-800 truncate">
                              {row.courierName}
                            </span>
                          </div>

                          {row.state === 'not_configured' ? (
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-xs font-semibold">
                                কনফিগার করা নেই
                              </span>
                              {onNavigateToIntegration && (
                                <button
                                  type="button"
                                  onClick={onNavigateToIntegration}
                                  className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                                >
                                  Integration-এ যান
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs font-medium text-slate-400">
                              তথ্য নেই
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                /* State (a): Configured Courier History Exists */
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
                  {/* Big Honest Overall Success % Figure */}
                  <div className="md:col-span-5 bg-slate-50/80 border border-slate-200/80 rounded-xl p-4 sm:p-5 flex flex-col justify-between">
                    <div>
                      <div className="text-xs font-semibold text-slate-600">
                        সামগ্রিক ডেলিভারি সাফল্যের হার
                      </div>
                      <div
                        className={`text-4xl sm:text-5xl font-extrabold tracking-tight tabular-nums mt-2 ${style.percentText}`}
                      >
                        {toBanglaDigits(evaluation.overallSuccessRate)}%
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-200/80 grid grid-cols-3 gap-2 text-center">
                      <div>
                        <div className="text-xs text-slate-500">মোট পার্সেল</div>
                        <div className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                          {toBanglaDigits(evaluation.aggregateTotal)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">সফল ডেলিভারি</div>
                        <div className="text-sm sm:text-base font-bold text-emerald-700 tabular-nums">
                          {toBanglaDigits(evaluation.aggregateDelivered)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">বাতিল/রিটার্ন</div>
                        <div className="text-sm sm:text-base font-bold text-red-600 tabular-nums">
                          {toBanglaDigits(evaluation.aggregateCancelled)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Per-Courier Breakdown */}
                  <div className="md:col-span-7 bg-white border border-slate-200/80 rounded-xl p-4 flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="text-sm font-bold text-slate-800">
                        কুরিয়ার-ভিত্তিক হিসাব
                      </span>
                      {selectedCourierId && onSelectCourierId && (
                        <button
                          type="button"
                          onClick={() => onSelectCourierId(null)}
                          className="text-xs font-semibold text-[#0F766E] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Filter className="w-3.5 h-3.5" />
                          <span>সব কুরিয়ার দেখুন</span>
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-slate-100">
                      {visibleCourierRows.map((row) => (
                        <div
                          key={row.courierId}
                          className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2 text-sm"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Truck className="w-4 h-4 text-[#0F766E] shrink-0" />
                            <span className="font-semibold text-slate-800 truncate">
                              {row.courierName}
                            </span>
                          </div>

                          {row.state === 'data' ? (
                            <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-2.5 text-xs sm:text-sm tabular-nums">
                              <span className="text-slate-600 font-medium">
                                সফল/মোট:{' '}
                                <strong className="text-slate-900">
                                  {toBanglaDigits(row.deliveredOrders)}/
                                  {toBanglaDigits(row.totalOrders)}
                                </strong>
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 font-semibold">
                                সফল {toBanglaDigits(row.successRate)}%
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-red-50 text-red-700 font-semibold">
                                বাতিল {toBanglaDigits(row.cancelledRate)}%
                              </span>
                            </div>
                          ) : row.state === 'no_data' ? (
                            <span className="text-xs font-medium text-slate-400">
                              তথ্য নেই
                            </span>
                          ) : (
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-xs font-semibold">
                                কনফিগার করা নেই
                              </span>
                              {onNavigateToIntegration && (
                                <button
                                  type="button"
                                  onClick={onNavigateToIntegration}
                                  className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                                >
                                  Integration-এ যান
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Our Shop's OWN Order History for this Phone Number */}
              <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-800 mb-2">
                  <span className="w-7 h-7 rounded-lg bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-3.5 h-3.5" />
                  </span>
                  <span>আমাদের দোকানে অর্ডার ইতিহাস</span>
                </div>

                {ownShopInfo.totalOwnOrders === 0 ? (
                  <p className="text-sm text-slate-600">
                    আমাদের দোকানে এই নম্বরের কোনো আগের অর্ডার নেই
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700 tabular-nums">
                    <div>
                      মোট অর্ডার:{' '}
                      <strong className="text-slate-900">
                        {toBanglaDigits(ownShopInfo.totalOwnOrders)} টি
                      </strong>
                    </div>
                    <div>
                      সফল ডেলিভারি:{' '}
                      <strong className="text-emerald-700">
                        {toBanglaDigits(ownShopInfo.deliveredOwnOrders)} টি
                      </strong>
                    </div>
                    <div>
                      বাতিল/রিটার্ন:{' '}
                      <strong className="text-red-600">
                        {toBanglaDigits(ownShopInfo.cancelledOrReturnedOwnOrders)} টি
                      </strong>
                    </div>
                    {ownShopInfo.activeOwnOrders > 0 && (
                      <div>
                        চলমান:{' '}
                        <strong className="text-[#0F766E]">
                          {toBanglaDigits(ownShopInfo.activeOwnOrders)} টি
                        </strong>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* State (c): One-Line করণীয় Advice + Risk-Band Contact Actions (ADDENDUM FC2) */}
              {!evaluation.noConfiguredCouriers && (
                <div
                  className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${style.adviceBox}`}
                >
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                    {style.icon}
                    <div className="text-sm sm:text-base font-bold">
                      <span className="mr-1.5">করণীয়:</span>
                      <span>{evaluation.adviceText}</span>
                    </div>
                  </div>

                  {(contactActions.showWhatsApp ||
                    contactActions.showCall ||
                    showHighRiskOrdersBtn) && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {contactActions.showWhatsApp && (
                        <a
                          href={whatsappDraftUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="হোয়াটসঅ্যাপ মেসেজ"
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D665F] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                        >
                          <MessageCircle className="w-4 h-4 shrink-0" />
                          <span>হোয়াটসঅ্যাপ</span>
                        </a>
                      )}

                      {contactActions.showCall && (
                        <a
                          href={telHref}
                          aria-label="কল করুন"
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                        >
                          <Phone className="w-4 h-4 text-[#0F766E] shrink-0" />
                          <span>কল করুন</span>
                        </a>
                      )}

                      {showHighRiskOrdersBtn && onNavigateToOrdersWithPhone && (
                        <button
                          type="button"
                          onClick={() => onNavigateToOrdersWithPhone(activeReport.phone)}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <span>এই নম্বরের অর্ডারগুলো</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}
    </div>
  );
};

export const AdminCourierFraudChecker: React.FC<AdminCourierFraudCheckerProps> = ({
  siteSettings,
  orders = [],
  customers = [],
  initialReport = null,
  onNavigateToOrdersWithPhone,
  onNavigateToIntegration,
}) => {
  const { hubStatusMap, hubCustomCouriers } = useCourierIntegrationStatus();

  const [recentChecks, setRecentChecks] = useState<CourierFraudReport[]>(() =>
    loadCappedRecentChecks(orders)
  );
  const [activeReport, setActiveReport] = useState<CourierFraudReport | null>(
    () => initialReport || null
  );
  const [selectedCourierId, setSelectedCourierId] = useState<string | null>(null);

  useEffect(() => {
    if (initialReport) {
      setActiveReport(initialReport);
      setRecentChecks((prev) => saveToCappedRecentChecks(initialReport, prev));
    }
  }, [initialReport]);

  useEffect(() => {
    const handleSync = () => {
      setRecentChecks(loadCappedRecentChecks(orders));
    };
    window.addEventListener('kenax:recent-fraud-checks-updated', handleSync);
    return () => window.removeEventListener('kenax:recent-fraud-checks-updated', handleSync);
  }, [orders]);

  const { threshold, advanceFee } = useMemo(
    () => getSharedFraudSettings(siteSettings),
    [siteSettings]
  );

  const registeredCouriers = useMemo(
    () => buildMergedCourierRegistry(siteSettings, hubCustomCouriers),
    [siteSettings, hubCustomCouriers]
  );

  const evalOptions = useMemo<FraudEvaluationOptions>(
    () => ({
      registeredCouriers,
      hubStatusMap,
      settings: siteSettings,
      orders,
    }),
    [registeredCouriers, hubStatusMap, siteSettings, orders]
  );

  const handleNewReport = useCallback((report: CourierFraudReport) => {
    setActiveReport(report);
    if (!report.checkFailed && report.checkedAt) {
      setRecentChecks((prev) => saveToCappedRecentChecks(report, prev));
    }
  }, []);

  // SECTION 3 — Per-Courier Overview across the unified courier connection & booked parcel record
  const perCourierOverview = useMemo<CourierRowStat[]>(() => {
    if (activeReport) {
      return computeFraudEvaluation(activeReport, threshold, advanceFee, evalOptions)
        .courierRows;
    }

    // Single source of truth for booked parcel counts (matches Delivery & Courier Ledger identically)
    const unifiedParcelStats = computeUnifiedCourierParcelStats(orders, siteSettings);

    return registeredCouriers.map((reg): CourierRowStat => {
      const isConfigured = isCourierConfiguredForFraudCheck(reg.id, evalOptions);
      if (!isConfigured) {
        return {
          courierId: reg.id,
          courierName: reg.name,
          totalOrders: 0,
          deliveredOrders: 0,
          cancelledOrders: 0,
          successRate: 0,
          cancelledRate: 0,
          hasData: false,
          isConfigured: false,
          state: 'not_configured',
        };
      }
      const booked = unifiedParcelStats[reg.id.toLowerCase()] || {
        bookedCount: 0,
        deliveredCount: 0,
        returnedCount: 0,
        cancelledCount: 0,
        inTransitCount: 0,
      };
      const total = booked.bookedCount;
      const delivered = booked.deliveredCount;
      const cancelled = booked.returnedCount + booked.cancelledCount;
      const hasData = total > 0;
      const completed = delivered + cancelled;
      const successRate = completed > 0 ? Math.round((delivered / completed) * 100) : 0;
      const cancelledRate =
        completed > 0 ? Math.min(100, Math.max(0, Math.round((cancelled / completed) * 100))) : 0;
      return {
        courierId: reg.id,
        courierName: reg.name,
        totalOrders: total,
        deliveredOrders: delivered,
        cancelledOrders: cancelled,
        successRate,
        cancelledRate,
        hasData,
        isConfigured: true,
        state: hasData ? 'data' : 'no_data',
      };
    });
  }, [activeReport, threshold, advanceFee, registeredCouriers, evalOptions, orders, siteSettings]);

  // "সেরা" badge strictly when >= 2 CONFIGURED couriers have real parcel data
  const bestCourierId = useMemo(
    () => selectBestConfiguredCourierId(perCourierOverview),
    [perCourierOverview]
  );

  const getBandChipClasses = (bandKey: RiskBandKey) => {
    switch (bandKey) {
      case 'safe':
        return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      case 'caution':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'high_risk':
        return 'bg-red-50 text-red-700 border-red-200';
      case 'no_data':
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF9EC] rounded-2xl p-3 sm:p-6 space-y-6 text-slate-900 max-w-full overflow-x-hidden">
      {/* Page Heading — Single Heading in Bangla Matching Sidebar Name, Zero Subtitles */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            কুরিয়ার ফ্রড চেকার
          </h1>
        </div>
      </div>

      {/* SECTION 1 & SECTION 2 — THE CHECK & THE RESULT */}
      <CourierFraudCheckSharedView
        siteSettings={siteSettings}
        orders={orders}
        customers={customers}
        activeReport={activeReport}
        onReportChange={handleNewReport}
        selectedCourierId={selectedCourierId}
        onSelectCourierId={setSelectedCourierId}
        onNavigateToOrdersWithPhone={onNavigateToOrdersWithPhone}
        onNavigateToIntegration={onNavigateToIntegration}
        hubStatusMap={hubStatusMap}
        hubCustomCouriers={hubCustomCouriers}
      />

      {/* SECTION 3 — PER-COURIER OVERVIEW */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <Truck className="w-4 h-4" />
            </span>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              কুরিয়ার পারফরম্যান্স সারসংক্ষেপ
            </h2>
          </div>
          {selectedCourierId && (
            <button
              type="button"
              onClick={() => setSelectedCourierId(null)}
              className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold text-[#0F766E] bg-white border border-[#EAE0C8] hover:bg-slate-50 cursor-pointer shrink-0"
            >
              সব কুরিয়ার দেখুন
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {perCourierOverview.map((courier) => {
            const isSelected = selectedCourierId === courier.courierId;
            const isBest = bestCourierId === courier.courierId;
            const isBelowThreshold =
              courier.state === 'data' && courier.successRate < threshold;

            if (courier.state === 'not_configured') {
              return (
                <div
                  key={courier.courierId}
                  className="w-full bg-white rounded-2xl p-4 border border-[#EAE0C8] shadow-2xs flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                        <Truck className="w-4 h-4" />
                      </div>
                      <span className="font-bold text-slate-800 text-base truncate">
                        {courier.courierName}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-xs font-semibold">
                      <Plug className="w-3 h-3" />
                      <span>কনফিগার করা নেই</span>
                    </span>

                    {onNavigateToIntegration && (
                      <div>
                        <button
                          type="button"
                          onClick={onNavigateToIntegration}
                          className="min-h-[44px] sm:min-h-[36px] w-full px-3 py-1.5 rounded-xl bg-[#FFF9EC] hover:bg-[#F5ECD4] text-[#0F766E] border border-[#EAE0C8] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <span>Integration-এ যান</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <button
                key={courier.courierId}
                type="button"
                onClick={() =>
                  setSelectedCourierId((prev) =>
                    prev === courier.courierId ? null : courier.courierId
                  )
                }
                aria-pressed={isSelected}
                className={`w-full min-h-[44px] text-left bg-white rounded-2xl p-4 transition-all cursor-pointer border ${
                  isSelected
                    ? 'border-[#0F766E] ring-2 ring-[#0F766E]/20 shadow-xs'
                    : 'border-[#EAE0C8] hover:border-[#0F766E]/50 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                      <Truck className="w-4 h-4" />
                    </div>
                    <span className="font-bold text-slate-900 text-base truncate">
                      {courier.courierName}
                    </span>
                  </div>

                  {isBest && (
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#F2A007]/20 text-amber-900 border border-[#F2A007]/40 shrink-0">
                      সেরা
                    </span>
                  )}
                </div>

                {courier.state === 'data' ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <div className="text-xs text-slate-500">সফলতার হার</div>
                        <div
                          className={`text-xl font-extrabold tabular-nums ${
                            isBelowThreshold ? 'text-red-600' : 'text-[#0F766E]'
                          }`}
                        >
                          {toBanglaDigits(courier.successRate)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">বাতিলের হার</div>
                        <div className="text-xl font-extrabold text-slate-700 tabular-nums">
                          {toBanglaDigits(courier.cancelledRate)}%
                        </div>
                      </div>
                    </div>

                    {/* Slim Soft Success Bar */}
                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isBelowThreshold ? 'bg-red-500' : 'bg-[#0F766E]'
                        }`}
                        style={{
                          width: `${Math.min(100, Math.max(0, courier.successRate))}%`,
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-600 pt-0.5 tabular-nums">
                      <span>মোট পার্সেল: {toBanglaDigits(courier.totalOrders)} টি</span>
                      <span>
                        সফল: {toBanglaDigits(courier.deliveredOrders)}/
                        {toBanglaDigits(courier.totalOrders)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 py-1">
                    <div className="text-base font-semibold text-slate-400">তথ্য নেই</div>
                    <div className="w-full h-2 rounded-full bg-slate-100" />
                    <div className="text-xs text-slate-400">মোট পার্সেল: ০ টি</div>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION 4 — RECENT CHECKS (LAST 5 ONLY) */}
      <section className="bg-white rounded-2xl border border-[#EAE0C8] shadow-2xs p-4 sm:p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#F2A007]/15 text-amber-800 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </span>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              সাম্প্রতিক যাচাই (সর্বশেষ ৫টি)
            </h2>
          </div>
          <span className="text-xs font-semibold text-slate-500 tabular-nums shrink-0">
            {toBanglaDigits(Math.min(MAX_RECENT_CHECKS, recentChecks.length))}/৫
          </span>
        </div>

        {recentChecks.length === 0 ? (
          <div className="py-6 text-center text-sm text-slate-500">
            এখনো কোনো নম্বর যাচাই করা হয়নি। উপরে গ্রাহকের মোবাইল নম্বর দিয়ে যাচাই শুরু করুন।
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentChecks.slice(0, MAX_RECENT_CHECKS).map((item) => {
              const ev = computeFraudEvaluation(item, threshold, advanceFee, evalOptions);
              const itemOwnInfo = lookupOwnShopCustomerAndOrders(item.phone, orders, customers);
              const isItemTestOrZeroReal = isTestOrZeroRealDeliveryEntry(ev, itemOwnInfo);
              const isSelected = activeReport?.phone === item.phone;
              return (
                <button
                  key={`${item.phone}_${item.checkedAt}`}
                  type="button"
                  onClick={() => {
                    // Re-displays stored result immediately without running a new check or calling any API
                    setActiveReport(item);
                  }}
                  className={`w-full min-h-[48px] py-3 px-3 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#0F766E]/8' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                      {maskCustomerPhone(item.phone)}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                        isItemTestOrZeroReal
                          ? 'bg-amber-50 text-amber-900 border-amber-200'
                          : getBandChipClasses(ev.bandKey)
                      }`}
                    >
                      {isItemTestOrZeroReal
                        ? 'টেস্ট ডেটা — আসল ডেলিভারি হয়নি'
                        : ev.noConfiguredCouriers
                          ? 'কনফিগার করা নেই'
                          : ev.bandLabel}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-slate-700 tabular-nums">
                      {isItemTestOrZeroReal
                        ? 'আসল ডেলিভারি ০টি'
                        : ev.noConfiguredCouriers
                          ? 'কনফিগার করা নেই'
                          : ev.bandKey === 'no_data'
                            ? 'তথ্য নেই'
                            : `সাফল্যের হার: ${toBanglaDigits(ev.overallSuccessRate)}%`}
                    </span>
                  </div>

                  <div className="text-xs text-slate-500 flex items-center gap-1.5 shrink-0">
                    <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>{formatBanglaFullDate(item.checkedAt, true)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
