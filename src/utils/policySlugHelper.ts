import type { StorePolicy } from '../types';

/**
 * Lightweight policy slug resolver extracted from policyRichTextEngine.ts
 * so the storefront initial bundle does not pull the 50KB rich-text policy engine.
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

export function getStorefrontFooterPoliciesLite(
  policies: StorePolicy[] | undefined,
  fallbackPolicies: StorePolicy[]
): StorePolicy[] {
  const source = Array.isArray(policies) && policies.length > 0 ? policies : fallbackPolicies;
  return source
    .map((p, idx) => {
      const isPublished =
        p.status === 'draft'
          ? false
          : p.status === 'published'
          ? true
          : p.active !== false;
      const slug = (p.slug || p.id || `policy-${idx + 1}`).trim().toLowerCase();
      return {
        ...p,
        id: p.id || `policy-${idx + 1}`,
        slug,
        status: (isPublished ? 'published' : 'draft') as 'published' | 'draft',
        active: isPublished,
        showInFooter: p.showInFooter !== false,
        order: typeof p.order === 'number' ? p.order : idx + 1,
      };
    })
    .filter((p) => p.status === 'published' && p.active !== false && p.showInFooter !== false)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}
