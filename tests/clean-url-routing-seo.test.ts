import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCleanAdminPath,
  buildCleanCategoryPath,
  buildCleanProductPath,
  buildSitemapXml,
  findCategoryBySlug,
  findProductBySlugOrId,
  parseStorefrontRoute,
  resolveProductSlug,
  slugifyProductName,
} from '../src/utils/urlRouter.ts';
import { buildAdminUrlWithDestination } from '../src/utils/adminRoutingGuard.ts';
import { buildStorefrontUrl } from '../src/utils/navigationHistory.ts';

function main() {
  // 1. Product slug generation never embeds raw IDs
  const sampleProducts = [
    { id: 'prod-123456789', name: "Men's Cotton Polo Shirt", sku: 'KB-1001', category: 'Men Fashion' },
    { id: '998877665544', name: 'প্রিমিয়াম পাঞ্জাবি', slug: '998877665544', category: 'Panjabi' },
    { id: 'abc-def-123', name: 'Silk Sharee & Dupatta', slug: 'silk-sharee-gold', category: 'Women Fashion' },
  ];
  assert.equal(slugifyProductName("Men's Cotton Polo Shirt"), 'mens-cotton-polo-shirt');
  assert.equal(resolveProductSlug(sampleProducts[0]), 'mens-cotton-polo-shirt');
  assert.equal(buildCleanProductPath(sampleProducts[0]), '/product/mens-cotton-polo-shirt');
  assert.ok(!buildCleanProductPath(sampleProducts[0]).includes('prod-123456789'), 'No raw ID in product URL');
  assert.ok(!buildCleanProductPath(sampleProducts[1]).includes('998877665544'), 'Raw ID explicit slug must be ignored in favor of name');
  assert.equal(resolveProductSlug(sampleProducts[2]), 'silk-sharee-gold');
  assert.equal(findProductBySlugOrId('mens-cotton-polo-shirt', sampleProducts)?.id, 'prod-123456789');
  assert.equal(findProductBySlugOrId('prod-123456789', sampleProducts)?.id, 'prod-123456789');
  console.log('✓ 1. Product slug generation is ID-free and resolves both clean slugs and legacy IDs');

  // 2. Category slugs & path builders
  const cats = [{ name: 'Men Fashion' }, { name: 'Electronics & Gadgets' }];
  assert.equal(buildCleanCategoryPath('Men Fashion'), '/category/men-fashion');
  assert.equal(buildCleanCategoryPath('Electronics & Gadgets'), '/category/electronics-and-gadgets');
  assert.equal(findCategoryBySlug('electronics-and-gadgets', cats)?.name, 'Electronics & Gadgets');
  console.log('✓ 2. Category clean paths & lookup verified');

  // 3. Admin clean paths via both urlRouter and adminRoutingGuard
  assert.equal(buildCleanAdminPath('overview'), '/admin');
  assert.equal(buildCleanAdminPath('orders'), '/admin/orders');
  assert.equal(buildCleanAdminPath('facebook-ads'), '/admin/facebook-ads');
  assert.equal(buildAdminUrlWithDestination('https://example.com/?view=admin&tab=orders', { tab: 'orders' }), '/admin/orders');
  assert.equal(buildAdminUrlWithDestination('https://example.com/?view=admin&tab=products', { tab: 'products' }), '/admin/products');
  assert.equal(buildAdminUrlWithDestination('https://example.com/?view=admin&tab=facebook-ads', { tab: 'facebook-ads' }), '/admin/facebook-ads');
  assert.equal(buildAdminUrlWithDestination('https://example.com/admin/orders', { tab: 'overview' }), '/admin');
  assert.equal(buildAdminUrlWithDestination('https://example.com/?view=admin&tab=orders&orderId=ORD-1', { tab: 'orders', extraParams: { orderId: 'ORD-1' } }), '/admin/orders?orderId=ORD-1');
  console.log('✓ 3. Admin clean paths (/admin, /admin/orders, /admin/products, /admin/facebook-ads) verified');

  // 4. Legacy query redirects parsed accurately
  const rAdmin = parseStorefrontRoute('/', '?view=admin&tab=facebook-ads');
  assert.equal(rAdmin.kind, 'admin');
  assert.equal(rAdmin.canonicalRedirectPath, '/admin/facebook-ads');

  const rLogin = parseStorefrontRoute('/', '?view=login');
  assert.equal(rLogin.kind, 'login');
  assert.equal(rLogin.canonicalRedirectPath, '/login');

  const rReg = parseStorefrontRoute('/', '?view=register');
  assert.equal(rReg.kind, 'register');
  assert.equal(rReg.canonicalRedirectPath, '/register');

  const rCart = parseStorefrontRoute('/', '?view=cart');
  assert.equal(rCart.kind, 'cart');
  assert.equal(rCart.canonicalRedirectPath, '/cart');

  const rCheckout = parseStorefrontRoute('/', '?view=checkout');
  assert.equal(rCheckout.kind, 'checkout');
  assert.equal(rCheckout.canonicalRedirectPath, '/checkout');

  const rCat = parseStorefrontRoute('/', '?view=shop&cat=Men+Fashion');
  assert.equal(rCat.kind, 'category');
  assert.equal(rCat.canonicalRedirectPath, '/category/men-fashion');

  const rProd = parseStorefrontRoute('/product/mens-cotton-polo-shirt', '');
  assert.equal(rProd.kind, 'product');
  assert.equal(rProd.productSlug, 'mens-cotton-polo-shirt');
  console.log('✓ 4. Legacy query redirects & direct clean path parsing verified');

  // 5. buildStorefrontUrl emits clean paths everywhere
  assert.equal(buildStorefrontUrl('https://example.com/', 'login'), '/login');
  assert.equal(buildStorefrontUrl('https://example.com/', 'register'), '/register');
  assert.equal(buildStorefrontUrl('https://example.com/', 'cart'), '/cart');
  assert.equal(buildStorefrontUrl('https://example.com/', 'checkout'), '/checkout');
  assert.equal(buildStorefrontUrl('https://example.com/', 'product', { productId: 'prod-123', productSlug: 'mens-cotton-polo-shirt' }), '/product/mens-cotton-polo-shirt');
  assert.equal(buildStorefrontUrl('https://example.com/', 'shop', { category: 'Men Fashion' }), '/category/men-fashion');
  assert.equal(buildStorefrontUrl('https://example.com/', 'policy', { policySlug: 'return' }), '/policy/return');
  console.log('✓ 5. buildStorefrontUrl emits clean paths with zero ?view= queries');

  // 6. Sitemap XML emits clean URLs with zero ?view= or raw IDs
  const xml = buildSitemapXml({
    baseUrl: 'https://gen-lang-client-0077501500.web.app',
    products: sampleProducts,
    categories: cats,
    lastmod: '2026-12-26',
  });
  assert.ok(xml.includes('<loc>https://gen-lang-client-0077501500.web.app/</loc>'));
  assert.ok(xml.includes('<loc>https://gen-lang-client-0077501500.web.app/product/mens-cotton-polo-shirt</loc>'));
  assert.ok(xml.includes('<loc>https://gen-lang-client-0077501500.web.app/category/men-fashion</loc>'));
  assert.ok(xml.includes('<loc>https://gen-lang-client-0077501500.web.app/login</loc>'));
  assert.ok(xml.includes('<loc>https://gen-lang-client-0077501500.web.app/register</loc>'));
  assert.equal(xml.includes('?view='), false, 'Sitemap must never contain ?view=');
  assert.equal(xml.includes('prod-123456789'), false, 'Sitemap must never contain raw product IDs');

  // Check static sitemap.xml & robots.txt & server.ts route
  const staticSitemap = fs.readFileSync(path.resolve('public/sitemap.xml'), 'utf8');
  assert.equal(staticSitemap.includes('?view='), false);
  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.ok(serverSrc.includes('app.get("/sitemap.xml"'));
  assert.ok(serverSrc.includes('app.get("/robots.txt"'));
  console.log('✓ 6. Sitemap XML & robots.txt verified clean');

  console.log('\nALL 6 CLEAN URL ROUTING & SEO CHECKS PASSED!');
}

main();
