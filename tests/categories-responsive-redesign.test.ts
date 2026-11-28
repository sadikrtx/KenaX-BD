import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Category, Product } from '../src/types';
import {
  buildCategoryTaxonomy,
  duplicateNodeSubtreeInCategories,
  filterCategoryTree,
  hasDuplicateSlugInTree,
  moveNodeInCategories,
  setBulkNodesVisibility,
  toggleNodeFeaturedInCategory,
} from '../src/utils/categoryTaxonomy';
import {
  computeReorderTargetIndex,
  resolveDropSiblingWithPosition,
} from '../src/components/admin/categories/useTouchSiblingDrag';
import {
  CATEGORY_TINT_PALETTE,
  getCategoryTint,
} from '../src/components/admin/categories/CategoryIconBadge';

const sampleCategories: Category[] = [
  {
    id: 'cat-electronics',
    name: 'Electronics',
    banglaName: 'ইলেকট্রনিক্স',
    slug: 'electronics',
    icon: 'Smartphone',
    itemCount: 0,
    priority: 0,
    subcategories: [
      {
        id: 'sub-watches',
        name: 'Watches',
        banglaName: 'ঘড়ি',
        slug: 'watches',
        icon: 'Watch',
        children: [
          {
            id: 'child-smart',
            name: 'Smart Watches',
            slug: 'smart-watches',
            icon: 'Tag',
            children: [
              {
                id: 'lvl4-amoled',
                name: 'AMOLED Edition',
                slug: 'amoled-edition',
                icon: 'Sparkles',
                children: [],
              },
            ],
          },
        ],
      },
      {
        id: 'sub-audio',
        name: 'Audio',
        slug: 'audio',
        icon: 'Headphones',
        children: [],
      },
    ],
  },
  {
    id: 'cat-fashion',
    name: 'Fashion',
    banglaName: 'ফ্যাশন',
    slug: 'fashion',
    icon: 'Shirt',
    itemCount: 0,
    priority: 1,
    subcategories: [
      {
        id: 'sub-bags',
        name: 'Bags',
        slug: 'bags',
        icon: 'ShoppingBag',
        children: [],
      },
    ],
  },
  {
    id: 'cat-empty',
    name: 'Seasonal',
    slug: 'seasonal',
    icon: 'Sun',
    itemCount: 0,
    priority: 2,
    subcategories: [],
  },
];

const sampleProducts: Product[] = [
  {
    id: 'p1',
    name: 'Direct Electronics Item',
    category: 'Electronics',
    price: 500,
    image: '',
  } as Product,
  {
    id: 'p2',
    name: 'Watch Direct',
    category: 'Electronics',
    subcategory: 'Watches',
    price: 1200,
    image: '',
  } as Product,
  {
    id: 'p3',
    name: 'AMOLED Ultra Watch',
    category: 'Electronics',
    subcategory: 'Watches',
    subSubcategory: 'Smart Watches > AMOLED Edition',
    price: 3500,
    image: '',
  } as Product,
  {
    id: 'p4',
    name: 'Leather Tote',
    category: 'Fashion',
    subcategory: 'Bags',
    price: 900,
    image: '',
  } as Product,
  {
    id: 'p5',
    name: 'Orphan Gadget',
    category: 'NonExistentCat',
    price: 300,
    image: '',
  } as Product,
];

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

test('1. Taxonomy counts & 4-level deep tree parity (own + total + empty + orphans)', () => {
  const { tree, summary } = buildCategoryTaxonomy(sampleCategories, sampleProducts);
  assert.equal(summary.mainCount, 3);
  assert.equal(summary.subcategoryCount, 3);
  assert.equal(summary.deeperTagCount, 2); // Smart Watches (lvl3) + AMOLED Edition (lvl4)
  assert.equal(summary.totalProductCount, 5);
  assert.equal(summary.emptyMainCount, 1);
  assert.equal(summary.unusedSubcategoryCount, 1); // Audio
  assert.equal(summary.orphans.length, 1);

  const elec = tree[0];
  assert.equal(elec.directProductCount, 1);
  assert.equal(elec.totalProductCount, 3);
  const watches = elec.children[0];
  assert.equal(watches.directProductCount, 1);
  assert.equal(watches.totalProductCount, 2);
  const smart = watches.children[0];
  assert.equal(smart.level, 3);
  assert.equal(smart.totalProductCount, 1);
  const amoled = smart.children[0];
  assert.equal(amoled.level, 4);
  assert.equal(amoled.directProductCount, 1);
  assert.equal(amoled.totalProductCount, 1);
});

test('2. Deep search auto-expands full ancestor chain down to 4th level', () => {
  const { tree } = buildCategoryTaxonomy(sampleCategories, sampleProducts);
  const { filtered, autoExpandIds } = filterCategoryTree(tree, 'AMOLED');
  assert.equal(filtered.length, 1);
  assert.equal(autoExpandIds.has('cat-electronics'), true);
  assert.equal(autoExpandIds.has('sub-watches'), true);
  assert.equal(autoExpandIds.has('child-smart'), true);
});

test('3. Tree-wide slug uniqueness check catches duplicates across any level', () => {
  const { tree } = buildCategoryTaxonomy(sampleCategories, sampleProducts);
  assert.equal(hasDuplicateSlugInTree(tree, 'amoled-edition'), true);
  assert.equal(hasDuplicateSlugInTree(tree, 'amoled-edition', 'lvl4-amoled'), false);
  assert.equal(hasDuplicateSlugInTree(tree, 'brand-new-slug'), false);
});

test('4. Move node supports cross-parent move, root promotion, and blocks invalid cycles', () => {
  // Move Audio under Fashion
  const movedCross = moveNodeInCategories(sampleCategories, 'sub-audio', 'cat-fashion');
  const t1 = buildCategoryTaxonomy(movedCross, sampleProducts).tree;
  const fashionSubs = t1.find((n) => n.id === 'cat-fashion')!.children.map((c) => c.id);
  assert.equal(fashionSubs.includes('sub-audio'), true);

  // Promote sub-bags to Level 1 main category
  const promoted = moveNodeInCategories(sampleCategories, 'sub-bags', null);
  assert.equal(promoted.some((c) => c.id === 'sub-bags'), true);

  // Cycle protection: moving Electronics under its own descendant AMOLED must be a no-op
  const blocked = moveNodeInCategories(sampleCategories, 'cat-electronics', 'lvl4-amoled');
  assert.equal(blocked.length, sampleCategories.length);
  assert.equal(blocked[0].id, 'cat-electronics');
});

test('5. Duplicate subtree clones entire recursive branch with unique slugs & fresh IDs', () => {
  const { categories: next, clonedId } = duplicateNodeSubtreeInCategories(
    sampleCategories,
    'sub-watches',
    'কপি'
  );
  assert.ok(clonedId);
  const elec = buildCategoryTaxonomy(next, sampleProducts).tree[0];
  assert.equal(elec.children.length, 3); // Watches, Watches (কপি), Audio
  const clone = elec.children[1];
  assert.equal(clone.id, clonedId);
  assert.equal(clone.children.length, 1);
  assert.equal(clone.children[0].children.length, 1);
  // Ensure every slug in tree is still unique
  const seen = new Set<string>();
  const walk = (nodes: typeof elec.children) => {
    for (const n of nodes) {
      assert.equal(seen.has(n.slug), false, `Duplicate slug detected: ${n.slug}`);
      seen.add(n.slug);
      walk(n.children);
    }
  };
  walk(buildCategoryTaxonomy(next, sampleProducts).tree);
});

test('6. Bulk show/hide & homepage-feature toggle work across all levels', () => {
  const hiddenBulk = setBulkNodesVisibility(
    sampleCategories,
    new Set(['cat-fashion', 'lvl4-amoled']),
    true
  );
  const tHidden = buildCategoryTaxonomy(hiddenBulk, sampleProducts).tree;
  assert.equal(tHidden.find((n) => n.id === 'cat-fashion')!.hidden, true);
  assert.equal(tHidden[0].children[0].children[0].children[0].hidden, true);

  const featuredRoot = toggleNodeFeaturedInCategory(sampleCategories[0], 'cat-electronics');
  assert.equal(featuredRoot.isFeatured, true);
  const featuredDeep = toggleNodeFeaturedInCategory(featuredRoot, 'lvl4-amoled');
  const resolvedDeep = buildCategoryTaxonomy([featuredDeep], sampleProducts).tree[0].children[0]
    .children[0].children[0];
  assert.equal(resolvedDeep.isFeatured, true);
});

test('7. Touch/pointer drag drop indicator resolves before/after & exact target index', () => {
  assert.equal(computeReorderTargetIndex(0, 2, 'before'), 1);
  assert.equal(computeReorderTargetIndex(0, 2, 'after'), 2);
  assert.equal(computeReorderTargetIndex(2, 0, 'before'), 0);
  assert.equal(computeReorderTargetIndex(2, 0, 'after'), 1);

  // Verify pure resolver gracefully handles empty element list
  const emptyRes = resolveDropSiblingWithPosition(
    [],
    { id: 'a', parentId: null, rootCategoryId: 'a' },
    100
  );
  assert.equal(emptyRes, null);
});

test('8. Five house rotating tints are exported and synced consistently', () => {
  assert.deepEqual(
    CATEGORY_TINT_PALETTE.map((t) => t.id),
    ['teal', 'marigold', 'sky', 'rose', 'violet']
  );
  assert.equal(getCategoryTint(0).id, 'teal');
  assert.equal(getCategoryTint(5).id, 'teal');
  assert.equal(getCategoryTint(1).id, 'marigold');
});

test('9. Responsive & visual design contracts present across Categories components', () => {
  const workspaceSrc = fs.readFileSync(
    path.resolve('src/components/admin/categories/CategoriesWorkspace.tsx'),
    'utf8'
  );
  const modalSrc = fs.readFileSync(
    path.resolve('src/components/admin/categories/CategoryNodeModal.tsx'),
    'utf8'
  );
  const chartsSrc = fs.readFileSync(
    path.resolve('src/components/admin/categories/CategoryCharts.tsx'),
    'utf8'
  );

  // §1 Stat cards (2x2 mobile, 4-col desktop) + Marigold primary add button + mobile sticky bar
  assert.match(workspaceSrc, /grid-cols-2 lg:grid-cols-4/);
  assert.match(workspaceSrc, /bg-\[#F2A007\]/);
  assert.match(workspaceSrc, /md:hidden fixed bottom-0/);

  // §1 Global Display Style + Table/Card segmented controls
  assert.match(workspaceSrc, /DisplayStyleMiniPreview/);
  assert.match(workspaceSrc, /সার্কেল/);
  assert.match(workspaceSrc, /বক্স/);
  assert.match(workspaceSrc, /আইকন/);

  // §2 Tree guide lines, DropIndicatorLine, ⋯ overflow menu, Undo toast, bulk show/hide
  assert.match(workspaceSrc, /DropIndicatorLine/);
  assert.match(workspaceSrc, /MoreHorizontal/);
  assert.match(workspaceSrc, /handleDuplicateSubtree/);
  assert.match(workspaceSrc, /handleBulkVisibility/);
  assert.match(workspaceSrc, /আনডু/);

  // §3 Desktop sticky table header + 5 exact columns + mobile stacked cards
  assert.match(workspaceSrc, /sticky top-0/);
  assert.match(workspaceSrc, /পণ্য \(নিজের \+ মোট\)/);

  // §4 Card View 2-col mobile (1-col <360px) + desktop 3-col + even card heights
  assert.match(workspaceSrc, /grid-cols-2 max-\[359px\]:grid-cols-1/);
  assert.match(workspaceSrc, /items-stretch/);

  // §5 Desktop 2fr / 1fr sticky right rail
  assert.match(workspaceSrc, /lg:grid-cols-\[minmax\(0,2fr\)_minmax\(0,1fr\)\]/);
  assert.match(workspaceSrc, /lg:sticky lg:top-4/);

  // §6 Side panel on desktop, full-screen sheet on mobile, sticky Save/Cancel, NO per-category display style selector
  assert.match(modalSrc, /h-\[100dvh\] md:h-full md:w-\[460px\]/);
  assert.match(modalSrc, /hasDuplicateSlugInTree/);
  assert.match(modalSrc, /হোমপেজ ফিচার/);
  assert.equal(modalSrc.includes('setDisplayStyle'), false);

  // §5 Charts use shared rotating category tints
  assert.match(chartsSrc, /getCategoryTint/);
  assert.match(chartsSrc, /খালি \(০\)/);
});

console.log(`\nAll ${passed} Categories redesign tests passed.`);
