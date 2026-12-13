export interface BilingualColorEntry {
  bn: string;
  en: string;
  hex: string;
  skuCode: string;
  aliases?: string[];
}

export const BILINGUAL_COLOR_DICTIONARY: readonly BilingualColorEntry[] = [
  { bn: 'কালো', en: 'Black', hex: '#111827', skuCode: 'BLK', aliases: ['jet black', 'matte black', 'kalo', 'কাল'] },
  { bn: 'সাদা', en: 'White', hex: '#F8FAFC', skuCode: 'WHT', aliases: ['off white', 'off-white', 'pure white', 'sada'] },
  { bn: 'লাল', en: 'Red', hex: '#DC2626', skuCode: 'RED', aliases: ['crimson', 'lal'] },
  { bn: 'নীল', en: 'Blue', hex: '#2563EB', skuCode: 'BLU', aliases: ['royal blue', 'sky blue', 'nil', 'নীলা'] },
  { bn: 'সবুজ', en: 'Green', hex: '#16A34A', skuCode: 'GRN', aliases: ['dark green', 'emerald', 'sobuj'] },
  { bn: 'হলুদ', en: 'Yellow', hex: '#EAB308', skuCode: 'YLW', aliases: ['mustard', 'holud'] },
  { bn: 'গোলাপি', en: 'Pink', hex: '#EC4899', skuCode: 'PNK', aliases: ['গোলাপী', 'rose pink', 'baby pink', 'golapi'] },
  { bn: 'বেগুনি', en: 'Purple', hex: '#9333EA', skuCode: 'PRP', aliases: ['বেগুনী', 'violet', 'lavender', 'beguni'] },
  { bn: 'কমলা', en: 'Orange', hex: '#F97316', skuCode: 'ORG', aliases: ['komola'] },
  { bn: 'বাদামি', en: 'Brown', hex: '#92400E', skuCode: 'BRN', aliases: ['বাদামী', 'chocolate', 'coffee', 'badami'] },
  { bn: 'ধূসর', en: 'Gray', hex: '#6B7280', skuCode: 'GRY', aliases: ['grey', 'ash', 'গ্রে', 'অ্যাশ', 'ধূষর', 'dhusor'] },
  { bn: 'মেরুন', en: 'Maroon', hex: '#7F1D1D', skuCode: 'MRN', aliases: ['burgundy', 'wine', 'merun'] },
  { bn: 'নেভি', en: 'Navy', hex: '#1E3A8A', skuCode: 'NVY', aliases: ['navy blue', 'নেভি ব্লু', 'নেভী'] },
  { bn: 'অলিভ', en: 'Olive', hex: '#65A30D', skuCode: 'OLV', aliases: ['olive green', 'জলপাই'] },
  { bn: 'ক্রিম', en: 'Cream', hex: '#FEF3C7', skuCode: 'CRM', aliases: ['beige', 'ivory', 'অফ হোয়াইট', 'বেজ'] },
  { bn: 'সোনালি', en: 'Golden', hex: '#CA8A04', skuCode: 'GLD', aliases: ['সোনালী', 'gold', 'গোল্ড', 'গোল্ডেন', 'sonali'] },
  { bn: 'রূপালি', en: 'Silver', hex: '#94A3B8', skuCode: 'SLV', aliases: ['রুপালি', 'রুপালী', 'রূপালী', 'সিলভার', 'rupali'] },
] as const;

export const GENERAL_COLOR_BN = 'সাধারণ';
export const GENERAL_COLOR_EN = 'Standard';

const BENGALI_CHAR_RE = /[\u0980-\u09FF]/;

function normalizeToken(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function containsBengali(text: string): boolean {
  return BENGALI_CHAR_RE.test(String(text || ''));
}

export function isGeneralColorLabel(label?: string | null): boolean {
  const norm = normalizeToken(label || '');
  return norm === '' || norm === GENERAL_COLOR_BN || norm === 'standard' || norm === 'default' || norm === 'general';
}

/**
 * Look up a colour in the built-in 17-colour Bangla <-> English dictionary.
 * Handles either Bangla name, English name, common aliases, or legacy "কালো / Black" strings.
 */
export function lookupBilingualColor(raw?: string | null): BilingualColorEntry | null {
  const cleaned = normalizeToken(raw || '');
  if (!cleaned) return null;

  const candidates = cleaned
    .split(/[\/|·()]+/)
    .map((part) => normalizeToken(part))
    .filter(Boolean);

  if (!candidates.includes(cleaned)) {
    candidates.unshift(cleaned);
  }

  for (const token of candidates) {
    for (const entry of BILINGUAL_COLOR_DICTIONARY) {
      if (
        normalizeToken(entry.bn) === token ||
        normalizeToken(entry.en) === token ||
        entry.aliases?.some((a) => normalizeToken(a) === token)
      ) {
        return entry;
      }
    }
  }

  return null;
}

/**
 * Auto-fill bilingual colour names + hex from a single Bangla or English input.
 * If the input matches a known common colour, fills both Bangla and English automatically.
 * Otherwise fills the script-appropriate field so the owner can optionally add the other language.
 */
export function autoFillBilingualColor(input: string): {
  nameBn: string;
  nameEn: string;
  colorHex: string;
  matched: boolean;
} {
  const trimmed = String(input || '').trim();
  if (!trimmed) {
    return { nameBn: '', nameEn: '', colorHex: '#0F766E', matched: false };
  }

  if (isGeneralColorLabel(trimmed)) {
    return {
      nameBn: GENERAL_COLOR_BN,
      nameEn: GENERAL_COLOR_EN,
      colorHex: '#64748B',
      matched: true,
    };
  }

  const dictMatch = lookupBilingualColor(trimmed);
  if (dictMatch) {
    return {
      nameBn: dictMatch.bn,
      nameEn: dictMatch.en,
      colorHex: dictMatch.hex,
      matched: true,
    };
  }

  if (containsBengali(trimmed)) {
    return {
      nameBn: trimmed,
      nameEn: '',
      colorHex: '#0F766E',
      matched: false,
    };
  }

  // Capitalize first letter nicely for English entry
  const titleEn = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return {
    nameBn: '',
    nameEn: titleEn,
    colorHex: '#0F766E',
    matched: false,
  };
}

export interface BilingualColorSource {
  label?: string;
  labelBn?: string;
  labelEn?: string;
  name?: string;
  nameBn?: string;
  nameEn?: string;
  colorName?: string;
}

/**
 * Returns ONLY the colour name in the storefront's active language ('bn' or 'en'), never mixed.
 * - Bangla mode ('bn'): returns explicit labelBn/nameBn -> dictionary Bangla -> Bangla half of "কালো / Black" -> original label.
 * - English mode ('en'): returns explicit labelEn/nameEn -> dictionary English -> English half of "কালো / Black" -> original label.
 */
export function getLocalizedColorLabel(
  source: BilingualColorSource | string | null | undefined,
  language: 'bn' | 'en'
): string {
  if (!source) return '';

  if (typeof source === 'string') {
    const raw = source.trim();
    if (!raw) return '';
    if (isGeneralColorLabel(raw)) {
      return language === 'bn' ? GENERAL_COLOR_BN : GENERAL_COLOR_EN;
    }
    const dict = lookupBilingualColor(raw);
    if (dict) {
      return language === 'bn' ? dict.bn : dict.en;
    }
    if (raw.includes('/')) {
      const parts = raw.split('/').map((p) => p.trim()).filter(Boolean);
      const bnPart = parts.find((p) => containsBengali(p));
      const enPart = parts.find((p) => !containsBengali(p));
      if (language === 'bn' && bnPart) return bnPart;
      if (language === 'en' && enPart) return enPart;
      return parts[0] || raw;
    }
    return raw;
  }

  const explicitBn = (source.labelBn || source.nameBn || '').trim();
  const explicitEn = (source.labelEn || source.nameEn || '').trim();
  const baseLabel = (source.label || source.name || source.colorName || '').trim();

  if (language === 'bn') {
    if (explicitBn) return explicitBn;
    if (isGeneralColorLabel(baseLabel || explicitEn)) return GENERAL_COLOR_BN;
    const dict = lookupBilingualColor(baseLabel || explicitEn);
    if (dict) return dict.bn;
    if (baseLabel.includes('/')) {
      const parts = baseLabel.split('/').map((p) => p.trim()).filter(Boolean);
      const bnPart = parts.find((p) => containsBengali(p));
      if (bnPart) return bnPart;
    }
    return baseLabel || explicitEn;
  }

  if (explicitEn) return explicitEn;
  if (isGeneralColorLabel(baseLabel || explicitBn)) return GENERAL_COLOR_EN;
  const dict = lookupBilingualColor(baseLabel || explicitBn);
  if (dict) return dict.en;
  if (baseLabel.includes('/')) {
    const parts = baseLabel.split('/').map((p) => p.trim()).filter(Boolean);
    const enPart = parts.find((p) => !containsBengali(p));
    if (enPart) return enPart;
  }
  return baseLabel || explicitBn;
}

/**
 * Derive a short uppercase ASCII SKU token for a colour (e.g. Black -> BLK, কালো -> BLK).
 */
export function getColorSkuToken(colorLabel: string, colorEn?: string): string {
  const dict = lookupBilingualColor(colorEn || colorLabel);
  if (dict) return dict.skuCode;

  const ascii = (colorEn || colorLabel || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
  if (ascii.length >= 2) return ascii.slice(0, 3);
  if (isGeneralColorLabel(colorLabel)) return 'STD';
  return 'CLR';
}
