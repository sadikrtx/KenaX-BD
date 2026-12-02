import type { StorePolicy, SiteSettings } from '../types/index.ts';

/**
 * §5 AUTHORISED CONTACT-STRING FIX (Owner-authorised 2026-11-22)
 * Inside the EXISTING 5 policies' stored texts, replace ONLY the exact fake contact strings:
 *   +880 1700-123456 -> +880 1887-713212
 *   +880 1911-987654 -> +880 1887-713212
 *   +880 1700-000000 -> +880 1887-713212
 *   support@kenaxbd.com -> kenaxbd@gmail.com
 *   sales@kenaxbd.com -> kenaxbd@gmail.com
 *   "House 45, Road 27, Dhanmondi" -> "Tangail, Bangladesh"
 *
 * Every other word of the existing 5 policies stays EXACTLY as stored.
 * Gadget-era wording inside policy texts remains FLAG-ONLY — never edited.
 */
export interface ContactFixReplacementReport {
  text: string;
  totalReplacements: number;
  replacementsByToken: Record<string, number>;
}

export const AUTHORISED_POLICY_CONTACT_REPLACEMENTS: Array<{
  from: string;
  to: string;
}> = [
  { from: '+880 1700-123456', to: '+880 1887-713212' },
  { from: '+880 1911-987654', to: '+880 1887-713212' },
  { from: '+880 1700-000000', to: '+880 1887-713212' },
  { from: 'support@kenaxbd.com', to: 'kenaxbd@gmail.com' },
  { from: 'sales@kenaxbd.com', to: 'kenaxbd@gmail.com' },
  { from: 'House 45, Road 27, Dhanmondi', to: 'Tangail, Bangladesh' },
];

export function applyAuthorisedPolicyContactFix(rawText: string): ContactFixReplacementReport {
  if (!rawText || typeof rawText !== 'string') {
    return { text: '', totalReplacements: 0, replacementsByToken: {} };
  }

  let updated = rawText;
  let totalReplacements = 0;
  const replacementsByToken: Record<string, number> = {};

  for (const rule of AUTHORISED_POLICY_CONTACT_REPLACEMENTS) {
    const parts = updated.split(rule.from);
    const count = parts.length - 1;
    replacementsByToken[rule.from] = count;
    if (count > 0) {
      totalReplacements += count;
      updated = parts.join(rule.to);
    }
  }

  return {
    text: updated,
    totalReplacements,
    replacementsByToken,
  };
}

/**
 * Flag-only scanner for gadget-era wording inside the existing 5 policy texts.
 * These phrases MUST NEVER be edited automatically — only listed under OWNER ACTION.
 */
export interface GadgetEraPolicyFinding {
  policySlug: string;
  policyTitle: string;
  phrase: string;
  excerpt: string;
}

const GADGET_ERA_PATTERNS: string[] = [
  'internal hardware or technical manufacturing defect',
  'Missing Accessories/Parts: If the package is missing advertised original accessories or components',
  'original box, warranty cards, user manuals, gifts, and accessories',
  'user-inflicted scratches, physical abuse, or liquid damage',
  'In-ear earbuds, personal grooming, or hygiene items cannot be exchanged',
  'sourced directly from verified manufacturers and authorized regional distributors',
  'missing advertised accessories or parts',
  'Consumables and digital download codes',
  'manuals, warranty card, and all accessories intact',
];

export function scanGadgetEraWordingInPolicies(policies: StorePolicy[]): GadgetEraPolicyFinding[] {
  const findings: GadgetEraPolicyFinding[] = [];
  for (const pol of policies) {
    const text = pol.content || '';
    for (const phrase of GADGET_ERA_PATTERNS) {
      const idx = text.toLowerCase().indexOf(phrase.toLowerCase());
      if (idx !== -1) {
        const start = Math.max(0, idx - 25);
        const end = Math.min(text.length, idx + phrase.length + 25);
        findings.push({
          policySlug: pol.slug,
          policyTitle: pol.title,
          phrase,
          excerpt: text.slice(start, end).replace(/\s+/g, ' ').trim(),
        });
      }
    }
  }
  return findings;
}

/**
 * §1 STARTER CHOICES ON CREATE
 * Return Policy / Exchange Policy / Privacy Policy / Terms of Service / Shipping Policy / নিজের মতো (custom).
 * CRITICAL RULE: A starter gives an EMPTY skeleton of Bangla section headings only.
 * Never write legal text for the owner — the words are his.
 */
export interface PolicyStarterTemplate {
  key: 'return' | 'exchange' | 'privacy' | 'terms' | 'shipping' | 'custom';
  labelBn: string;
  labelEn: string;
  defaultTitle: string;
  defaultTitleBn: string;
  defaultSlug: string;
  skeletonHtml: string;
}

export const POLICY_STARTER_TEMPLATES: PolicyStarterTemplate[] = [
  {
    key: 'return',
    labelBn: 'রিটার্ন পলিসি',
    labelEn: 'Return Policy',
    defaultTitle: 'Return Policy',
    defaultTitleBn: 'রিটার্ন পলিসি',
    defaultSlug: 'return-policy',
    skeletonHtml: [
      '<h2>১. রিটার্নের সময়সীমা</h2><p><br></p>',
      '<h2>২. রিটার্নের যোগ্যতার শর্তাবলী</h2><p><br></p>',
      '<h2>৩. যেসব পণ্য রিটার্ন প্রযোজ্য নয়</h2><p><br></p>',
      '<h2>৪. রিটার্ন করার ধাপসমূহ</h2><p><br></p>',
      '<h2>৫. রিটার্ন শিপিং চার্জ</h2><p><br></p>',
    ].join('\n'),
  },
  {
    key: 'exchange',
    labelBn: 'এক্সচেঞ্জ পলিসি',
    labelEn: 'Exchange Policy',
    defaultTitle: 'Exchange Policy',
    defaultTitleBn: 'এক্সচেঞ্জ পলিসি',
    defaultSlug: 'exchange-policy',
    skeletonHtml: [
      '<h2>১. এক্সচেঞ্জের সময়সীমা</h2><p><br></p>',
      '<h2>২. সাইজ ও কালার পরিবর্তনের শর্তাবলী</h2><p><br></p>',
      '<h2>৩. যেসব ক্ষেত্রে এক্সচেঞ্জ প্রযোজ্য নয়</h2><p><br></p>',
      '<h2>৪. এক্সচেঞ্জ কুরিয়ার চার্জ</h2><p><br></p>',
      '<h2>৫. এক্সচেঞ্জ আবেদন প্রক্রিয়া</h2><p><br></p>',
    ].join('\n'),
  },
  {
    key: 'privacy',
    labelBn: 'প্রাইভেসি পলিসি',
    labelEn: 'Privacy Policy',
    defaultTitle: 'Privacy Policy',
    defaultTitleBn: 'প্রাইভেসি পলিসি',
    defaultSlug: 'privacy-policy',
    skeletonHtml: [
      '<h2>১. সংগৃহীত তথ্যের ধরন</h2><p><br></p>',
      '<h2>২. তথ্য ব্যবহারের উদ্দেশ্য</h2><p><br></p>',
      '<h2>৩. কুরিয়ার ও পেমেন্ট পার্টনারের সাথে তথ্য শেয়ারিং</h2><p><br></p>',
      '<h2>৪. কুকিজ ও ট্র্যাকিং</h2><p><br></p>',
      '<h2>৫. গ্রাহকের অধিকার ও তথ্য নিরাপত্তা</h2><p><br></p>',
    ].join('\n'),
  },
  {
    key: 'terms',
    labelBn: 'ব্যবহারের শর্তাবলী',
    labelEn: 'Terms of Service',
    defaultTitle: 'Terms of Service',
    defaultTitleBn: 'ব্যবহারের শর্তাবলী',
    defaultSlug: 'terms-of-service',
    skeletonHtml: [
      '<h2>১. সাধারণ শর্তাবলী</h2><p><br></p>',
      '<h2>২. পণ্যের বিবরণ ও মূল্য</h2><p><br></p>',
      '<h2>৩. অর্ডার কনফার্মেশন ও বাতিলকরণ</h2><p><br></p>',
      '<h2>৪. পেমেন্ট ও ডেলিভারি নীতি</h2><p><br></p>',
      '<h2>৫. মেধাস্বত্ব ও দায়বদ্ধতার সীমা</h2><p><br></p>',
    ].join('\n'),
  },
  {
    key: 'shipping',
    labelBn: 'শিপিং ও ডেলিভারি পলিসি',
    labelEn: 'Shipping Policy',
    defaultTitle: 'Shipping Policy',
    defaultTitleBn: 'শিপিং ও ডেলিভারি পলিসি',
    defaultSlug: 'shipping-policy',
    skeletonHtml: [
      '<h2>১. ডেলিভারি এলাকা ও সময়সীমা</h2><p><br></p>',
      '<h2>২. ডেলিভারি চার্জ</h2><p><br></p>',
      '<h2>৩. অর্ডার প্রসেসিং ও ট্র্যাকিং</h2><p><br></p>',
      '<h2>৪. ডেলিভারির সময় পণ্য যাচাই</h2><p><br></p>',
    ].join('\n'),
  },
  {
    key: 'custom',
    labelBn: 'কাস্টম পলিসি',
    labelEn: 'Custom Policy',
    defaultTitle: '',
    defaultTitleBn: '',
    defaultSlug: '',
    skeletonHtml: [
      '<h2>১. শিরোনাম</h2><p><br></p>',
      '<h2>২. বিস্তারিত নিয়মাবলী</h2><p><br></p>',
    ].join('\n'),
  },
];

/**
 * DUPLICATE-NAME RULE:
 * Creating or renaming a policy to a name that already exists shows an immediate warning
 * ("এই নামে একটি পলিসি ইতিমধ্যে আছে") and blocks saving until the name differs.
 */
export const DUPLICATE_POLICY_NAME_WARNING_BN = 'এই নামে একটি পলিসি ইতিমধ্যে আছে';

export function checkDuplicatePolicyName(
  candidateTitle: string,
  existingPolicies: StorePolicy[],
  currentPolicyId?: string | null,
  candidateTitleBn?: string
): { isDuplicate: boolean; messageBn: string } {
  const normTitle = (candidateTitle || '').trim().toLowerCase();
  const normTitleBn = (candidateTitleBn || '').trim().toLowerCase();

  if (!normTitle && !normTitleBn) {
    return { isDuplicate: false, messageBn: '' };
  }

  const found = existingPolicies.some((p) => {
    if (currentPolicyId && p.id === currentPolicyId) return false;
    const pTitle = (p.title || '').trim().toLowerCase();
    const pTitleBn = (p.titleBn || '').trim().toLowerCase();

    if (normTitle && (normTitle === pTitle || (pTitleBn && normTitle === pTitleBn))) {
      return true;
    }
    if (normTitleBn && (normTitleBn === pTitle || (pTitleBn && normTitleBn === pTitleBn))) {
      return true;
    }
    return false;
  });

  return {
    isDuplicate: found,
    messageBn: found ? DUPLICATE_POLICY_NAME_WARNING_BN : '',
  };
}

/**
 * Auto-build a clean URL slug from a policy name.
 */
export function buildPolicySlugFromName(name: string, fallbackIndex = 1): string {
  const raw = (name || '').trim().toLowerCase();
  if (!raw) return `policy-${fallbackIndex}`;

  // Known Bangla policy names -> clean English slug equivalents
  const banglaMap: Array<[RegExp, string]> = [
    [/রিটার্ন|ফেরত/, 'return-policy'],
    [/এক্সচেঞ্জ|বদল/, 'exchange-policy'],
    [/প্রাইভেসি|গোপনীয়তা/, 'privacy-policy'],
    [/শর্তাবলী|টার্মস|ব্যবহার/, 'terms-of-service'],
    [/রিফান্ড|মূল্য ফেরত/, 'refund-policy'],
    [/শিপিং|ডেলিভারি/, 'shipping-policy'],
    [/ওয়ারেন্টি|গ্যারান্টি/, 'warranty-policy'],
    [/কুকি/, 'cookie-policy'],
    [/জিজ্ঞাসা|প্রশ্ন/, 'faq'],
  ];
  for (const [regex, slug] of banglaMap) {
    if (regex.test(raw)) {
      return slug;
    }
  }

  const asciiSlug = raw
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return asciiSlug || `policy-${fallbackIndex}`;
}

/**
 * Allowed classes and attributes for the policy HTML sanitiser.
 */
const ALLOWED_TAGS = new Set([
  'h2',
  'h3',
  'h4',
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'span',
  'mark',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'a',
  'blockquote',
  'div',
  'hr',
  'img',
  'figure',
  'figcaption',
  'video',
  'source',
  'iframe',
]);

const FORBIDDEN_BLOCK_TAGS = [
  'script',
  'object',
  'embed',
  'style',
  'link',
  'meta',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'svg',
  'math',
  'applet',
  'base',
];

const ALLOWED_VIDEO_EMBED_REGEX =
  /^https:\/\/(?:www\.youtube\.com\/embed\/[a-zA-Z0-9_-]{6,64}|www\.youtube-nocookie\.com\/embed\/[a-zA-Z0-9_-]{6,64}|player\.vimeo\.com\/video\/\d{4,18}|www\.facebook\.com\/plugins\/video\.php\?[^"'<>\s]+)(?:[?#][^\s"'<>]*)?$/i;

const ALLOWED_CLASSES = new Set([
  'policy-star-list',
  'policy-callout',
  'policy-callout-alert',
  'policy-callout-info',
  'policy-callout-tip',
  'policy-text-sm',
  'policy-text-base',
  'policy-text-lg',
  'policy-text-xl',
  'policy-table',
  'policy-highlight-yellow',
  'policy-highlight-teal',
  'policy-highlight-rose',
  'policy-color-teal',
  'policy-color-red',
  'policy-color-amber',
  'policy-color-slate',
  'policy-figure',
  'policy-image',
  'policy-video-wrapper',
  'policy-video',
]);

const ALLOWED_TEXT_COLORS = new Set([
  '#0f766e',
  '#b91c1c',
  '#d97706',
  '#1e293b',
  '#475569',
  '#15803d',
  '#1d4ed8',
  '#ffffff',
  '#0f172a',
]);

const ALLOWED_HIGHLIGHT_COLORS = new Set([
  '#fef08a',
  '#fde68a',
  '#ccfbf1',
  '#fecdd3',
  '#e0f2fe',
  '#dcfce7',
]);

export const POLICY_TABLE_BG_SWATCHES = [
  { label: 'কোনো রং না', hex: null as string | null, textHex: '#0f172a' },
  { label: 'হালকা টিল', hex: '#f0fdfa', textHex: '#0f172a' },
  { label: 'ডিপ টিল', hex: '#0f766e', textHex: '#ffffff' },
  { label: 'হালকা আইভরি', hex: '#fff9ec', textHex: '#0f172a' },
  { label: 'হালকা অ্যাম্বার', hex: '#fef3c7', textHex: '#0f172a' },
  { label: 'হালকা নীল', hex: '#eff6ff', textHex: '#0f172a' },
  { label: 'হালকা ধূসর', hex: '#f1f5f9', textHex: '#0f172a' },
  { label: 'হালকা লাল', hex: '#fef2f2', textHex: '#0f172a' },
];

function sanitizeUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase().replace(/[\s\u0000-\u001F]+/g, '');
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:')
  ) {
    return '';
  }
  return trimmed;
}

export function sanitizePolicyMediaUrl(url: string, kind: 'image' | 'video'): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  const compactLower = trimmed.toLowerCase().replace(/[\s\u0000-\u001F]+/g, '');
  if (compactLower.startsWith('javascript:') || compactLower.startsWith('vbscript:')) {
    return '';
  }
  if (kind === 'image') {
    if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return trimmed;
    }
  } else {
    if (/^data:video\/(?:mp4|webm|ogg);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return trimmed;
    }
  }
  if (/^(https?:\/\/|\/)/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export function normalizePolicyVideoUrl(
  rawUrl: string
): { kind: 'iframe' | 'video'; embedUrl: string } | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;

  // Already an allowlisted embed iframe src
  if (ALLOWED_VIDEO_EMBED_REGEX.test(trimmed)) {
    return { kind: 'iframe', embedUrl: trimmed };
  }

  // YouTube watch / short / live / youtu.be -> https://www.youtube.com/embed/<id>
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{6,64}$/.test(vParam)) {
        return { kind: 'iframe', embedUrl: `https://www.youtube.com/embed/${vParam}` };
      }
      const pathMatch = parsed.pathname.match(/^\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{6,64})/);
      if (pathMatch) {
        return { kind: 'iframe', embedUrl: `https://www.youtube.com/embed/${pathMatch[1]}` };
      }
    }
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\//, '').split('/')[0];
      if (id && /^[a-zA-Z0-9_-]{6,64}$/.test(id)) {
        return { kind: 'iframe', embedUrl: `https://www.youtube.com/embed/${id}` };
      }
    }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const vmMatch = parsed.pathname.match(/(?:\/video)?\/(\d{4,18})/);
      if (vmMatch) {
        return { kind: 'iframe', embedUrl: `https://player.vimeo.com/video/${vmMatch[1]}` };
      }
    }
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { kind: 'video', embedUrl: trimmed };
    }
  } catch {
    if (trimmed.startsWith('/')) {
      return { kind: 'video', embedUrl: trimmed };
    }
  }

  return null;
}

function rgbToHex(raw: string): string | null {
  const m = raw.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i);
  if (!m) return null;
  const r = Math.max(0, Math.min(255, Number(m[1])));
  const g = Math.max(0, Math.min(255, Number(m[2])));
  const b = Math.max(0, Math.min(255, Number(m[3])));
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function normalizeStyleColorValue(raw: string): string | null {
  const clean = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/i.test(clean)) return clean;
  if (clean.startsWith('rgb(')) return rgbToHex(clean);
  return null;
}

function sanitizeAttribute(tag: string, attrName: string, attrValue: string): string | null {
  const name = attrName.toLowerCase();
  if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') {
    return null;
  }

  const cleanVal = attrValue.replace(/"/g, '&quot;').trim();

  if (name === 'id') {
    const safeId = cleanVal.replace(/[^a-zA-Z0-9_-]/g, '');
    return safeId ? `id="${safeId}"` : null;
  }

  if (name === 'class') {
    const kept = cleanVal
      .split(/\s+/)
      .filter((c) => ALLOWED_CLASSES.has(c));
    return kept.length > 0 ? `class="${kept.join(' ')}"` : null;
  }

  if (name === 'data-callout' && (tag === 'div' || tag === 'blockquote')) {
    if (cleanVal === 'alert' || cleanVal === 'info' || cleanVal === 'tip') {
      return `data-callout="${cleanVal}"`;
    }
    return null;
  }

  if (name === 'data-list-type' && tag === 'ul') {
    if (cleanVal === 'star') {
      return `data-list-type="star"`;
    }
    return null;
  }

  if (name === 'data-text-size' && (tag === 'span' || tag === 'p')) {
    if (['sm', 'base', 'lg', 'xl'].includes(cleanVal)) {
      return `data-text-size="${cleanVal}"`;
    }
    return null;
  }

  if (name === 'data-text-color' && (tag === 'span' || tag === 'p' || tag === 'strong')) {
    const lower = cleanVal.toLowerCase();
    if (ALLOWED_TEXT_COLORS.has(lower)) {
      return `data-text-color="${lower}" style="color: ${lower}"`;
    }
    return null;
  }

  if (name === 'data-highlight' && (tag === 'mark' || tag === 'span')) {
    const lower = cleanVal.toLowerCase();
    if (ALLOWED_HIGHLIGHT_COLORS.has(lower)) {
      return `data-highlight="${lower}" style="background-color: ${lower}"`;
    }
    return null;
  }

  if (
    (name === 'data-header-bg' || name === 'data-col-bg') &&
    (tag === 'th' || tag === 'td' || tag === 'tr' || tag === 'thead')
  ) {
    const hex = normalizeStyleColorValue(cleanVal);
    return hex ? `${name}="${hex}"` : null;
  }

  if (name === 'style' && (tag === 'span' || tag === 'mark')) {
    // Only allow safe color or background-color from our palette
    const colorMatch = cleanVal.match(/(?:^|;)\s*color\s*:\s*(#[0-9a-fA-F]{6})/i);
    const bgMatch = cleanVal.match(/(?:^|;)\s*background-color\s*:\s*(#[0-9a-fA-F]{6})/i);
    const styles: string[] = [];
    if (colorMatch && ALLOWED_TEXT_COLORS.has(colorMatch[1].toLowerCase())) {
      styles.push(`color: ${colorMatch[1].toLowerCase()}`);
    }
    if (bgMatch && ALLOWED_HIGHLIGHT_COLORS.has(bgMatch[1].toLowerCase())) {
      styles.push(`background-color: ${bgMatch[1].toLowerCase()}`);
    }
    return styles.length > 0 ? `style="${styles.join('; ')}"` : null;
  }

  if (name === 'style' && (tag === 'th' || tag === 'td' || tag === 'tr' || tag === 'thead')) {
    const bgMatch = cleanVal.match(
      /(?:^|;)\s*background-color\s*:\s*(#[0-9a-fA-F]{6}|rgb\([^)]+\))/i
    );
    const colorMatch = cleanVal.match(
      /(?:^|;)\s*color\s*:\s*(#[0-9a-fA-F]{6}|rgb\([^)]+\))/i
    );
    const styles: string[] = [];
    const bgHex = bgMatch ? normalizeStyleColorValue(bgMatch[1]) : null;
    const textHex = colorMatch ? normalizeStyleColorValue(colorMatch[1]) : null;
    if (bgHex) styles.push(`background-color: ${bgHex}`);
    if (textHex && ALLOWED_TEXT_COLORS.has(textHex)) styles.push(`color: ${textHex}`);
    return styles.length > 0 ? `style="${styles.join('; ')}"` : null;
  }

  if (tag === 'a' && name === 'href') {
    const safeHref = sanitizeUrl(attrValue);
    if (!safeHref) return `href="#" data-broken-link="true"`;
    return `href="${safeHref.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer"`;
  }

  if (tag === 'img') {
    if (name === 'src') {
      const safeSrc = sanitizePolicyMediaUrl(attrValue, 'image');
      return safeSrc ? `src="${safeSrc.replace(/"/g, '&quot;')}"` : null;
    }
    if (name === 'alt' || name === 'title') {
      return `${name}="${cleanVal.slice(0, 200)}"`;
    }
    if (name === 'loading') {
      return 'loading="lazy"';
    }
  }

  if (tag === 'video') {
    if (name === 'src') {
      const safeSrc = sanitizePolicyMediaUrl(attrValue, 'video');
      return safeSrc ? `src="${safeSrc.replace(/"/g, '&quot;')}"` : null;
    }
    if (name === 'poster') {
      const safePoster = sanitizePolicyMediaUrl(attrValue, 'image');
      return safePoster ? `poster="${safePoster.replace(/"/g, '&quot;')}"` : null;
    }
    if (name === 'controls' || name === 'playsinline') {
      return name;
    }
    if (name === 'preload' && ['none', 'metadata', 'auto'].includes(cleanVal)) {
      return `preload="${cleanVal}"`;
    }
  }

  if (tag === 'source') {
    if (name === 'src') {
      const safeSrc = sanitizePolicyMediaUrl(attrValue, 'video');
      return safeSrc ? `src="${safeSrc.replace(/"/g, '&quot;')}"` : null;
    }
    if (name === 'type' && ['video/mp4', 'video/webm', 'video/ogg'].includes(cleanVal.toLowerCase())) {
      return `type="${cleanVal.toLowerCase()}"`;
    }
  }

  if (tag === 'iframe') {
    if (name === 'src') {
      return ALLOWED_VIDEO_EMBED_REGEX.test(attrValue.trim())
        ? `src="${attrValue.trim().replace(/"/g, '&quot;')}"`
        : null;
    }
    if (name === 'title') {
      return `title="${cleanVal.slice(0, 120) || 'Video'}"`;
    }
    if (name === 'allowfullscreen') {
      return 'allowfullscreen';
    }
    if (name === 'loading') {
      return 'loading="lazy"';
    }
    if (name === 'allow') {
      return 'allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"';
    }
  }

  if ((tag === 'td' || tag === 'th') && (name === 'colspan' || name === 'rowspan')) {
    const num = parseInt(cleanVal, 10);
    if (Number.isFinite(num) && num >= 1 && num <= 12) {
      return `${name}="${num}"`;
    }
    return null;
  }

  return null;
}

/**
 * Pure TypeScript HTML Sanitiser for Policy Content.
 * Works identically in browser and Node (`tsx`) test environments.
 * Strips scripts, iframes, embeds, event handlers, and unsafe URLs/attributes.
 */
export function sanitizePolicyHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';

  let html = rawHtml;

  // 1. Remove HTML comments and MS Word conditional comments
  html = html.replace(/<!--[\s\S]*?-->/g, '');

  // 2. Strip untrusted iframes (allow ONLY verified YouTube/Vimeo/FB video embeds)
  html = html.replace(/<iframe\b([^>]*)>[\s\S]*?<\/iframe>/gi, (full, attrs) => {
    const srcMatch = String(attrs || '').match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
    const candidateSrc = (srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || '').trim();
    return ALLOWED_VIDEO_EMBED_REGEX.test(candidateSrc) ? full : '';
  });
  html = html.replace(/<\/?iframe\b([^>]*)>/gi, (full, attrs) => {
    if (full.startsWith('</')) return full;
    const srcMatch = String(attrs || '').match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
    const candidateSrc = (srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || '').trim();
    return ALLOWED_VIDEO_EMBED_REGEX.test(candidateSrc) ? full : '';
  });

  // 2b. Strip forbidden container tags AND their contents (<script>, <style>, <object>, <svg>, etc.)
  for (const badTag of FORBIDDEN_BLOCK_TAGS) {
    const pairedRegex = new RegExp(`<${badTag}\\b[^>]*>[\\s\\S]*?<\\/${badTag}>`, 'gi');
    html = html.replace(pairedRegex, '');
    const singleRegex = new RegExp(`<\\/?${badTag}\\b[^>]*\\/?>`, 'gi');
    html = html.replace(singleRegex, '');
  }

  // 3. Normalize h1 -> h2 and h5/h6 -> h4 so document hierarchy inside the policy body stays clean
  html = html
    .replace(/<h1(\b[^>]*)>/gi, '<h2$1>')
    .replace(/<\/h1>/gi, '</h2>')
    .replace(/<h[56](\b[^>]*)>/gi, '<h4$1>')
    .replace(/<\/h[56]>/gi, '</h4>');

  // 4. Process every remaining HTML tag through the tag & attribute whitelist
  html = html.replace(/<\/?([a-zA-Z0-9:-]+)\b([^>]*)>/g, (fullMatch, rawTagName, rawAttrs) => {
    const isClosing = fullMatch.startsWith('</');
    const tag = String(rawTagName).toLowerCase();

    if (!ALLOWED_TAGS.has(tag)) {
      return '';
    }

    if (isClosing) {
      if (tag === 'br' || tag === 'hr' || tag === 'img' || tag === 'source') return '';
      return `</${tag}>`;
    }

    if (tag === 'br' || tag === 'hr') {
      return `<${tag}>`;
    }

    const keptAttrs: string[] = [];
    const seenAttrNames = new Set<string>();
    const attrRegex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let match: RegExpExecArray | null;

    while ((match = attrRegex.exec(rawAttrs)) !== null) {
      const attrName = match[1].toLowerCase();
      if (seenAttrNames.has(attrName)) continue;
      const attrVal = match[2] ?? match[3] ?? match[4] ?? '';
      const sanitizedAttr = sanitizeAttribute(tag, attrName, attrVal);
      if (sanitizedAttr) {
        seenAttrNames.add(attrName);
        keptAttrs.push(sanitizedAttr);
      }
    }

    if (tag === 'iframe') {
      const hasValidSrc = keptAttrs.some((a) => a.startsWith('src='));
      if (!hasValidSrc) return '';
      if (!keptAttrs.some((a) => a.startsWith('loading='))) keptAttrs.push('loading="lazy"');
      if (!keptAttrs.includes('allowfullscreen')) keptAttrs.push('allowfullscreen');
    }

    if (tag === 'img') {
      const hasValidSrc = keptAttrs.some((a) => a.startsWith('src='));
      if (!hasValidSrc) return '';
      if (!keptAttrs.some((a) => a.startsWith('loading='))) keptAttrs.push('loading="lazy"');
    }

    // Ensure callout divs always carry the appropriate callout class
    if (tag === 'div') {
      const calloutAttr = keptAttrs.find((a) => a.startsWith('data-callout='));
      if (calloutAttr) {
        const typeMatch = calloutAttr.match(/data-callout="(alert|info|tip)"/);
        if (typeMatch) {
          const calloutType = typeMatch[1];
          const withoutClass = keptAttrs.filter((a) => !a.startsWith('class='));
          withoutClass.push(`class="policy-callout policy-callout-${calloutType}"`);
          return `<div ${withoutClass.join(' ')}>`;
        }
      }
    }

    // Ensure star list ul always carries class="policy-star-list"
    if (tag === 'ul') {
      const isStar =
        keptAttrs.some((a) => a === 'data-list-type="star"') ||
        keptAttrs.some((a) => a.includes('policy-star-list'));
      if (isStar) {
        return `<ul class="policy-star-list" data-list-type="star">`;
      }
    }

    const attrString = keptAttrs.length > 0 ? ' ' + keptAttrs.join(' ') : '';
    return `<${tag}${attrString}>`;
  });

  return html.trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInlineMarkdownToHtml(text: string): string {
  let out = escapeHtml(text);
  // Links [label](url)
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label, url) => {
    const safeUrl = sanitizeUrl(url);
    if (!safeUrl) return label;
    return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  // Bold **text**
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic *text*
  out = out.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
  return out;
}

/**
 * Seamless Migration & Markdown-to-Rich-HTML Converter:
 * If a policy's stored content is legacy Markdown (like the existing 5 policies) or plain text,
 * convert it into clean semantic HTML (<h2>, <h3>, <p>, <ul>, <ol>, <li>, <table>, <strong>)
 * so both the rich-text editor and storefront reader render it identically.
 * If it is already HTML, sanitize and return it directly.
 */
export function ensurePolicyRichHtml(content: string): string {
  if (!content || typeof content !== 'string') return '';
  const trimmed = content.trim();
  if (!trimmed) return '';

  // Check if it already contains structural HTML tags
  if (/<(h[1-6]|p|ul|ol|li|table|div|blockquote|strong|em|mark|img|figure|video|iframe)\b[^>]*>/i.test(trimmed)) {
    return sanitizePolicyHtml(trimmed);
  }

  // Convert Markdown / plain-text blocks into semantic HTML
  const lines = trimmed.replace(/\r\n/g, '\n').split('\n');
  const htmlBlocks: string[] = [];
  let currentListType: 'ul' | 'ol' | 'star' | null = null;
  let currentListItems: string[] = [];
  let currentTableRows: string[][] = [];

  const flushList = () => {
    if (!currentListType || currentListItems.length === 0) return;
    if (currentListType === 'star') {
      htmlBlocks.push(
        `<ul class="policy-star-list" data-list-type="star">${currentListItems
          .map((item) => `<li>${item}</li>`)
          .join('')}</ul>`
      );
    } else {
      htmlBlocks.push(
        `<${currentListType}>${currentListItems.map((item) => `<li>${item}</li>`).join('')}</${currentListType}>`
      );
    }
    currentListType = null;
    currentListItems = [];
  };

  const flushTable = () => {
    if (currentTableRows.length === 0) return;
    // Filter out markdown separator row like |---|---|
    const dataRows = currentTableRows.filter(
      (row) => !row.every((cell) => /^[:\-\s]+$/.test(cell))
    );
    if (dataRows.length > 0) {
      const header = dataRows[0];
      const body = dataRows.slice(1);
      const theadHtml = `<thead><tr>${header
        .map((c) => `<th>${formatInlineMarkdownToHtml(c)}</th>`)
        .join('')}</tr></thead>`;
      const tbodyHtml =
        body.length > 0
          ? `<tbody>${body
              .map(
                (r) =>
                  `<tr>${r.map((c) => `<td>${formatInlineMarkdownToHtml(c)}</td>`).join('')}</tr>`
              )
              .join('')}</tbody>`
          : '';
      htmlBlocks.push(`<table>${theadHtml}${tbodyHtml}</table>`);
    }
    currentTableRows = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      flushList();
      flushTable();
      continue;
    }

    // Markdown Table row: | Col 1 | Col 2 |
    if (line.startsWith('|') && line.endsWith('|') && line.split('|').length >= 3) {
      flushList();
      const cells = line
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      currentTableRows.push(cells);
      continue;
    } else {
      flushTable();
    }

    // Headings
    if (line.startsWith('### ')) {
      flushList();
      htmlBlocks.push(`<h3>${formatInlineMarkdownToHtml(line.slice(4).trim())}</h3>`);
      continue;
    }
    if (line.startsWith('## ')) {
      flushList();
      htmlBlocks.push(`<h2>${formatInlineMarkdownToHtml(line.slice(3).trim())}</h2>`);
      continue;
    }
    if (line.startsWith('# ')) {
      flushList();
      htmlBlocks.push(`<h2>${formatInlineMarkdownToHtml(line.slice(2).trim())}</h2>`);
      continue;
    }

    // Star list: ★ item
    if (/^[★☆]\s+/.test(line)) {
      if (currentListType !== 'star') {
        flushList();
        currentListType = 'star';
      }
      currentListItems.push(formatInlineMarkdownToHtml(line.replace(/^[★☆]\s+/, '')));
      continue;
    }

    // Bullet list: - item or * item or • item
    if (/^[-*•]\s+/.test(line)) {
      if (currentListType !== 'ul') {
        flushList();
        currentListType = 'ul';
      }
      currentListItems.push(formatInlineMarkdownToHtml(line.replace(/^[-*•]\s+/, '')));
      continue;
    }

    // Numbered list: 1. item
    if (/^\d+\.\s+/.test(line)) {
      if (currentListType !== 'ol') {
        flushList();
        currentListType = 'ol';
      }
      currentListItems.push(formatInlineMarkdownToHtml(line.replace(/^\d+\.\s+/, '')));
      continue;
    }

    flushList();
    htmlBlocks.push(`<p>${formatInlineMarkdownToHtml(line)}</p>`);
  }

  flushList();
  flushTable();

  return sanitizePolicyHtml(htmlBlocks.join('\n'));
}

/**
 * PASTE FIDELITY ENGINE (Owner's Core Demand):
 * Pasting formatted text from ChatGPT, a web page, or Word keeps its bold, italic,
 * headings, bullet/numbered lists, and tables — same-to-same — while stripping junk styling
 * (foreign fonts, random background colours, MS Word Mso* noise) normalized to the store's reading style.
 *
 * Also supports "শুধু লেখা হিসেবে বসান" (Paste as plain text).
 */
export function normalizePastedPolicyContent(options: {
  clipboardHtml?: string;
  clipboardText?: string;
  pasteAsPlainText?: boolean;
}): string {
  const { clipboardHtml = '', clipboardText = '', pasteAsPlainText = false } = options;

  if (pasteAsPlainText) {
    const lines = (clipboardText || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return '';
    return lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('\n');
  }

  // If rich HTML is present on the clipboard (from ChatGPT rendered output, web page, or MS Word)
  if (clipboardHtml && clipboardHtml.trim()) {
    let cleaned = clipboardHtml;

    // Strip MS Word XML namespaces and wrapper fragments
    cleaned = cleaned
      .replace(/<\/?(?:o|w|m|v):[^>]*>/gi, '')
      .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '')
      .replace(/class="Mso[^"]*"/gi, '');

    // Convert <b style="font-weight:normal"> wrappers that Google Docs puts around everything
    cleaned = cleaned.replace(
      /<b\b[^>]*style="[^"]*font-weight\s*:\s*normal[^"]*"[^>]*>([\s\S]*?)<\/b>/gi,
      '$1'
    );

    // Unwrap arbitrary <font> tags to plain content
    cleaned = cleaned.replace(/<\/?font\b[^>]*>/gi, '');

    // Sanitize and normalize through our whitelist sanitizer
    const sanitized = sanitizePolicyHtml(cleaned);
    if (sanitized) return sanitized;
  }

  // Fallback to plain/markdown text from clipboard (e.g. ChatGPT "Copy" markdown button)
  if (clipboardText && clipboardText.trim()) {
    return ensurePolicyRichHtml(clipboardText);
  }

  return '';
}

/**
 * Extract plain readable text from policy HTML (for empty-body check, search, and word count).
 */
export function extractPlainTextFromPolicyHtml(html: string): string {
  if (!html || typeof html !== 'string') return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Z2. PRE-PUBLISH CHECKS
 * Before a policy is set to প্রকাশিত, run a short checklist and show the results in Bangla:
 *   1. Empty body (BLOCKS publishing)
 *   2. Empty headings (warning)
 *   3. Body links that do not resolve (warning)
 *   4. Leftover placeholder text e.g. "lorem", "xxx", "এখানে লিখুন" (warning)
 * Warnings advise; only an empty body blocks publishing.
 */
export interface PolicyPrePublishIssue {
  code: 'EMPTY_BODY' | 'EMPTY_HEADING' | 'BROKEN_LINK' | 'PLACEHOLDER_TEXT';
  blocking: boolean;
  titleBn: string;
  detailBn: string;
}

export interface PolicyPrePublishCheckResult {
  canPublish: boolean;
  hasBlockingIssues: boolean;
  hasWarnings: boolean;
  issues: PolicyPrePublishIssue[];
}

const PLACEHOLDER_TOKENS = [
  'lorem',
  'ipsum',
  'xxx',
  'এখানে লিখুন',
  'লিখুন এখানে',
  'tbd',
  'todo',
];

export function runPolicyPrePublishChecks(rawContent: string): PolicyPrePublishCheckResult {
  const html = ensurePolicyRichHtml(rawContent || '');
  const plainText = extractPlainTextFromPolicyHtml(html);
  const hasMediaOrTable = /<(img|video|iframe|table)\b/i.test(html);
  const issues: PolicyPrePublishIssue[] = [];

  // 1. Empty body check (BLOCKS publishing)
  if (!plainText && !hasMediaOrTable) {
    issues.push({
      code: 'EMPTY_BODY',
      blocking: true,
      titleBn: 'পলিসির মূল লেখা খালি রয়েছে',
      detailBn: 'খালি পলিসি প্রকাশ করা যাবে না। অনুগ্রহ করে পলিসির বিস্তারিত লিখুন।',
    });
  }

  // 2. Empty headings check (e.g. <h2></h2> or <h2><br></h2> or starter heading with empty section after it)
  const headingRegex = /<h([234])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let hMatch: RegExpExecArray | null;
  let emptyHeadingCount = 0;
  while ((hMatch = headingRegex.exec(html)) !== null) {
    const headingText = extractPlainTextFromPolicyHtml(hMatch[2]);
    if (!headingText) {
      emptyHeadingCount++;
    }
  }
  if (emptyHeadingCount > 0) {
    issues.push({
      code: 'EMPTY_HEADING',
      blocking: false,
      titleBn: `খালি শিরোনাম পাওয়া গেছে (${emptyHeadingCount}টি)`,
      detailBn: 'এক বা একাধিক শিরোনামে কোনো লেখা নেই। প্রকাশের আগে শিরোনামগুলো যাচাই করুন।',
    });
  }

  // 3. Broken / unresolved links check (<a href=""> or href="#" or missing scheme/path)
  const linkRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let lMatch: RegExpExecArray | null;
  const brokenLinks: string[] = [];
  while ((lMatch = linkRegex.exec(html)) !== null) {
    const attrs = lMatch[1] || '';
    const linkLabel = extractPlainTextFromPolicyHtml(lMatch[2]) || 'লিঙ্ক';
    const hrefMatch = attrs.match(/href="([^"]*)"/i);
    const href = (hrefMatch ? hrefMatch[1] : '').trim();
    const isMarkedBroken = /data-broken-link="true"/i.test(attrs);

    const isValidHref =
      !isMarkedBroken &&
      href.length > 0 &&
      href !== '#' &&
      href !== 'http://' &&
      href !== 'https://' &&
      (/^(https?:\/\/|mailto:|tel:|\/|\?)/i.test(href));

    if (!isValidHref) {
      brokenLinks.push(linkLabel);
    }
  }
  if (brokenLinks.length > 0) {
    issues.push({
      code: 'BROKEN_LINK',
      blocking: false,
      titleBn: `অসম্পূর্ণ বা অকার্যকর লিঙ্ক রয়েছে (${brokenLinks.length}টি)`,
      detailBn: `লিঙ্ক ঠিকানা যাচাই করুন: ${brokenLinks.slice(0, 3).join(', ')}`,
    });
  }

  // 4. Leftover placeholder text check ("lorem", "xxx", "এখানে লিখুন", etc.)
  const lowerPlain = plainText.toLowerCase();
  const matchedPlaceholders = PLACEHOLDER_TOKENS.filter((token) => {
    const t = token.toLowerCase();
    if (/^[a-z]+$/.test(t)) {
      const wordBoundary = new RegExp(`\\b${t}\\b`, 'i');
      return wordBoundary.test(lowerPlain);
    }
    return lowerPlain.includes(t);
  });

  if (matchedPlaceholders.length > 0) {
    issues.push({
      code: 'PLACEHOLDER_TEXT',
      blocking: false,
      titleBn: 'প্লেসহোল্ডার বা অসম্পূর্ণ লেখা রয়েছে',
      detailBn: `পলিসির ভেতরে নমুনা শব্দ পাওয়া গেছে (${matchedPlaceholders.map((m) => `"${m}"`).join(', ')})।`,
    });
  }

  const hasBlockingIssues = issues.some((i) => i.blocking);
  const hasWarnings = issues.some((i) => !i.blocking);

  return {
    canPublish: !hasBlockingIssues,
    hasBlockingIssues,
    hasWarnings,
    issues,
  };
}

/**
 * §3 AUTO-BUILT সূচিপত্র (Table of Contents) Extractor & Anchor ID Injector
 * Extracts every <h2> and <h3> from the policy HTML, injects deterministic `id="policy-sec-N"`
 * attributes, and wraps tables in a horizontal scroll container so wide tables never overflow at 360px.
 */
export interface PolicyTocItem {
  id: string;
  text: string;
  level: 2 | 3;
}

export function preparePolicyStorefrontHtml(rawContent: string): {
  html: string;
  toc: PolicyTocItem[];
} {
  const cleanHtml = ensurePolicyRichHtml(rawContent || '');
  const toc: PolicyTocItem[] = [];
  let sectionCounter = 0;

  // Inject deterministic anchor IDs into <h2> and <h3>
  let htmlWithAnchors = cleanHtml.replace(
    /<h([23])\b([^>]*)>([\s\S]*?)<\/h\1>/gi,
    (fullMatch, levelStr, attrs, innerHtml) => {
      const text = extractPlainTextFromPolicyHtml(innerHtml);
      if (!text) return fullMatch;
      sectionCounter++;
      const id = `policy-sec-${sectionCounter}`;
      const level = Number(levelStr) === 3 ? 3 : 2;
      toc.push({ id, text, level });
      const attrsWithoutId = String(attrs || '').replace(/\bid="[^"]*"/gi, '').trim();
      const extraAttrs = attrsWithoutId ? ` ${attrsWithoutId}` : '';
      return `<h${level} id="${id}"${extraAttrs}>${innerHtml}</h${level}>`;
    }
  );

  // Wrap <table> elements in a responsive horizontal scroll wrapper for 360px mobile safety
  htmlWithAnchors = htmlWithAnchors.replace(
    /<table\b([^>]*)>([\s\S]*?)<\/table>/gi,
    '<div class="policy-table-scroll-wrapper overflow-x-auto max-w-full my-4"><table class="policy-table"$1>$2</table></div>'
  );

  // Wrap standalone <iframe> embeds in responsive 16:9 wrapper if not already wrapped
  htmlWithAnchors = htmlWithAnchors.replace(
    /(?!<div[^>]*class="[^"]*policy-video-wrapper[^"]*"[^>]*>)(<iframe\b[^>]*>[\s\S]*?<\/iframe>)/gi,
    '<div class="policy-video-wrapper">$1</div>'
  );

  return {
    html: htmlWithAnchors,
    toc,
  };
}

const POLICY_BANGLA_DISPLAY_NAME_MAP: Record<string, string> = {
  'refound policy': 'রিফান্ড পলিসি',
  'refund policy': 'রিফান্ড পলিসি',
  'refund & cancellation policy': 'রিফান্ড পলিসি',
  'রিফান্ড নীতিমালা': 'রিফান্ড পলিসি',
  'return policy': 'রিটার্ন পলিসি',
  'return & refund policy': 'রিটার্ন ও রিফান্ড পলিসি',
  'রিটার্ন নীতিমালা': 'রিটার্ন পলিসি',
  'exchange policy': 'এক্সচেঞ্জ পলিসি',
  'এক্সচেঞ্জ নীতিমালা': 'এক্সচেঞ্জ পলিসি',
  'privacy policy': 'প্রাইভেসি পলিসি',
  'গোপনীয়তা নীতিমালা': 'প্রাইভেসি পলিসি',
  'terms of service': 'ব্যবহারের শর্তাবলী',
  'terms & conditions': 'ব্যবহারের শর্তাবলী',
  'সেবার শর্তাবলী': 'ব্যবহারের শর্তাবলী',
  'shipping policy': 'শিপিং ও ডেলিভারি পলিসি',
  'delivery policy': 'শিপিং ও ডেলিভারি পলিসি',
};

export function normalizePolicyDisplayTitleBn(
  rawTitle?: string | null,
  rawTitleBn?: string | null,
  rawSlug?: string | null,
  fallbackIndex = 1
): string {
  const candidates = [rawTitle, rawTitleBn].map((v) => String(v || '').trim()).filter(Boolean);
  for (const c of candidates) {
    const mapped = POLICY_BANGLA_DISPLAY_NAME_MAP[c.toLowerCase()];
    if (mapped) return mapped;
  }
  const slugLower = String(rawSlug || '').trim().toLowerCase();
  if (slugLower === 'refund' || slugLower === 'refund-policy') {
    const first = candidates[0] || '';
    if (!first || /refo?und/i.test(first)) return 'রিফান্ড পলিসি';
  }
  // Prefer Bangla candidate if available
  const banglaCandidate = candidates.find((c) => /[\u0980-\u09FF]/.test(c));
  if (banglaCandidate) {
    return POLICY_BANGLA_DISPLAY_NAME_MAP[banglaCandidate.toLowerCase()] || banglaCandidate;
  }
  return candidates[0] || `পলিসি ${fallbackIndex}`;
}

/**
 * Helper to normalize a StorePolicy record so `status`, `active`, `showInFooter`, `order`,
 * Bangla display title, and §5 contact-string fix are always consistent while keeping existing slugs unchanged.
 */
export function normalizeStorePolicyRecord(
  policy: Partial<StorePolicy>,
  index: number
): StorePolicy {
  const isPublished =
    policy.status === 'draft'
      ? false
      : policy.status === 'published'
      ? true
      : policy.active !== false;

  const fixedContent = applyAuthorisedPolicyContactFix(policy.content || '').text;
  const rawTitleForSlug = (policy.title || policy.titleBn || `policy-${index + 1}`).trim();
  const preservedSlug = (
    policy.slug || buildPolicySlugFromName(rawTitleForSlug, index + 1)
  )
    .trim()
    .toLowerCase();
  const displayTitleBn = normalizePolicyDisplayTitleBn(
    policy.title,
    policy.titleBn,
    preservedSlug,
    index + 1
  );

  return {
    id: policy.id || `pol-${index + 1}`,
    slug: preservedSlug,
    title: displayTitleBn,
    titleBn: displayTitleBn,
    content: fixedContent,
    active: isPublished,
    status: isPublished ? 'published' : 'draft',
    showInFooter: policy.showInFooter !== false,
    internalNote: typeof policy.internalNote === 'string' ? policy.internalNote : '',
    lastEditedBy: typeof policy.lastEditedBy === 'string' ? policy.lastEditedBy : undefined,
    badgeText: policy.badgeText,
    iconName: policy.iconName,
    order: typeof policy.order === 'number' && Number.isFinite(policy.order) ? policy.order : index + 1,
    updatedAt: policy.updatedAt || '2026-11-22T00:00:00.000Z',
  };
}

/**
 * Returns the published, footer-visible policies sorted in the admin's drag order.
 * Draft policies NEVER appear on the storefront or in the footer.
 */
export function getStorefrontFooterPolicies(
  policies: StorePolicy[] | undefined,
  fallbackPolicies: StorePolicy[]
): StorePolicy[] {
  const source = Array.isArray(policies) && policies.length > 0 ? policies : fallbackPolicies;
  return source
    .map((p, idx) => normalizeStorePolicyRecord(p, idx))
    .filter((p) => p.status === 'published' && p.active !== false && p.showInFooter !== false)
    .sort((a, b) => a.order - b.order);
}

/**
 * Resolves a single published policy for the storefront reading page by slug or id.
 * Returns null if the policy does not exist or is a draft (`status === 'draft'` / `active === false`).
 */
export function resolveCanonicalEnglishPolicySlug(
  slugOrTab: string,
  matchedPolicy?: StorePolicy | null
): string {
  const rawTarget = (slugOrTab || '').trim();
  const target = rawTarget.toLowerCase();
  const banglaAliasTargetMap: Array<[RegExp, string]> = [
    [/রিটার্ন|ফেরত/, 'return'],
    [/এক্সচেঞ্জ|বদল/, 'exchange'],
    [/প্রাইভেসি|গোপনীয়তা/, 'privacy'],
    [/শর্তাবলী|টার্মস|ব্যবহার/, 'terms'],
    [/রিফান্ড/, 'refund'],
    [/শিপিং|ডেলিভারি/, 'shipping'],
    [/ওয়ারেন্টি|গ্যারান্টি/, 'warranty'],
    [/কুকি/, 'cookie-policy'],
    [/জিজ্ঞাসা|faq/i, 'faq'],
  ];
  if (matchedPolicy?.slug && /^[a-z0-9-]+$/i.test(matchedPolicy.slug)) {
    return matchedPolicy.slug.toLowerCase();
  }
  for (const [regex, canonical] of banglaAliasTargetMap) {
    if (regex.test(target)) return canonical;
  }
  const ascii = target
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return ascii || 'return';
}

export function resolvePublishedPolicyBySlug(
  slugOrTab: string,
  siteSettings?: Partial<SiteSettings> | null,
  fallbackPolicies: StorePolicy[] = []
): StorePolicy | null {
  const rawList =
    Array.isArray(siteSettings?.storePolicies) && siteSettings!.storePolicies!.length > 0
      ? siteSettings!.storePolicies!
      : fallbackPolicies;

  const normalizedList = rawList.map((p, idx) => normalizeStorePolicyRecord(p, idx));
  let decodedTarget = (slugOrTab || '').trim();
  try {
    decodedTarget = decodeURIComponent(decodedTarget);
  } catch {}
  const target = decodedTarget.trim().toLowerCase();
  if (!target) return null;

  // Match exact slug, legacy shorthand aliases ('return' <-> 'return-policy'), and Bangla URL aliases
  const aliasMap: Record<string, string[]> = {
    return: ['return', 'return-policy'],
    'return-policy': ['return', 'return-policy'],
    'রিটার্ন': ['return', 'return-policy'],
    'রিটার্ন-পলিসি': ['return', 'return-policy'],
    exchange: ['exchange', 'exchange-policy'],
    'exchange-policy': ['exchange', 'exchange-policy'],
    'এক্সচেঞ্জ': ['exchange', 'exchange-policy'],
    'এক্সচেঞ্জ-পলিসি': ['exchange', 'exchange-policy'],
    privacy: ['privacy', 'privacy-policy'],
    'privacy-policy': ['privacy', 'privacy-policy'],
    'প্রাইভেসি': ['privacy', 'privacy-policy'],
    'প্রাইভেসি-পলিসি': ['privacy', 'privacy-policy'],
    terms: ['terms', 'terms-of-service'],
    'terms-of-service': ['terms', 'terms-of-service'],
    'শর্তাবলী': ['terms', 'terms-of-service'],
    refund: ['refund', 'refund-policy'],
    'refund-policy': ['refund', 'refund-policy'],
    'রিফান্ড': ['refund', 'refund-policy'],
    'রিফান্ড-পলিসি': ['refund', 'refund-policy'],
    shipping: ['shipping', 'shipping-policy'],
    'shipping-policy': ['shipping', 'shipping-policy'],
    'শিপিং-পলিসি': ['shipping', 'shipping-policy'],
    'ডেলিভারি-পলিসি': ['shipping', 'shipping-policy'],
  };

  let candidates = aliasMap[target];
  if (!candidates && /[\u0980-\u09FF]/.test(target)) {
    const canonical = resolveCanonicalEnglishPolicySlug(target);
    candidates = aliasMap[canonical] || [canonical, target];
  }
  if (!candidates) {
    candidates = [target];
  }

  const found = normalizedList.find(
    (p) =>
      candidates.includes(p.slug.toLowerCase()) ||
      p.id.toLowerCase() === target
  );

  if (!found) return null;
  if (found.status === 'draft' || found.active === false) {
    return null;
  }

  return found;
}
