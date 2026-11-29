import type { FAQItem, FlashSaleBannerSettings, SiteSettings, StorePolicy } from '../types/index.ts';
import { getUnifiedDeliverySettings } from '../utils/deliveryZoneHelper.ts';
import { getStoreContactInfo } from '../utils/storefrontHelpers.ts';

export const DEFAULT_FLASH_SALE_BANNER: FlashSaleBannerSettings = {
  badge: 'CURATED COLLECTION',
  discount: 'SPECIAL DEALS',
  title: 'Curated Fashion & Home Essentials Delivered Nationwide',
  subtitle: 'Shop handpicked clothing, accessories, and everyday home essentials with verified Cash on Delivery across all 64 districts.',
  buttonText: 'Shop Collection',
  image: 'https://images.unsplash.com/photo-1441984904996-e0b6ba687e04?w=1400&auto=format&fit=crop&q=85',
  enabled: true,
};

export const DEFAULT_RETURN_POLICY = `## 1. 7-Day Return & Replacement Guarantee
At KenaX BD, customer satisfaction is our core commitment. Every product purchased from KenaX BD includes a 7-day hassle-free return and replacement guarantee.

## 2. Eligible Return Conditions
- **Damaged or Torn Item**: If the parcel or garment arrives physically damaged, stained, or torn upon delivery.
- **Wrong Product Delivered**: If the delivered item, color, size, or design does not match your order.
- **Stitching or Fabric Defect**: If there is a manufacturing, stitching, or fabric defect noticed within 7 days of delivery.
- **Missing Item**: If any item from your confirmed order is missing from the parcel.

## 3. Return Guidelines & Requirements
- Products must be returned unused, unwashed, and in their original condition with all original tags and packaging intact.
- Items showing signs of wear, washing, alteration, perfume, or customer-inflicted damage will not be eligible for return.
- **Unboxing Video Recommendation**: We strongly recommend recording a clear unboxing video when opening your parcel to ensure fast claim processing.

## 4. How to Request a Return
1. Contact our customer helpline at **+880 1887-713212** or email **kenaxbd@gmail.com** within 7 days of delivery.
2. Provide your **Order ID (#KB-XXXXXX)** along with clear photos or a brief video showing the issue.
3. Our customer support team will verify your claim and arrange a doorstep courier pickup or guide you on sending the parcel back.

## 5. Return Courier Charges
- If the return is due to our error or a defective item, KenaX BD covers 100% of the return courier shipping fees.`;

export const DEFAULT_EXCHANGE_POLICY = `## 1. 7-Day Easy Size & Product Exchange
You can easily exchange any eligible apparel or lifestyle product purchased from KenaX BD within 7 days for a different size, color, or preferred item.

## 2. Exchange Terms & Conditions
- The item must be completely unused, unwashed, and have all original tags and packaging intact.
- For hygiene and safety reasons, undergarments, innerwear, and opened personal care items cannot be exchanged (unless received damaged or incorrect).
- Products can be exchanged for items of equal or higher value (paying any price difference upon delivery).

## 3. How to Request an Exchange
1. Message our WhatsApp support at **+880 1887-713212** with your **Order ID (#KB-XXXXXX)** and the size or item you would like instead.
2. Our customer support team will check stock availability and confirm your exchange request.
3. **Doorstep Parcel Swap**: Our courier rider will deliver your exchange item to your doorstep and collect the previous parcel at the same time.

## 4. Exchange Courier Fees
- For personal preference or size-change exchanges, the round-trip courier fee is borne by the customer.
- For defective or wrong items sent by KenaX BD, all courier charges are covered by KenaX BD.`;

export const DEFAULT_PRIVACY_POLICY = `## 1. Information We Collect
At KenaX BD, we value your trust and privacy. When you visit our website, place an order, or create an account, we collect only the necessary personal information to process and fulfill your orders smoothly:
- **Contact & Identification Data**: Your full name, delivery address, mobile number, and email address (optional).
- **Order & Transaction Data**: Purchased items, delivery address details, order total, payment method (Cash on Delivery, bKash, Nagad, Rocket), and transaction reference numbers.
- **Technical & Device Information**: Browser storage used strictly to keep your shopping cart, language preference, and wishlist working smoothly.

## 2. How We Use Your Information
We use your information solely for legitimate store operations:
- To verify, pack, and deliver your orders accurately to your doorstep.
- To send order confirmations, dispatch notices, courier tracking details, and delivery updates.
- To prevent duplicate or fraudulent orders and ensure reliable Cash on Delivery service.
- To provide prompt customer support and process approved exchanges, returns, or refunds.

## 3. Data Protection & Sharing
- We **NEVER** sell, rent, or trade your personal information to any third-party marketing companies.
- Your delivery details (name, address, phone number) are shared strictly with our authorized courier partners (such as Steadfast Courier, Pathao, and RedX) solely to deliver your parcel.
- Mobile financial transactions (bKash, Nagad, Rocket) are verified by transaction ID only; we never ask for or store your private PINs or OTPs.

## 4. Security & Storage
We use industry-standard SSL/TLS encryption, hashed passwords, and role-based access control to keep your personal details safe.

## 5. Contact Us Regarding Your Privacy
If you have any questions or wish to request data updates or deletion, contact our team at:
- **Email**: kenaxbd@gmail.com
- **Phone / WhatsApp**: +880 1887-713212
- **Address**: Tangail, Bangladesh.`;

export const DEFAULT_TERMS_OF_SERVICE = `## 1. Agreement to Terms
By browsing, accessing, or placing an order on KenaX BD, you agree to be bound by these Terms of Service. If you do not agree with any part of these terms, please refrain from using our website.

## 2. Product Quality & Pricing
- All clothing, fashion, and home essentials listed on KenaX BD are carefully inspected for fabric quality, sizing accuracy, and finishing before dispatch.
- All prices are listed in Bangladeshi Taka (৳ BDT).
- We strive for complete accuracy in product descriptions, images, and prices. In the rare event of a pricing or typographical error, KenaX BD reserves the right to contact you before dispatch to confirm or adjust the order.

## 3. Ordering & Verification
- When you place an order, you receive an instant Order ID (#KB-XXXXXX) so you can track your parcel anytime.
- For first-time or high-value Cash on Delivery orders, our support team may place a brief confirmation call before dispatch.
- Providing false contact details, unreachable phone numbers, or repeated refused deliveries without valid cause may lead to order restrictions.

## 4. Shipping & Delivery
- {{DELIVERY_CHARGES_SUMMARY}}
- Delivery timelines may be slightly extended during Eid, national holidays, or adverse weather conditions.

## 5. Cash on Delivery (COD) Policy
- We offer Cash on Delivery across all 64 districts in Bangladesh.
- Customers have the right to check the outer parcel and verify their item in front of the delivery rider before completing payment.
- If a parcel appears opened, damaged, or tampered with prior to delivery, please contact KenaX BD support immediately.

## 6. Intellectual Property
All logos, brand assets, website design, and original product photography on KenaX BD belong to KenaX BD.`;

export const DEFAULT_REFUND_POLICY = `## 1. 7-Day Return & Refund Guarantee
At KenaX BD, customer satisfaction is our top priority. We offer a hassle-free **7-Day Return and Refund Policy** for all eligible products.

## 2. Conditions for Refunds
You are eligible for a replacement or full refund if:
- You received a physically damaged, torn, stained, or defective item upon delivery.
- The delivered item does not match the product, color, or size you ordered.
- The parcel is missing an item from your confirmed order.

## 3. Non-Returnable Items
For hygiene and safety reasons, the following items cannot be returned once opened or used (unless received damaged or incorrect):
- Undergarments, innerwear, and intimate apparel.
- Personal care, beauty, and skincare items once opened or unsealed.
- Items that have been worn, washed, altered, or have missing tags.

## 4. Return & Refund Process
1. Contact KenaX BD Customer Support via WhatsApp or phone at **+880 1887-713212** or email **kenaxbd@gmail.com** within 7 days of parcel delivery.
2. Provide your **Order Number (#KB-XXXXXX)** along with clear photos or a short unboxing video showing the issue.
3. Once verified by our support team, our courier partner will pick up the parcel from your address, or you may send it back via your nearest courier hub.
4. Keep the item unused with its original tags and packaging intact.

## 5. Refund Method & Timelines
- Once the returned parcel arrives at our Tangail fulfillment hub and passes inspection, your refund will be initiated within **24 to 48 hours**.
- **bKash / Nagad / Rocket Refunds**: Sent directly to your mobile financial account within 24–48 hours of approval.
- In case of defective or wrongly sent items, KenaX BD bears 100% of the return courier delivery charges.`;

export function buildDynamicDeliveryLines(siteSettings?: Partial<SiteSettings> | null): {
  markdownList: string;
  plainSentence: string;
} {
  const delivery = getUnifiedDeliverySettings(siteSettings);
  const lines: string[] = [];
  const plainParts: string[] = [];

  lines.push(
    `- **Inside Dhaka City**: Delivery within ${delivery.deliveryTimeInside} (Delivery Charge: ৳${delivery.insideDhakaFee}).`
  );
  plainParts.push(
    `Inside Dhaka City is ৳${delivery.insideDhakaFee} (${delivery.deliveryTimeInside})`
  );

  if (
    delivery.subDhakaFee > 0 &&
    delivery.subDhakaFee !== delivery.insideDhakaFee &&
    delivery.subDhakaFee !== delivery.outsideDhakaFee
  ) {
    lines.push(
      `- **Dhaka Sub-Areas (Savar, Gazipur, Keraniganj, Narayanganj)**: Delivery within 2 to 3 business days (Delivery Charge: ৳${delivery.subDhakaFee}).`
    );
    plainParts.push(`Dhaka Sub-Areas is ৳${delivery.subDhakaFee} (2–3 days)`);
  }

  lines.push(
    `- **Outside Dhaka / All 64 Districts**: Delivery within ${delivery.deliveryTimeOutside} (Delivery Charge: ৳${delivery.outsideDhakaFee}).`
  );
  plainParts.push(
    `Outside Dhaka / nationwide is ৳${delivery.outsideDhakaFee} (${delivery.deliveryTimeOutside})`
  );

  if (delivery.freeDeliveryThreshold > 0) {
    lines.push(
      `- **Free Delivery**: Orders of ৳${delivery.freeDeliveryThreshold.toLocaleString('en-BD')} or more qualify for Free Delivery nationwide.`
    );
    plainParts.push(
      `Orders of ৳${delivery.freeDeliveryThreshold.toLocaleString('en-BD')} or more qualify for Free Delivery`
    );
  }

  return {
    markdownList: lines.join('\n'),
    plainSentence: `${plainParts.join('. ')}.`,
  };
}

/**
 * Runtime policy & FAQ sanitizer so both default policies AND legacy Firestore-stored
 * template policies reflect live KenaX BD settings (delivery charges, Tangail address,
 * real phone/email) and never leak gadget-store copy or kenaxbd.com.
 */
export function sanitizeStorefrontPolicyText(
  rawText: string,
  siteSettings?: Partial<SiteSettings> | null
): string {
  if (!rawText) return '';
  const delivery = getUnifiedDeliverySettings(siteSettings);
  const contact = getStoreContactInfo(siteSettings);
  const dynamicDelivery = buildDynamicDeliveryLines(siteSettings);

  let text = rawText;

  // 1. Replace dynamic delivery placeholder if present
  if (text.includes('{{DELIVERY_CHARGES_SUMMARY}}')) {
    text = text.replace(/-\s*\{\{DELIVERY_CHARGES_SUMMARY\}\}/g, dynamicDelivery.markdownList);
    text = text.replace(/\{\{DELIVERY_CHARGES_SUMMARY\}\}/g, dynamicDelivery.plainSentence);
  }

  // 2. Replace legacy hardcoded delivery fee strings with live siteSettings delivery fees
  text = text.replace(
    /Inside Dhaka(?:\s+City|\s+Metro)?\s*[:\s]*[^\n.]*?(?:৳\s*60|60\s*BDT|60\s*টাকা)[^\n.]*\.?/gi,
    `Inside Dhaka City: Delivery within ${delivery.deliveryTimeInside} (Delivery Charge: ৳${delivery.insideDhakaFee}).`
  );
  text = text.replace(
    /Outside Dhaka(?:\s*\/\s*(?:All 64 Districts|nationwide))?\s*[:\s]*[^\n.]*?(?:৳\s*120|120\s*BDT|120\s*টাকা)[^\n.]*\.?/gi,
    `Outside Dhaka / All 64 Districts: Delivery within ${delivery.deliveryTimeOutside} (Delivery Charge: ৳${delivery.outsideDhakaFee}).`
  );
  text = text.replace(
    /Orders above ৳5,000 qualify for Free Delivery!?/gi,
    delivery.freeDeliveryThreshold > 0
      ? `Orders of ৳${delivery.freeDeliveryThreshold.toLocaleString('en-BD')} or more qualify for Free Delivery!`
      : ''
  );

  // 3. Replace legacy domain, old phone, and Dhanmondi references
  text = text.replace(/\s*\(kenaxbd\.com\)/gi, '');
  text = text.replace(/https?:\/\/(?:www\.)?kenaxbd\.com/gi, 'KenaX BD');
  text = text.replace(/\bkenaxbd\.com\b/gi, 'KenaX BD');
  text = text.replace(/\+?880\s*1719[- ]?143897/gi, contact.phone);
  text = text.replace(/\b01719[- ]?143897\b/gi, contact.phone);
  text = text.replace(/Dhanmondi,\s*Dhaka(?:\s*-?\s*1209)?(?:,\s*Bangladesh)?/gi, contact.address);
  text = text.replace(/ধানমন্ডি,\s*ঢাকা(?:\s*-?\s*১২০৯)?(?:,\s*বাংলাদেশ)?/gi, contact.address);

  // 4. Clean legacy electronics/gadget/bank-card template wording if present in saved Firestore docs
  text = text.replace(/In-ear earbuds,\s*personal grooming,\s*or hygiene items/gi, 'Undergarments, innerwear, or opened personal care items');
  text = text.replace(/internal hardware or technical manufacturing defect/gi, 'fabric, stitching, or manufacturing defect');
  text = text.replace(/complete with original box,\s*warranty cards,\s*user manuals,\s*gifts,\s*and accessories/gi, 'unused and unwashed, complete with all original tags and packaging');
  text = text.replace(/original product packaging,\s*manuals,\s*warranty card,\s*and all accessories intact/gi, 'original tags and packaging intact');
  text = text.replace(/user-inflicted scratches,\s*physical abuse,\s*or liquid damage/gi, 'wear, washing, alteration, or customer-inflicted damage');
  text = text.replace(/handle warranty claims,\s*and process/gi, 'and process');
  text = text.replace(/Consumables and digital download codes\./gi, 'Items that have been worn, washed, altered, or have missing tags.');
  text = text.replace(/-?\s*\*?\*?Bank\s*\/\s*Card Refunds\*?\*?:[^\n]*\n?/gi, '');
  text = text.replace(/gadgets and products/gi, 'clothing and lifestyle products');
  text = text.replace(/official brand importers and authorized distributors\.\s*Products come with official warranty where applicable\./gi, 'verified manufacturers and trusted suppliers, and every item is quality-checked before dispatch.');
  text = text.replace(/return and warranty replacement policy/gi, 'return and exchange policy');
  text = text.replace(/#KB-XXXXX\b/g, '#KB-XXXXXX');

  return text.trim();
}

export function getDynamicDefaultFaqs(siteSettings?: Partial<SiteSettings> | null): FAQItem[] {
  const contact = getStoreContactInfo(siteSettings);
  const delivery = buildDynamicDeliveryLines(siteSettings);

  return [
    {
      id: 'faq-1',
      category: 'Ordering',
      question: 'How do I place an order on KenaX BD?',
      answer:
        'Browse our catalog, choose your preferred size or color, and click "Add to Cart" or "Buy Now". At checkout, enter your delivery address, select your payment method (Cash on Delivery, bKash, Nagad, or Rocket), and confirm your order. You will immediately receive your Order ID (#KB-XXXXXX).',
    },
    {
      id: 'faq-2',
      category: 'Delivery',
      question: 'What are your delivery charges and delivery times across Bangladesh?',
      answer: `We deliver to all 64 districts in Bangladesh. ${delivery.plainSentence}`,
    },
    {
      id: 'faq-3',
      category: 'Payment',
      question: 'How does Cash on Delivery (COD) work?',
      answer:
        'With Cash on Delivery, you pay in cash at your doorstep when the delivery rider hands over your parcel. You can check the parcel condition in front of the rider before completing payment.',
    },
    {
      id: 'faq-4',
      category: 'Inspection',
      question: 'Can I check and inspect my parcel before paying the courier rider?',
      answer:
        'Yes! We encourage checking your parcel in front of the delivery rider to verify that you received the right item, color, and size before paying.',
    },
    {
      id: 'faq-5',
      category: 'Returns & Exchanges',
      question: 'What is your return and size exchange policy?',
      answer: `We offer a 7-Day Return & Easy Exchange Guarantee. If you receive a damaged, defective, or wrong item—or need a different size—contact our WhatsApp support (${contact.phone}) within 7 days with your Order ID and photos, and we will arrange an exchange or refund.`,
    },
    {
      id: 'faq-6',
      category: 'Quality',
      question: 'Are your clothing and lifestyle products quality-checked?',
      answer:
        'Yes, absolutely. Every garment and lifestyle item listed on KenaX BD is carefully inspected for fabric quality, stitching, and accurate sizing at our Tangail fulfillment hub before dispatch.',
    },
    {
      id: 'faq-7',
      category: 'Tracking',
      question: 'How can I track my order in real-time?',
      answer:
        'Click "Track Order" in the navigation bar or footer, enter your Order ID (e.g. KB-404409) and your mobile number, and you will see live status updates from confirmation through courier dispatch and delivery.',
    },
  ];
}

export const DEFAULT_FAQS: FAQItem[] = getDynamicDefaultFaqs();

export const DEFAULT_STORE_POLICIES: StorePolicy[] = [
  {
    id: 'pol-return',
    slug: 'return',
    title: 'Return Policy',
    titleBn: 'রিটার্ন নীতিমালা',
    content: DEFAULT_RETURN_POLICY,
    active: true,
    status: 'published',
    showInFooter: true,
    internalNote: '',
    badgeText: '7-Day Return Guarantee',
    iconName: 'RotateCcw',
    order: 1,
    updatedAt: '2026-11-28T00:00:00.000Z',
  },
  {
    id: 'pol-exchange',
    slug: 'exchange',
    title: 'Exchange Policy',
    titleBn: 'এক্সচেঞ্জ নীতিমালা',
    content: DEFAULT_EXCHANGE_POLICY,
    active: true,
    status: 'published',
    showInFooter: true,
    internalNote: '',
    badgeText: '7-Day Easy Exchange',
    iconName: 'RefreshCw',
    order: 2,
    updatedAt: '2026-11-28T00:00:00.000Z',
  },
  {
    id: 'pol-privacy',
    slug: 'privacy',
    title: 'Privacy Policy',
    titleBn: 'গোপনীয়তা নীতিমালা',
    content: DEFAULT_PRIVACY_POLICY,
    active: true,
    status: 'published',
    showInFooter: true,
    internalNote: '',
    badgeText: '100% Data Confidentiality',
    iconName: 'ShieldCheck',
    order: 3,
    updatedAt: '2026-11-28T00:00:00.000Z',
  },
  {
    id: 'pol-terms',
    slug: 'terms',
    title: 'Terms of Service',
    titleBn: 'সেবার শর্তাবলী',
    content: DEFAULT_TERMS_OF_SERVICE,
    active: true,
    status: 'published',
    showInFooter: true,
    internalNote: '',
    badgeText: 'Transparent E-Commerce',
    iconName: 'FileText',
    order: 4,
    updatedAt: '2026-11-28T00:00:00.000Z',
  },
  {
    id: 'pol-refund',
    slug: 'refund',
    title: 'Refund Policy',
    titleBn: 'রিফান্ড নীতিমালা',
    content: DEFAULT_REFUND_POLICY,
    active: true,
    status: 'published',
    showInFooter: true,
    internalNote: '',
    badgeText: 'Fast Verified Refunds',
    iconName: 'CreditCard',
    order: 5,
    updatedAt: '2026-11-28T00:00:00.000Z',
  },
];
