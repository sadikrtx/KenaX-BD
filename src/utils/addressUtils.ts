import type { DeliveryAddress } from '../types/index.ts';

function normalizePhoneDigits(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length === 13) {
    return digits.slice(2);
  }
  return digits;
}

const BANGLA_DIGIT_MAP: Record<string, string> = {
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

function toAsciiDigits(str: string): string {
  return str.replace(/[০-৯]/g, (d) => BANGLA_DIGIT_MAP[d] ?? d);
}

/**
 * Normalizes a string for clean comparison (ASCII digits, lowercased, trimmed, collapsed whitespace)
 */
export function normalizeText(str?: string): string {
  if (!str) return '';
  return toAsciiDigits(String(str)).trim().toLowerCase().replace(/\s+/g, ' ');
}

function getAddrName(a?: Partial<DeliveryAddress>): string {
  return normalizeText(a?.recipientName || a?.fullName || '');
}

function getAddrPhone(a?: Partial<DeliveryAddress>): string {
  const raw = a?.recipientPhone || a?.mobileNumber || (a as any)?.mobile || '';
  return normalizePhoneDigits(toAsciiDigits(String(raw)));
}

function phonesCompatible(p1: string, p2: string): boolean {
  if (!p1 || !p2) return true;
  if (p1 === p2) return true;
  if (p1.length >= 10 && p2.length >= 10 && p1.slice(-10) === p2.slice(-10)) return true;
  return false;
}

/**
 * Extracts a 4-digit Bangladesh postal code from `postalCode` or embedded inside `fullAddress`.
 */
export function extractPostalCode(a?: Partial<DeliveryAddress>): string {
  const explicit = toAsciiDigits(String(a?.postalCode || '')).trim();
  const explicitMatch = explicit.match(/\b(\d{4})\b/);
  if (explicitMatch) return explicitMatch[1];

  const full = toAsciiDigits(String(a?.fullAddress || (a as any)?.address || ''));
  const labeledMatch = full.match(
    /(?:post(?:\s*code)?|postal(?:\s*code)?|zip|পোস্ট\s*কোড|পোস্টকোড)\s*[:#\-]?\s*(\d{4})\b/i
  );
  if (labeledMatch) return labeledMatch[1];

  const trailingMatch = full.match(/(?:^|[\s,\-\/])(\d{4})\s*$/);
  if (trailingMatch) return trailingMatch[1];

  return '';
}

/**
 * Normalizes an address string to its physical core for near-duplicate detection:
 * strips common prefixes (Address:, ঠিকানা:, House/বাসা/হোল্ডিং, Road/রোড/সড়ক),
 * postal-code phrases & 4-digit postcodes, repeated punctuation, and collapses spaces.
 */
export function normalizeAddressCore(
  rawAddress?: string,
  meta?: {
    division?: string;
    district?: string;
    upazila?: string;
    postalCode?: string;
    extraTrailingTokens?: Array<string | undefined>;
  }
): string {
  if (!rawAddress) return '';
  let s = toAsciiDigits(String(rawAddress)).toLowerCase().trim();

  // Strip leading test prefixes and address labels in a loop so combined
  // prefixes like "Test Order, Address: House 1..." or "Test Order - ..." collapse cleanly.
  const leadingLabelOrTestPrefixRe =
    /^(?:(?:test|demo|sample|qa|dummy|fake)\s+order|টেস্ট\s*অর্ডার|ডেমো\s*অর্ডার|(?:shipping|delivery|full|home|office|current)?\s*address|ঠিকানা|বাসার\s*ঠিকানা|ডেলিভারি\s*ঠিকানা|বাসা|অফিস)\s*[:\-–—.,/|]*\s*/i;
  const leadingTestWordRe = /^(?:test|demo|sample|টেস্ট)\s*[:\-–—.,/|]+\s*/i;
  for (let i = 0; i < 6; i++) {
    const next = s
      .replace(leadingLabelOrTestPrefixRe, '')
      .replace(leadingTestWordRe, '')
      .trim();
    if (next === s) break;
    s = next;
  }

  // Strip postal code mentions and standalone 4-digit Bangladesh postcodes
  s = s.replace(
    /(?:post(?:\s*code)?|postal(?:\s*code)?|zip|পোস্ট\s*কোড|পোস্টকোড)\s*[:#\-]?\s*\d{4}\b/gi,
    ' '
  );
  if (meta?.postalCode) {
    const pc = toAsciiDigits(meta.postalCode).replace(/\D/g, '');
    if (pc.length === 4) {
      s = s.replace(new RegExp(`\\b${pc}\\b`, 'g'), ' ');
    }
  }
  s = s.replace(/\b1\d{3}\b|\b[2-9]\d{3}\b/g, (match) => {
    // Only strip 4-digit numbers in BD postcode range (1000-9499)
    const num = Number(match);
    return num >= 1000 && num <= 9499 ? ' ' : match;
  });

  // Normalize common Bangladeshi address word prefixes so "House 12" === "H#12" === "বাসা ১২"
  s = s
    .replace(/\b(?:house|hse|holding|ho|h)\s*(?:no\.?|number|#|:|\-)?\s*/gi, ' ')
    .replace(/(?:বাড়ি|বাড়ী|বাসা|হোল্ডিং)\s*(?:নং|নম্বর|#|:|\-)?\s*/gi, ' ')
    .replace(/\b(?:road|rd|r)\s*(?:no\.?|number|#|:|\-)?\s*/gi, ' ')
    .replace(/(?:রোড|সড়ক|সড়ক)\s*(?:নং|নম্বর|#|:|\-)?\s*/gi, ' ')
    .replace(/\b(?:flat|flt|apartment|apt|floor|flr|plot|plt|block|blk|sector|sec|lane|ln|no\.?|number)\s*(?:#|:|\-)?\s*/gi, ' ')
    .replace(/(?:ফ্ল্যাট|তলা|প্লট|ব্লক|সেক্টর|লেন|নং|নম্বর)\s*(?:#|:|\-)?\s*/gi, ' ')
    .replace(/\bbangladesh\b|বাংলাদেশ/gi, ' ');

  // Normalize separators & punctuation
  s = s.replace(/[,.;:/\\()\[\]{}\-–—_#]+/g, ' ').replace(/\s+/g, ' ').trim();

  // Strip trailing division / district / upazila tokens when they appear at the end only
  // (avoids differing solely by "Dhanmondi, Dhaka" suffix or missing metadata on one entry)
  const trailingPlaceTokens = Array.from(
    new Set(
      [
        meta?.division,
        meta?.district,
        meta?.upazila,
        ...(meta?.extraTrailingTokens || []),
      ]
        .map((v) => normalizeText(v))
        .filter((v) => v.length >= 2)
    )
  );
  if (trailingPlaceTokens.length > 0) {
    let changed = true;
    while (changed && s.length > 0) {
      changed = false;
      for (const tok of trailingPlaceTokens) {
        if (s === tok) {
          changed = false;
          break;
        }
        if (s.endsWith(` ${tok}`)) {
          const candidate = s.slice(0, -(tok.length + 1)).trim();
          if (candidate.length >= 4) {
            s = candidate;
            changed = true;
          }
        }
      }
    }
  }

  return s.replace(/\s+/g, ' ').trim();
}

function getCombinedFullAddress(a?: Partial<DeliveryAddress>): string {
  const full = String(a?.fullAddress || (a as any)?.address || '').trim();
  if (full) return full;
  return [a?.houseRoad, a?.area].filter(Boolean).join(', ').trim();
}

/**
 * Checks whether two delivery addresses are exact duplicates
 * (normalized name + phone + full address + compatible region).
 */
export function isExactDuplicateAddress(
  a1?: Partial<DeliveryAddress>,
  a2?: Partial<DeliveryAddress>
): boolean {
  if (!a1 || !a2) return false;
  const full1 = normalizeText(getCombinedFullAddress(a1));
  const full2 = normalizeText(getCombinedFullAddress(a2));
  if (!full1 || !full2 || full1 !== full2) return false;

  const dist1 = normalizeText(a1.district);
  const dist2 = normalizeText(a2.district);
  const div1 = normalizeText(a1.division);
  const div2 = normalizeText(a2.division);
  const upa1 = normalizeText(a1.upazila);
  const upa2 = normalizeText(a2.upazila);
  if ((dist1 && dist2 && dist1 !== dist2) || (div1 && div2 && div1 !== div2) || (upa1 && upa2 && upa1 !== upa2)) {
    return false;
  }

  const phone1 = getAddrPhone(a1);
  const phone2 = getAddrPhone(a2);
  if (!phonesCompatible(phone1, phone2)) return false;

  const name1 = getAddrName(a1);
  const name2 = getAddrName(a2);
  if (name1 && name2 && name1 !== name2) return false;

  return true;
}

/**
 * Checks whether two delivery addresses represent the same physical location
 * (exact match OR near-duplicate differing only by prefix/punctuation/postcode/trailing area).
 */
export function isSameAddress(a1?: Partial<DeliveryAddress>, a2?: Partial<DeliveryAddress>): boolean {
  if (!a1 || !a2) return false;

  if (isExactDuplicateAddress(a1, a2)) return true;

  const rawFull1 = getCombinedFullAddress(a1);
  const rawFull2 = getCombinedFullAddress(a2);
  if (!rawFull1 || !rawFull2) return false;

  const dist1 = normalizeText(a1.district);
  const dist2 = normalizeText(a2.district);
  const div1 = normalizeText(a1.division);
  const div2 = normalizeText(a2.division);
  const upa1 = normalizeText(a1.upazila);
  const upa2 = normalizeText(a2.upazila);

  if (dist1 && dist2 && dist1 !== dist2) return false;
  if (div1 && div2 && div1 !== div2) return false;
  if (upa1 && upa2 && upa1 !== upa2) return false;

  const phone1 = getAddrPhone(a1);
  const phone2 = getAddrPhone(a2);
  if (!phonesCompatible(phone1, phone2)) return false;

  const name1 = getAddrName(a1);
  const name2 = getAddrName(a2);
  if (name1 && name2 && name1 !== name2) return false;

  const sharedRegionTokens = [a1.division, a1.district, a1.upazila, a2.division, a2.district, a2.upazila];

  const core1 = normalizeAddressCore(rawFull1, {
    division: a1.division,
    district: a1.district,
    upazila: a1.upazila,
    postalCode: a1.postalCode,
    extraTrailingTokens: sharedRegionTokens,
  });
  const core2 = normalizeAddressCore(rawFull2, {
    division: a2.division,
    district: a2.district,
    upazila: a2.upazila,
    postalCode: a2.postalCode,
    extraTrailingTokens: sharedRegionTokens,
  });

  if (core1 && core2 && core1 === core2) return true;

  // Also treat as near-duplicate when compact alphanumeric core matches (e.g. "12 5 dhanmondi" vs "12/5 dhanmondi")
  const tight1 = core1.replace(/\s+/g, '');
  const tight2 = core2.replace(/\s+/g, '');
  if (tight1.length >= 6 && tight1 === tight2) return true;

  return false;
}

function isGenericLabel(raw?: string): boolean {
  const lbl = normalizeText(raw);
  return (
    !lbl ||
    lbl === 'home / delivery' ||
    lbl === 'delivery address' ||
    lbl === 'delivery' ||
    lbl === 'ডেলিভারি ঠিকানা'
  );
}

/**
 * Scores how complete a saved address record is so the most informative version
 * (with postcode, area, name, phone, default flag) wins inside a duplicate group.
 */
export function scoreAddressCompleteness(a?: Partial<DeliveryAddress>): number {
  if (!a) return 0;
  let score = 0;
  if (extractPostalCode(a)) score += 10;
  if (String(a.postalCode || '').trim()) score += 4;
  if (String(a.area || '').trim()) score += 3;
  if (String(a.houseRoad || '').trim()) score += 3;
  const name = getAddrName(a);
  if (name && name !== 'customer' && name !== 'guest customer') score += 3;
  if (getAddrPhone(a)) score += 3;
  if (normalizeText(a.division)) score += 1;
  if (normalizeText(a.district)) score += 1;
  if (normalizeText(a.upazila)) score += 1;
  if (a.isDefault) score += 2;
  if (!isGenericLabel(a.label)) score += 1;
  // Tiny tie-breaker for richer fullAddress
  score += Math.min(normalizeText(getCombinedFullAddress(a)).length, 200) / 1000;
  return score;
}

/**
 * Merges two matching address records into a display-safe primary without mutating inputs,
 * keeping the more complete entry (e.g. with postcode) and preserving `isDefault` if either was default.
 */
function pickPrimaryAddress(a: DeliveryAddress, b: DeliveryAddress): DeliveryAddress {
  const scoreA = scoreAddressCompleteness(a);
  const scoreB = scoreAddressCompleteness(b);
  const primary = scoreB > scoreA ? b : a;
  const secondary = scoreB > scoreA ? a : b;
  const postalCode = extractPostalCode(primary) || extractPostalCode(secondary) || undefined;
  return {
    ...primary,
    recipientName: primary.recipientName || secondary.recipientName || primary.fullName || secondary.fullName,
    recipientPhone: primary.recipientPhone || secondary.recipientPhone || primary.mobileNumber || secondary.mobileNumber,
    division: primary.division || secondary.division,
    district: primary.district || secondary.district,
    upazila: primary.upazila || secondary.upazila,
    area: primary.area || secondary.area,
    houseRoad: primary.houseRoad || secondary.houseRoad,
    postalCode,
    isDefault: Boolean(primary.isDefault || secondary.isDefault),
    label: !isGenericLabel(primary.label) ? primary.label : secondary.label,
  };
}

/**
 * Deduplicates saved addresses for UI display without deleting stored data.
 * Exact & near duplicates collapse to a single most-complete entry (preferring postcode).
 */
export function dedupeAddressesForDisplay(
  addresses: DeliveryAddress[] = []
): DeliveryAddress[] {
  const groups: DeliveryAddress[] = [];
  for (const raw of addresses || []) {
    if (!raw || typeof raw !== 'object') continue;
    const full = getCombinedFullAddress(raw);
    if (!full) continue;
    const normalizedItem: DeliveryAddress = {
      ...raw,
      fullAddress: full,
    };
    const matchIdx = groups.findIndex((existing) => isSameAddress(existing, normalizedItem));
    if (matchIdx === -1) {
      groups.push(normalizedItem);
    } else {
      groups[matchIdx] = pickPrimaryAddress(groups[matchIdx], normalizedItem);
    }
  }

  // Ensure default address appears first for easy scanning
  return [...groups].sort((x, y) => Number(Boolean(y.isDefault)) - Number(Boolean(x.isDefault)));
}

/**
 * Finds an existing saved address that matches (exact or near-duplicate) a candidate address.
 */
export function findMatchingAddress(
  existingAddresses: DeliveryAddress[] = [],
  candidate?: Partial<DeliveryAddress>
): DeliveryAddress | null {
  if (!candidate || !getCombinedFullAddress(candidate)) return null;
  for (const addr of existingAddresses || []) {
    if (addr && isSameAddress(addr, candidate)) return addr;
  }
  return null;
}

/**
 * Safely merges a new address into an existing address array without adding exact or near-duplicates.
 * Returns the matched existing address if already present.
 */
export function addAddressWithoutDuplicates(
  existingAddresses: DeliveryAddress[] = [],
  newAddress: DeliveryAddress
): { addresses: DeliveryAddress[]; added: boolean; matched?: DeliveryAddress } {
  const full = getCombinedFullAddress(newAddress);
  if (!newAddress || full.length < 3) {
    return { addresses: existingAddresses, added: false };
  }

  const matched = findMatchingAddress(existingAddresses, newAddress);
  if (matched) {
    return { addresses: existingAddresses, added: false, matched };
  }

  // Set isDefault to true if this is the first saved address
  const isDefault = existingAddresses.length === 0 || Boolean(newAddress.isDefault);
  const addrToAdd: DeliveryAddress = {
    ...newAddress,
    fullAddress: full,
    id: newAddress.id || `addr-${Date.now()}`,
    isDefault,
  };

  const updatedList = isDefault
    ? [...existingAddresses.map((a) => ({ ...a, isDefault: false })), addrToAdd]
    : [...existingAddresses, addrToAdd];

  return { addresses: updatedList, added: true, matched: addrToAdd };
}

/**
 * Returns a clean, short Bangla/English type label for a saved address.
 * Never returns the ambiguous raw string "Home / Delivery".
 */
export function getAddressTypeLabel(rawLabel?: string, isBn = true): string {
  const low = normalizeText(rawLabel);
  if (low === 'home' || low === 'বাসা') return isBn ? 'বাসা' : 'Home';
  if (low === 'office' || low === 'অফিস') return isBn ? 'অফিস' : 'Office';
  if (low === 'other' || low === 'অন্যান্য') return isBn ? 'অন্যান্য' : 'Other';
  if (isGenericLabel(rawLabel)) return isBn ? 'ডেলিভারি' : 'Delivery';
  return String(rawLabel || '').trim();
}

/**
 * Masks a Bangladesh phone number for compact address cards (e.g. 017••••5678).
 */
export function maskPhoneForDisplay(rawPhone?: string): string {
  const digits = toAsciiDigits(String(rawPhone || '')).replace(/\D/g, '');
  if (!digits) return '';
  const local = digits.startsWith('880') && digits.length === 13 ? digits.slice(2) : digits;
  if (local.length >= 10) {
    return `${local.slice(0, 3)}••••${local.slice(-4)}`;
  }
  if (local.length >= 7) {
    return `${local.slice(0, 2)}•••${local.slice(-3)}`;
  }
  return local;
}

/**
 * Builds a concise, distinguishable single-line address summary (street snippet + area/city + postcode).
 */
export function formatShortAddressLine(addr?: Partial<DeliveryAddress>): string {
  if (!addr) return '';
  const pc = extractPostalCode(addr);
  const full = getCombinedFullAddress(addr);
  const area = String(addr.area || '').trim();
  const upazila = String(addr.upazila || '').trim();
  const district = String(addr.district || '').trim();

  const seenLower = new Set<string>();
  const pushUnique = (target: string[], val: string) => {
    const clean = val.trim();
    if (!clean) return;
    const key = normalizeText(clean);
    if (seenLower.has(key)) return;
    seenLower.add(key);
    target.push(clean);
  };

  // Build concise location tail: area/upazila, district - postcode
  const locationParts: string[] = [];
  pushUnique(locationParts, area || upazila);
  if (district && normalizeText(district) !== normalizeText(locationParts[0] || '')) {
    pushUnique(locationParts, district);
  }
  let locationTail = locationParts.join(', ');
  if (pc && !toAsciiDigits(locationTail).includes(pc)) {
    locationTail = locationTail ? `${locationTail} - ${pc}` : pc;
  }

  // Extract a short street prefix if it adds useful distinction beyond area/district
  const fullNoPc = full
    .replace(
      /(?:,?\s*(?:post(?:\s*code)?|postal(?:\s*code)?|পোস্ট\s*কোড|পোস্টকোড)\s*[:#\-]?\s*\d{4})/gi,
      ''
    )
    .trim();

  if (fullNoPc) {
    const coreFull = normalizeText(fullNoPc);
    const coreLoc = normalizeText(locationParts.join(' '));
    const alreadyCovered = locationParts.length > 0 && coreFull === coreLoc;
    if (!alreadyCovered) {
      if (locationTail && !coreFull.includes(normalizeText(locationParts[0] || ''))) {
        return `${fullNoPc}, ${locationTail}`;
      }
      if (pc && !toAsciiDigits(fullNoPc).includes(pc)) {
        return `${fullNoPc} - ${pc}`;
      }
      return fullNoPc;
    }
  }

  return locationTail || full;
}
