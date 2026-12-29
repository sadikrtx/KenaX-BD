// Grounded store answers computed from live catalog/settings only.
// Never invents: returns null when data is missing so caller falls through.
import type { Product, SiteSettings } from '../types';

export interface GroundedStoreAnswer {
  reply: string;
  product?: Product;
}

const isTestProduct = (p: Product) =>
  /test/i.test(String(p.name || '')) || /test/i.test(String(p.sku || ''));

function sellableCatalog(products: Product[] = []): Product[] {
  return (products || []).filter(
    (p) =>
      p &&
      p.status !== 'archived' &&
      p.status !== 'hidden' &&
      Number(p.price || 0) > 0 &&
      !isTestProduct(p)
  );
}

export function resolveGroundedStoreAnswer(
  userInput: string,
  products: Product[] = [],
  settings?: Partial<SiteSettings> | null
): GroundedStoreAnswer | null {
  const input = String(userInput || '').trim();
  if (!input) return null;
  const lower = input.toLowerCase();

  const wantsCheapest =
    /(সবচেয়ে কম|সবচেয়ে কম|কম দাম|সস্তা|cheapest|lowest price|minimum price)/i.test(input);
  const wantsExpensive =
    /(সবচেয়ে বেশি দাম|সবচেয়ে বেশি দাম|দামি পণ্য|expensive|highest price|maximum price)/i.test(input);

  if (wantsCheapest || wantsExpensive) {
    const catalog = sellableCatalog(products);
    if (catalog.length === 0) return null;
    const sorted = [...catalog].sort((a, b) =>
      wantsCheapest
        ? Number(a.price || 0) - Number(b.price || 0)
        : Number(b.price || 0) - Number(a.price || 0)
    );
    const top = sorted[0];
    const price = Number(top.price || 0).toLocaleString('en-US');
    const name = top.banglaName || top.name;
    return {
      product: top,
      reply: wantsCheapest
        ? `আমাদের সবচেয়ে কম দামের পণ্য হলো **${name}** — দাম ৳${price}। আপনি চাইলে এখনই অর্ডার করতে পারেন।`
        : `আমাদের সবচেয়ে দামি পণ্য হলো **${name}** — দাম ৳${price}।`,
    };
  }

  const wantsAddress =
    /(দোকান কোথায়|দোকান কোথায়|ঠিকানা|address|location|কোথায় আপনাদের|কোথায় আপনাদের|shop kothay|dokhan kothay)/i.test(
      input
    ) && !/(ডেলিভারি|delivery|আমার ঠিকানা|my address)/i.test(lower);
  if (wantsAddress) {
    const s: any = settings || {};
    const address = String(s.address || s.storeAddress || s.shopAddress || '').trim();
    const phone = String(s.phone || s.whatsappNumber || '').trim();
    if (!address) return null;
    return {
      reply: `আমাদের দোকানের ঠিকানা: ${address}${phone ? `। যোগাযোগ: ${phone}` : ''}। সারা দেশে ক্যাশ অন ডেলিভারিতে পণ্য পাঠানো হয়।`,
    };
  }

  return null;
}
