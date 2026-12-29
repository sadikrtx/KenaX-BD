import { Language } from '../context/LanguageContext';

/**
 * Allowed English proper nouns & technical acronyms in Bangla mode (Part C).
 * If a parenthetical contains ONLY one of these terms (or A4 / 80mm / PNG / PDF / COD / SKU / API / URL / ID / IP / SEO / QR / OTP / CSV / Excel / TrxID / CAPI / GA4 / POS),
 * it is a valid technical specifier, NOT a dual-language translation label.
 */
const ALLOWED_TECH_PARENTHETICALS = new Set([
  'SKU', 'API', 'URL', 'ID', 'IP', 'SEO', 'OTP', 'CSV', 'Excel', 'PDF', 'PNG', 'JPG', 'WEBP', 'SVG',
  'A4', '80mm', '80MM', 'POS', 'TrxID', 'CAPI', 'GA4', 'GTM', 'SSL', 'SMTP', 'DNS', 'Webhook', 'JSON',
  'BDT', '৳', '%', '24/7', 'IPv4 / IPv6', 'SHA-256', 'GSM', 'Unicode',
]);

const BN_REGEX = /[\u0980-\u09FF]/;
const EN_ALPHA_REGEX = /[A-Za-z]{2,}/;

/**
 * Checks whether a parenthetical English fragment is an allowed technical/brand term
 * rather than a translation of the Bangla label.
 */
function isAllowedTechnicalParenthetical(inner: string): boolean {
  const cleaned = inner.trim();
  if (ALLOWED_TECH_PARENTHETICALS.has(cleaned)) return true;
  if (/^(A4|80\s*mm|POS|PDF|PNG|CSV|SKU|OTP|API|URL|IP|ID|SEO|CAPI|GA4|GTM|TrxID|BDT)$/i.test(cleaned)) return true;
  // Numbers/dimensions/currency only (e.g. "৳60", "3", "100%", "1200x600")
  if (/^[0-9০-৯x×*./\-\s%৳+,]+$/.test(cleaned)) return true;
  return false;
}

/**
 * Part A — Strip any dual-language pattern from a string and return ONLY the active language's label.
 * Patterns handled:
 * 1. "বাংলা (English)" -> "বাংলা" (in bn) or "English" (in en)
 * 2. "English (বাংলা)" -> "বাংলা" (in bn) or "English" (in en)
 * 3. "বাংলা / English" or "English / বাংলা" -> single active language
 * 4. "বাংলা · English" or "English · বাংলা" -> single active language
 */
/**
 * Checks whether a Bangla + (English) pair looks like genuine user/message text
 * (e.g., "ডেলিভারি চার্জ কত? (sync test 4)") rather than a static UI dual label
 * (e.g., "ড্যাশবোর্ড (Dashboard)").
 */
function isNaturalMessagePair(bnSegment: string, enSegment: string): boolean {
  if (/[?？!।]/.test(bnSegment)) return true;
  if (/\d/.test(enSegment) && /[A-Za-z]/.test(enSegment)) return true;
  if (/\b(?:test|sync|msg|reply|order|id|note|demo)\b/i.test(enSegment)) return true;
  return false;
}

export function stripDualLabel(raw: string, lang: Language): string {
  if (!raw || typeof raw !== 'string') return raw;
  if (!BN_REGEX.test(raw) || !EN_ALPHA_REGEX.test(raw)) return raw;

  let text = raw;

  // Pattern 1: "বাংলা টেক্সট (English Text)"
  const bnWithEnParen = /^([^\n()]*[\u0980-\u09FF][^\n()]*?)\s*\(([A-Za-z][A-Za-z0-9\s/&.,'·\-+%]*)\)(\s*[:：]?)$/;
  const m1 = text.match(bnWithEnParen);
  if (m1) {
    const bnPart = m1[1].trim();
    const enPart = m1[2].trim();
    const suffix = m1[3] || '';
    if (isNaturalMessagePair(bnPart, enPart)) {
      return raw;
    }
    if (!isAllowedTechnicalParenthetical(enPart)) {
      return (lang === 'bn' ? bnPart : enPart) + suffix;
    }
    if (lang === 'en') {
      const translatedBn = translateStaticUiText(bnPart, 'en');
      if (translatedBn !== bnPart) {
        return `${translatedBn} (${enPart})${suffix}`;
      }
    }
  }

  // Pattern 2: "English Text (বাংলা টেক্সট)"
  const enWithBnParen = /^([A-Za-z0-9][^\n()\u0980-\u09FF]*?)\s*\(([^\n()]*[\u0980-\u09FF][^\n()]*)\)(\s*[:：]?)$/;
  const m2 = text.match(enWithBnParen);
  if (m2) {
    const enPart = m2[1].trim();
    const bnPart = m2[2].trim();
    const suffix = m2[3] || '';
    if (isNaturalMessagePair(bnPart, enPart)) {
      return raw;
    }
    // Keep pure leading emoji/number prefix if present on enPart when switching to bn
    const leadingPrefixMatch = enPart.match(/^([0-9]+\.\s+|[^\w\s]+\s+)/);
    const prefix = leadingPrefixMatch ? leadingPrefixMatch[1] : '';
    const cleanBn = bnPart.startsWith(prefix.trim()) ? bnPart : (prefix && !/^[\u0980-\u09FF]/.test(prefix) ? `${prefix}${bnPart}` : bnPart);
    return (lang === 'bn' ? cleanBn : enPart) + suffix;
  }

  // Pattern 3: Inline parenthetical inside longer string, e.g. "১. ক্যাশ অন ডেলিভারি (Cash on Delivery)" or "পণ্যটি লুকানো (Hidden) আছে"
  if (text.includes('(') && text.includes(')')) {
    // Inline Bangla followed by English in parens at the end
    text = text.replace(
      /([\u0980-\u09FF][^\n()]*?)\s*\(([A-Za-z][A-Za-z0-9\s/&,\-']+)\)/g,
      (full, bnSegment: string, enSegment: string) => {
        const cleanEn = enSegment.trim();
        if (isAllowedTechnicalParenthetical(cleanEn) || isNaturalMessagePair(bnSegment, cleanEn)) return full;
        return lang === 'bn' ? bnSegment.trim() : cleanEn;
      }
    );
    // Inline English followed by Bangla in parens
    text = text.replace(
      /([A-Za-z][A-Za-z0-9\s/&,\-']*?)\s*\(([^\n()]*[\u0980-\u09FF][^\n()]*)\)/g,
      (full, enSegment: string, bnSegment: string) => {
        const cleanEn = enSegment.trim();
        const cleanBn = bnSegment.trim();
        if (isNaturalMessagePair(cleanBn, cleanEn)) return full;
        if (isAllowedTechnicalParenthetical(cleanEn)) {
          return lang === 'bn' ? `${cleanEn} (${cleanBn})` : cleanEn;
        }
        return lang === 'bn' ? cleanBn : cleanEn;
      }
    );
  }

  // Pattern 4: "বাংলা / English" or "English / বাংলা" or "বাংলা · English"
  const slashOrDotParts = text.split(/\s*(?:\/|·|\|)\s*/);
  if (slashOrDotParts.length === 2) {
    const [p1, p2] = slashOrDotParts;
    const p1HasBn = BN_REGEX.test(p1) && !EN_ALPHA_REGEX.test(p1);
    const p2HasEn = EN_ALPHA_REGEX.test(p2) && !BN_REGEX.test(p2);
    if (p1HasBn && p2HasEn && !isAllowedTechnicalParenthetical(p2)) {
      return lang === 'bn' ? p1.trim() : p2.trim();
    }
    const p1HasEn = EN_ALPHA_REGEX.test(p1) && !BN_REGEX.test(p1);
    const p2HasBn = BN_REGEX.test(p2) && !EN_ALPHA_REGEX.test(p2);
    if (p1HasEn && p2HasBn && !isAllowedTechnicalParenthetical(p1)) {
      return lang === 'bn' ? p2.trim() : p1.trim();
    }
  }

  return text;
}

/**
 * Bidirectional UI Dictionary for static labels across Admin & Storefront.
 * Ensures that even static strings inside sub-components switch cleanly between Bangla and English.
 * Format: [Bangla, English]
 */
const UI_PHRASE_PAIRS: Array<[string, string]> = [
  // Admin Sidebar Sections
  ['কোর', 'CORE'],
  ['বিক্রয় ও অর্ডার', 'SALES'],
  ['ক্যাটালগ', 'CATALOG'],
  ['মার্কেটিং ও অ্যাডস', 'MARKETING & ADS'],
  ['সাপ্লায়ার ও ডিলার', 'SUPPLIERS & DEALERS'],
  ['গ্রাহক', 'CUSTOMERS'],
  ['লজিস্টিকস', 'LOGISTICS'],
  ['অটোমেশন', 'AUTOMATION'],
  ['স্টাফ ও অ্যাক্সেস', 'STAFF & RBAC'],
  ['সিস্টেম', 'SYSTEM'],

  // Admin Sidebar Menu Items & Tabs
  ['ড্যাশবোর্ড', 'Dashboard'],
  ['অ্যানালিটিক্স', 'Analytics'],
  ['অর্ডারসমূহ', 'Orders'],
  ['কনফার্মড অর্ডার', 'Confirmed Orders'],
  ['অসম্পূর্ণ অর্ডার', 'Incomplete Orders'],
  ['অর্ডার সেটিংস', 'Order Settings'],
  ['অর্ডার সুরক্ষা', 'Order Protection'],
  ['ক্রয় নোটিফিকেশন', 'Sales Pop'],
  ['কার্ট অ্যাক্টিভিটি', 'Cart Activities'],
  ['উইশলিস্ট অ্যাক্টিভিটি', 'Wishlist Activities'],
  ['পেমেন্টসমূহ', 'Payments'],
  ['অগ্রিম পেমেন্ট', 'Advance Payment'],
  ['ডেলিভারি অগ্রিম', 'Delivery Advance'],
  ['পণ্যসমূহ', 'Products'],
  ['ক্যাটাগরি', 'Categories'],
  ['ভ্যারিয়েন্ট ও সাইজ', 'Variants & Sizes'],
  ['ভ্যারিয়েন্ট এবং সাইজ', 'Variants & Sizes'],
  ['কম্বো ও বান্ডেল', 'Combos & Bundles'],
  ['কম্বো এবং বান্ডেল', 'Combos & Bundles'],
  ['খরচ ও ব্যয়', 'Costs & Expenses'],
  ['ইনভেন্টরি', 'Inventory'],
  ['কুপন ও প্রোমো', 'Coupons & Promos'],
  ['অফার পপআপ', 'Get Offers'],
  ['পেমেন্ট গেটওয়ে', 'Payment Gateways'],
  ['ফেসবুক ও ইনস্টাগ্রাম অ্যাডস', 'Facebook & Instagram Ads'],
  ['টিকটক অ্যাডস', 'TikTok Ads'],
  ['গুগল অ্যাডস ও GA4', 'Google Ads & GA4'],
  ['বিজ্ঞাপন ও ক্যাম্পেইন', 'Campaigns & Boost'],
  ['ল্যান্ডিং পেজ', 'Landing Pages'],
  ['ড্রপশিপিং সোর্স', 'Dropshipping Source'],
  ['ডিলার খাতা', 'Dealers Ledger'],
  ['গ্রাহকবৃন্দ', 'Customers'],
  ['রিভিউ মডারেশন', 'Reviews Moderation'],
  ['ডেলিভারি ও কুরিয়ার', 'Delivery & Couriers'],
  ['কুরিয়ার খাতা', 'Courier Khata'],
  ['ফ্রড চেকার', 'Courier Fraud Checker'],
  ['কুরিয়ার ফ্রড চেকার', 'Courier Fraud Checker'],
  ['চ্যাট বট', 'Chat Bot'],
  ['হোয়াটসঅ্যাপ অটোমেশন', 'WhatsApp Automation'],
  ['টেলিগ্রাম বট', 'Telegram Bot'],
  ['এসএমএস গেটওয়ে', 'SMS Gateway & Alerts'],
  ['জিমেইল অ্যালার্ট', 'Gmail Alerts & Templates'],
  ['স্টাফ ম্যানেজমেন্ট', 'Staff Management'],
  ['রোল ও পারমিশন', 'Roles & Permissions'],
  ['ইন্টিগ্রেশন', 'Integrations'],
  ['মিউজ পারমিশন', 'Muse Permission'],
  ['অ্যালার্ট সেন্টার', 'Alert Center'],
  ['সিস্টেম মেইনটেনেন্স', 'System Maintenance'],
  ['অ্যাক্টিভিটি লগ', 'Activity Logs'],
  ['অ্যাক্টিভিটি লগস', 'Activity Logs'],
  ['SEO ও মেটা ট্যাগ', 'SEO & Meta Tags'],
  ['প্রাইভেসি ও পলিসি', 'Privacy & Store Policies'],
  ['আইপি ম্যানেজমেন্ট', 'IP Management'],
  ['হিসাব ও রিপোর্ট', 'Accounting & Reports'],
  ['সেটিংস', 'Settings'],

  // Admin Sidebar & Header Chrome
  ['মেনু খুঁজুন...', 'Search menu...'],
  ['মেনু খুঁজুন', 'Search menu'],
  ['কোনো মেনু পাওয়া যায়নি', 'No matching menu item'],
  ['সার্চ মুছুন', 'Clear search'],
  ['লাইভ স্টোর', 'Live Store'],
  ['লগ আউট', 'Sign Out'],
  ['সুপার অ্যাডমিন', 'Super Admin'],
  ['অ্যাডমিন', 'Admin'],
  ['ম্যানেজার', 'Manager'],
  ['স্টাফ', 'Staff'],
  ['সাইডবার ছোট করুন', 'Collapse Sidebar'],
  ['সাইডবার বড় করুন', 'Expand Sidebar'],
  ['কুইক ফ্রড চেক', 'Quick Fraud Check'],
  ['কুরিয়ার ফ্রড চেক', 'Courier Fraud Check'],
  ['বিজ্ঞপ্তি', 'Notifications'],
  ['সবগুলো পঠিত হিসেবে চিহ্নিত করুন', 'Mark all as read'],
  ['কোনো নতুন বিজ্ঞপ্তি নেই', 'No new notifications'],
  ['দিন মোড', 'Light Mode'],
  ['রাত মোড', 'Dark Mode'],

  // Storefront Navigation & Common Labels
  ['হোম', 'Home'],
  ['শপ', 'Shop'],
  ['সব পণ্য', 'All Products'],
  ['সব প্রোডাক্ট', 'All Products'],
  ['ক্যাটাগরিসমূহ', 'Categories'],
  ['ফ্ল্যাশ সেল', 'Flash Sale'],
  ['হট ডিল', 'Hot Deals'],
  ['নতুন কালেকশন', 'New Arrivals'],
  ['বেস্ট সেলার', 'Best Sellers'],
  ['বেস্ট সেলস', 'Best Sales'],
  ['জনপ্রিয়', 'Popular'],
  ['ট্রেন্ডিং', 'Trending'],
  ['ফ্যাশন', 'Fashion'],
  ['অর্ডার ট্র্যাক', 'Track Order'],
  ['অর্ডার ট্র্যাক করুন', 'Track Order'],
  ['উইশলিস্ট', 'Wishlist'],
  ['কার্ট', 'Cart'],
  ['শপিং কার্ট', 'Shopping Cart'],
  ['চেকআউট', 'Checkout'],
  ['যোগাযোগ', 'Contact'],
  ['আমাদের সম্পর্কে', 'About Us'],
  ['প্রশ্ন ও উত্তর', 'FAQ'],
  ['সাধারণ জিজ্ঞাসা', 'Frequently Asked Questions'],
  ['রিটার্ন পলিসি', 'Return Policy'],
  ['রিটার্ন ও এক্সচেঞ্জ পলিসি', 'Return & Exchange Policy'],
  ['এক্সচেঞ্জ পলিসি', 'Exchange Policy'],
  ['প্রাইভেসি পলিসি', 'Privacy Policy'],
  ['ব্যবহারের শর্তাবলী', 'Terms & Conditions'],
  ['শিপিং ও ডেলিভারি পলিসি', 'Shipping & Delivery Policy'],
  ['শিপিং পলিসি', 'Shipping Policy'],
  ['ট্রেড লাইসেন্স:', 'Trade Licence:'],
  ['খোলা আছে', 'Open Now'],
  ['এখন খোলা', 'Open Now'],
  ['এখন বন্ধ', 'Closed Now'],
  ['বন্ধ আছে', 'Closed'],
  ['বিরতি চলছে', 'On Break'],
  ['সব দেখুন', 'View All'],
  ['আরও দেখুন', 'See More'],
  ['বিস্তারিত দেখুন', 'View Details'],
  ['এখনই কিনুন', 'Buy Now'],
  ['অর্ডার করুন', 'Order Now'],
  ['কার্টে যোগ করুন', 'Add to Cart'],
  ['ব্যাগ-এ যোগ করুন', 'Add to Bag'],
  ['স্টকে আছে', 'In Stock'],
  ['স্টক আউট', 'Out of Stock'],
  ['স্টক শেষ', 'Out of Stock'],
  ['সীমিত স্টক', 'Low Stock'],
  ['হট', 'Hot'],
  ['নতুন', 'New'],
  ['ছাড়', 'Sale'],
  ['অফার', 'Offer'],

  // Shop Filters & Catalog
  ['ফিল্টার', 'Filters'],
  ['ফিল্টার ও সর্ট', 'Filter & Sort'],
  ['সব মুছুন', 'Clear All'],
  ['রিসেট করুন', 'Reset'],
  ['রিসেট', 'Reset'],
  ['মূল্য সীমা', 'Price Range'],
  ['সর্বনিম্ন', 'Min'],
  ['সর্বোচ্চ', 'Max'],
  ['সাইজ', 'Size'],
  ['রঙ', 'Color'],
  ['কালার', 'Color'],
  ['স্টক ও অফার', 'Stock & Offers'],
  ['শুধু স্টকে থাকা পণ্য', 'In Stock Only'],
  ['শুধু ডিসকাউন্ট পণ্য', 'Discounted Only'],
  ['সাজান:', 'Sort by:'],
  ['সর্ট করুন', 'Sort By'],
  ['ডিফল্ট', 'Default'],
  ['নতুন পণ্য আগে', 'Newest First'],
  ['দাম: কম থেকে বেশি', 'Price: Low to High'],
  ['দাম: বেশি থেকে কম', 'Price: High to Low'],
  ['সবচেয়ে জনপ্রিয়', 'Most Popular'],
  ['সর্বোচ্চ ছাড়', 'Biggest Discount'],
  ['কোনো পণ্য পাওয়া যায়নি', 'No products found'],
  ['ফিল্টার পরিবর্তন করে আবার চেষ্টা করুন', 'Try adjusting or clearing your active filters'],
  ['ফিল্টার রিসেট করুন', 'Reset Filters'],
  ['পণ্য দেখুন', 'Show Products'],
  ['সম্প্রতি দেখা পণ্য', 'Recently Viewed'],

  // Order Statuses & Payment Statuses
  ['অপেক্ষমান', 'Pending'],
  ['পেন্ডিং', 'Pending'],
  ['কনফার্মড', 'Confirmed'],
  ['প্রসেসিং', 'Processing'],
  ['প্রসেসিং চলছে', 'Processing'],
  ['প্যাকেজিং', 'Packaging'],
  ['শিপড', 'Shipped'],
  ['কুরিয়ারে দেওয়া হয়েছে', 'Handed to Courier'],
  ['পথে আছে', 'In Transit'],
  ['ডেলিভার্ড', 'Delivered'],
  ['ডেলিভারি সম্পন্ন', 'Delivered'],
  ['বাতিল', 'Cancelled'],
  ['বাতিলকৃত', 'Cancelled'],
  ['ফেক অর্ডার', 'Fake Order'],
  ['ফেরত', 'Returned'],
  ['রিটার্নড', 'Returned'],
  ['রিফান্ডেড', 'Refunded'],
  ['হোল্ড', 'On Hold'],
  ['সম্পূর্ণ পরিশোধিত', 'Paid'],
  ['পরিশোধিত', 'Paid'],
  ['অপরিশোধিত', 'Unpaid'],
  ['বকেয়া', 'Due'],
  ['আংশিক পরিশোধিত', 'Partial Paid'],
  ['ভেরিফাইড', 'Verified'],
  ['ক্যাশ অন ডেলিভারি', 'Cash on Delivery'],

  // Delivery Zones
  ['ঢাকার ভেতরে', 'Inside Dhaka'],
  ['সাব-ঢাকা / পার্শ্ববর্তী এলাকা', 'Sub-Dhaka'],
  ['সাব-ঢাকা', 'Sub-Dhaka'],
  ['ঢাকার বাইরে', 'Outside Dhaka'],

  // Print System & Invoices
  ['চালান', 'Invoice'],
  ['কাস্টমার চালান', 'Customer Invoice'],
  ['হাফ চালান', 'Half Invoice'],
  ['থার্মাল রসিদ', 'Thermal Receipt'],
  ['রসিদ', 'Receipt'],
  ['প্যাকিং স্লিপ', 'Packing Slip'],
  ['কুরিয়ার লেবেল', 'Courier Label'],
  ['শিপিং লেবেল', 'Shipping Label'],
  ['প্রিন্ট প্রিভিউ', 'Print Preview'],
  ['প্রিন্ট করুন', 'Print'],
  ['ডাউনলোড PNG', 'Download PNG'],
  ['ছবি ডাউনলোড', 'Download PNG'],
  ['প্রাপক', 'Ship To'],
  ['প্রেরক', 'From'],
  ['পণ্যের বিবরণ', 'Item Description'],
  ['পরিমাণ', 'Qty'],
  ['একক মূল্য', 'Unit Price'],
  ['মোট মূল্য', 'Total'],
  ['সাবটোটাল', 'Subtotal'],
  ['ডেলিভারি চার্জ', 'Delivery Charge'],
  ['ডিসকাউন্ট', 'Discount'],
  ['সর্বমোট', 'Grand Total'],
  ['অগ্রিম জমা', 'Advance Paid'],
  ['কুরিয়ার কালেকশন', 'Courier Collection'],
  ['ধন্যবাদ! আমাদের সাথে কেনাকাটার জন্য।', 'Thank you for shopping with us!'],

  // Common Form Actions & Buttons
  ['সংরক্ষণ করুন', 'Save Changes'],
  ['সেভ করুন', 'Save'],
  ['সেভ সেটিংস', 'Save Settings'],
  ['সংরক্ষিত হয়েছে', 'Saved'],
  ['বাতিল করুন', 'Cancel'],
  ['বন্ধ করুন', 'Close'],
  ['মুছে ফেলুন', 'Delete'],
  ['সম্পাদনা করুন', 'Edit'],
  ['এডিট করুন', 'Edit'],
  ['নতুন যোগ করুন', 'Add New'],
  ['যোগ করুন', 'Add'],
  ['তৈরি করুন', 'Create'],
  ['আপডেট করুন', 'Update'],
  ['কপি করুন', 'Copy'],
  ['কপি হয়েছে', 'Copied'],
  ['ডাউনলোড করুন', 'Download'],
  ['এক্সপোর্ট করুন', 'Export'],
  ['ইমপোর্ট করুন', 'Import'],
  ['রিফ্রেশ করুন', 'Refresh'],
  ['রিলোড করুন', 'Reload'],
  ['হোম পেজ', 'Home Page'],
  ['হোমপেজে ফিরে যান', 'Back to Homepage'],
  ['পেছনে যান', 'Go Back'],
  ['সক্রিয়', 'Active'],
  ['নিষ্ক্রিয়', 'Inactive'],
  ['চালু', 'Enabled'],
  ['বন্ধ', 'Disabled'],
  ['হ্যাঁ', 'Yes'],
  ['না', 'No'],
  ['সব', 'All'],
  ['আজ', 'Today'],
  ['গতকাল', 'Yesterday'],
  ['এই সপ্তাহ', 'This Week'],
  ['এই মাস', 'This Month'],
  ['কাস্টম', 'Custom'],
  ['তারিখ', 'Date'],
  ['সময়', 'Time'],
  ['অবস্থা', 'Status'],
  ['অ্যাকশন', 'Actions'],
  ['বিস্তারিত', 'Details'],
  ['নোট', 'Notes'],
  ['ফোন নম্বর', 'Phone Number'],
  ['মোবাইল নম্বর', 'Mobile Number'],
  ['নাম', 'Name'],
  ['ঠিকানা', 'Address'],
  ['জেলা', 'District'],
  ['উপজেলা / থানা', 'Upazila / Thana'],
  ['ইমেইল', 'Email'],

  // Admin Settings Tabs & Headings
  ['স্টোর প্রোফাইল', 'Store Profile'],
  ['স্টোর ডিজাইন', 'Store Design'],
  ['থিম ও কালার', 'Theme & Colors'],
  ['হিরো স্লাইডার', 'Hero Slider'],
  ['টপ অফার বার', 'Top Offer Bar'],
  ['ট্রাস্ট ব্যাজ', 'Trust Badges'],
  ['থাম্বনেইলের অবস্থান', 'Thumbnail Position'],
  ['নিচে', 'Below Main Image'],
  ['বাম পাশে', 'Left of Main Image'],
  ['হোমপেজ সেকশন', 'Homepage Sections'],
  ['নোটিফিকেশন সেটিংস', 'Notification Settings'],
  ['নিরাপত্তা ও পাসওয়ার্ড', 'Security & Password'],
  ['ব্যাকআপ ও রিস্টোর', 'Backup & Restore'],

  // Order Protection & Sales Pop
  ['নতুন নিয়ম তৈরি করুন', 'Create New Rule'],
  ['নিয়ম সম্পাদনা করুন', 'Edit Rule'],
  ['ব্লকলিস্ট ও ইতিহাস', 'Blocklist & History'],
  ['সুরক্ষা লগ', 'Protection Logs'],
  ['আসল অর্ডার', 'Real Orders'],
  ['সাজানো', 'Custom Entries'],
  ['দুটোই', 'Both'],

  // Admin Settings Sub-Tabs & Controls
  ['হিরো স্লাইড', 'Hero Slides'],
  ['হেডার মেনু ও প্রাধান্য', 'Header Menu & Priority'],
  ['প্রোমো গ্রিড', 'Promo Grid'],
  ['মিড প্রোমো ব্যানার', 'Mid Promo Banner'],
  ['এসইও ও মেটা', 'SEO & Meta'],
  ['পলিসি ও লিগ্যাল পেজ', 'Policies & Legal Pages'],
  ['মিউজ পারমিশন', 'Muse Permissions'],
  ['অ্যালার্ট সেন্টার', 'Alert Center'],
  ['সেভ হচ্ছে...', 'Saving...'],
  ['সেটিংস সফলভাবে আপডেট ও সংরক্ষিত হয়েছে!', 'Settings updated and saved successfully!'],
  ['সকল ইন্টিগ্রেশন এখন এক জায়গায়', 'All Integrations in One Place'],
  ['ইন্টিগ্রেশন ট্যাবে যান', 'Go to Integrations Tab'],

  // Integrations Hub
  ['সংযুক্ত', 'Connected'],
  ['সংযুক্ত আছে', 'Connected'],
  ['সংযুক্ত নয়', 'Not Connected'],
  ['সংযোগ বিচ্ছিন্ন', 'Disconnected'],
  ['আংশিক সেটআপ', 'Partial Setup'],
  ['কানেক্ট', 'Connect'],
  ['সংযোগ করুন', 'Connect'],
  ['বিচ্ছিন্ন করুন', 'Disconnect'],
  ['পরীক্ষা করুন', 'Test Connection'],
  ['সংযোগ পরীক্ষা', 'Test Connection'],
  ['পরীক্ষা হচ্ছে...', 'Testing...'],
  ['Key বদলান', 'Replace Key'],
  ['নিজস্ব ইন্টিগ্রেশন', 'Custom Integration'],
  ['+ নিজস্ব ইন্টিগ্রেশন', '+ Custom Integration'],
  ['নতুন কুরিয়ার', 'New Courier'],
  ['ম্যানুয়াল', 'Manual'],
  ['ইন্টিগ্রেশন খুঁজুন...', 'Search integrations...'],
  ['পেমেন্ট', 'Payments'],
  ['কুরিয়ার', 'Couriers'],
  ['বিজ্ঞাপন', 'Advertising'],
  ['ফাইল ও নিরাপত্তা', 'Files & Security'],
  ['পারমিশন', 'Permissions'],
  ['শুধুমাত্র সুপার অ্যাডমিনের জন্য সংরক্ষিত', 'Reserved for Super Admin only'],

  // Common Payment & MFS Labels
  ['বিকাশ', 'bKash'],
  ['নগদ', 'Nagad'],
  ['রকেট', 'Rocket'],
  ['উপায়', 'Upay'],
  ['নগদ ক্যাশ', 'Cash'],
  ['ব্যাংক ট্রান্সফার', 'Bank Transfer'],
  ['চেক', 'Cheque'],
  ['অগ্রিম পেমেন্ট', 'Advance Payment'],
  ['সম্পূর্ণ অগ্রিম', 'Full Payment'],
  ['ডেলিভারি চার্জ অগ্রিম', 'Delivery Advance'],
  ['ট্রানজেকশন আইডি', 'Transaction ID'],

  // Dealers, Inventory, Products, Orders & Reports
  ['পাইকারি ডিলার', 'Wholesale'],
  ['আমদানিকারক', 'Importer'],
  ['উৎপাদনকারী', 'Manufacturer'],
  ['এক্সক্লুসিভ ডিস্ট্রিবিউটর', 'Exclusive Distributor'],
  ['রিটেইল ডিস্ট্রিবিউটার', 'Retail Distributor'],
  ['কর্পোরেট ডিলার', 'Corporate'],
  ['অন্যান্য', 'Other'],
  ['সাধারণ', 'General'],
  ['ভিআইপি', 'VIP'],
  ['অগ্রাধিকার', 'Priority'],
  ['পাইকারি গ্রুপ', 'Wholesale'],
  ['আর্কাইভ', 'Archived'],
  ['ক্রয়', 'Purchase'],
  ['বিক্রি', 'Sale'],
  ['ফেরত', 'Return'],
  ['পিস', 'pcs'],
  ['বক্স', 'box'],
  ['প্যাক', 'pack'],
  ['সেট', 'set'],
  ['ডজন', 'dozen'],
  ['মোট বিক্রয়', 'Gross Sales'],
  ['নিট বিক্রয়', 'Net Sales'],
  ['মোট লাভ', 'Total Profit'],
  ['মোট খরচ', 'Total Expenses'],
  ['মোট অর্ডার', 'Total Orders'],
  ['নতুন অর্ডার', 'New Orders'],
  ['পণ্য যোগ করুন', 'Add Product'],
  ['ক্যাটাগরি যোগ করুন', 'Add Category'],
  ['নতুন কুপন', 'New Coupon'],
  ['অর্ডার তৈরি করুন', 'Create Order'],
  ['বাল্ক অ্যাকশন', 'Bulk Actions'],
  ['সিএসভি এক্সপোর্ট', 'Export CSV'],
  ['রিপোর্ট এক্সপোর্ট', 'Export Report'],
  ['ফ্রড চেক', 'Fraud Check'],
  ['ফ্রি ডেলিভারি', 'Free Delivery'],
  ['কাস্টমারের নাম', 'Customer Name'],
  ['কাস্টমারের তথ্য', 'Customer Details'],
  ['অর্ডারের তথ্য', 'Order Information'],
  ['পেমেন্ট তথ্য', 'Payment Information'],
  ['ডেলিভারি তথ্য', 'Delivery Information'],
  ['অর্ডারের উৎস', 'Order Source'],
  ['দায়িত্ব গ্রহণ', 'Take Over'],
  ['ক্ষতিগ্রস্ত', 'Damaged'],
  ['তাৎক্ষণিক', 'Instant'],
  ['নির্দিষ্ট পর পর', 'Batch'],
  ['দৈনিক নির্দিষ্ট সময়ে', 'Daily'],
  ['প্রেরক ইমেইল', 'From Email'],
  ['সিস্টেম সতর্কতা', 'System Warnings'],
  ['কখনো নয়', 'Never'],
  ['সফল', 'Delivered'],
  ['ব্যর্থ', 'Failed'],
  ['২য় প্রচেষ্টা', 'Retry'],
  ['চলমান পার্সেল', 'Running Parcels'],
  ['ক্ষতিপূরণ দাবি', 'Claim'],
  ['কুরিয়ার খাতা সংশোধন', 'Undo Entry'],
  ['মালিক', 'Owner'],
  ['প্রশ্নোত্তর', 'Q&A'],
  ['শব্দের মানে', 'Glossary'],
  ['অ্যাডভান্সড ম্যাচিং', 'Advanced Matching'],
  ['এনহ্যান্সড কনভার্সন', 'Enhanced Conversions'],
  ['সারি', 'Rows'],
  ['কলাম', 'Columns'],
  ['ডিফল্ট একক', 'Default Unit'],
  ['কম স্টক সতর্কতা সীমা', 'Low Stock Threshold'],
  ['পণ্য তালিকা', 'Product List'],
  ['ফেক অর্ডার', 'Fake Orders'],
  ['স্প্যাম/বট ট্র্যাফিক', 'Spam / Bot Activity'],
  ['ডেলিভারি রিজেক্ট', 'Multiple COD Return & Refusal'],
  ['ভুয়া পেমেন্ট সাবমিশন', 'Payment Verification Abuse'],
  ['অন্যান্য কারণ', 'Other / Custom Reason'],
  ['আপনার নাম', 'Your Name'],
  ['বিষয়', 'Subject'],
  ['বিষয়', 'Subject'],
  ['আপনার মেসেজ', 'Your Message'],
  ['মেসেজ পাঠান', 'Send Message'],
  ['পিক্সেল', 'Pixel'],
  ['ইভেন্ট', 'Event'],
  ['হোমপেজ', 'Homepage'],
  ['শপ পেজ', 'Shop Page'],
  ['নির্দিষ্ট পণ্য', 'Specific Product'],
  ['বিজ্ঞাপন খরচ', 'Total Ad Spend'],
  ['বুস্ট খরচ হিসাব', 'Campaign Ad Spend Logs'],
];

const BN_TO_EN_MAP = new Map<string, string>();
const EN_TO_BN_MAP = new Map<string, string>();

for (const [bn, en] of UI_PHRASE_PAIRS) {
  if (!BN_TO_EN_MAP.has(bn)) BN_TO_EN_MAP.set(bn, en);
  if (!EN_TO_BN_MAP.has(en)) EN_TO_BN_MAP.set(en, bn);
  if (!EN_TO_BN_MAP.has(en.toLowerCase())) EN_TO_BN_MAP.set(en.toLowerCase(), bn);
}

/**
 * Translates a known static UI phrase to the target language and strips any dual-language formatting.
 */
export function translateStaticUiText(input: string, lang: Language): string {
  if (!input || typeof input !== 'string') return input;

  // First strip any dual label pattern
  const stripped = stripDualLabel(input, lang);
  const trimmed = stripped.trim();
  if (!trimmed) return stripped;

  // Preserve leading/trailing whitespace
  const leadMatch = stripped.match(/^\s*/);
  const trailMatch = stripped.match(/\s*$/);
  const lead = leadMatch ? leadMatch[0] : '';
  const trail = trailMatch ? trailMatch[0] : '';

  if (lang === 'en') {
    const direct = BN_TO_EN_MAP.get(trimmed);
    if (direct) return `${lead}${direct}${trail}`;
    // Check with trailing colon/asterisk
    const punctMatch = trimmed.match(/^(.+?)(\s*[:：*•]+)$/);
    if (punctMatch) {
      const base = punctMatch[1].trim();
      const punct = punctMatch[2];
      const mapped = BN_TO_EN_MAP.get(base);
      if (mapped) return `${lead}${mapped}${punct}${trail}`;
    }
  } else {
    const direct = EN_TO_BN_MAP.get(trimmed) || EN_TO_BN_MAP.get(trimmed.toLowerCase());
    if (direct) return `${lead}${direct}${trail}`;
    const punctMatch = trimmed.match(/^(.+?)(\s*[:：*•]+)$/);
    if (punctMatch) {
      const base = punctMatch[1].trim();
      const punct = punctMatch[2];
      const mapped = EN_TO_BN_MAP.get(base) || EN_TO_BN_MAP.get(base.toLowerCase());
      if (mapped) return `${lead}${mapped}${punct}${trail}`;
    }
  }

  return stripped;
}

/**
 * Returns true if a DOM element contains user-entered data or code that must NEVER be auto-translated.
 */
function isSkippedElement(el: Element | null): boolean {
  if (!el) return true;
  const tag = el.tagName;
  if (
    tag === 'SCRIPT' ||
    tag === 'STYLE' ||
    tag === 'TEXTAREA' ||
    tag === 'INPUT' ||
    tag === 'CODE' ||
    tag === 'PRE' ||
    tag === 'SVG' ||
    tag === 'PATH'
  ) {
    return true;
  }
  if (
    el.closest(
      '[data-no-translate="true"], [data-chat-content="true"], [data-message-text="true"], [data-testid^="chat-conv-row-"], [data-testid="xadik-sync-status-bar"], [contenteditable="true"], .kenax-policy-prose, code, pre'
    )
  ) {
    return true;
  }
  return false;
}

const ORIGINAL_TEXT_PROP = '__kenaxOrigText';
const ORIGINAL_ATTR_PROP = '__kenaxOrigAttrs';

interface AugmentedText extends Text {
  [ORIGINAL_TEXT_PROP]?: string;
}

interface AugmentedElement extends Element {
  [ORIGINAL_ATTR_PROP]?: Record<string, string>;
}

/**
 * Normalizes a DOM subtree so that:
 * 1. Any remaining dual-label text node ("English (বাংলা)" or "বাংলা (English)") is stripped to the active language only.
 * 2. Known static UI labels/attributes in the dictionary switch cleanly between Bangla and English.
 * 3. User-entered data, product titles, customer details, numbers, and Part C brand/technical terms remain untouched.
 */
export function normalizeDomLanguage(root: Node, lang: Language): void {
  if (typeof document === 'undefined' || !root) return;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let current: Node | null = walker.currentNode;

  while (current) {
    if (current.nodeType === Node.TEXT_NODE) {
      const textNode = current as AugmentedText;
      const parent = textNode.parentElement;
      if (parent && !isSkippedElement(parent)) {
        const currentVal = textNode.nodeValue || '';
        // If the component updated the text node independently, refresh stored baseline if it contains dual label or matches dictionary source
        if (
          textNode[ORIGINAL_TEXT_PROP] === undefined ||
          (currentVal !== translateStaticUiText(textNode[ORIGINAL_TEXT_PROP], 'bn') &&
            currentVal !== translateStaticUiText(textNode[ORIGINAL_TEXT_PROP], 'en'))
        ) {
          textNode[ORIGINAL_TEXT_PROP] = currentVal;
        }
        const orig = textNode[ORIGINAL_TEXT_PROP] || currentVal;
        const nextVal = translateStaticUiText(orig, lang);
        if (nextVal !== currentVal) {
          textNode.nodeValue = nextVal;
        }
      }
    } else if (current.nodeType === Node.ELEMENT_NODE) {
      const el = current as AugmentedElement;
      if (!isSkippedElement(el)) {
        for (const attr of ['placeholder', 'title', 'aria-label']) {
          const val = el.getAttribute(attr);
          if (val) {
            if (!el[ORIGINAL_ATTR_PROP]) el[ORIGINAL_ATTR_PROP] = {};
            const storedOrig = el[ORIGINAL_ATTR_PROP][attr];
            if (
              !storedOrig ||
              (val !== translateStaticUiText(storedOrig, 'bn') &&
                val !== translateStaticUiText(storedOrig, 'en'))
            ) {
              el[ORIGINAL_ATTR_PROP][attr] = val;
            }
            const nextAttr = translateStaticUiText(el[ORIGINAL_ATTR_PROP][attr], lang);
            if (nextAttr !== val) {
              el.setAttribute(attr, nextAttr);
            }
          }
        }
      }
    }
    current = walker.nextNode();
  }
}
