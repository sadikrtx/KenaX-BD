import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Lock,
  Plus,
  Save,
  Send,
  Star,
  Trash2,
  Truck,
  Upload,
  AlertTriangle,
  X,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Sparkles,
  Globe,
  Clock,
  Tag as TagIcon,
  Video,
  FileText,
  Package,
  Calculator,
  BarChart3,
  Link2,
  Building2,
  Search,
} from 'lucide-react';
import type {
  BrandRecord,
  Category,
  Product,
  ProductVariantAxis,
  ProductVariantAxisValue,
  SourcingLocation,
  StaffUser,
  Supplier,
  UserRole,
  VariantLibraryType,
  VariantLibraryValue,
  VariantTypeKind,
} from '../../../types';
import { compressImage, saveProductVideoMedia } from '../../../lib/firebase';
import { getOptimizedImageUrl } from '../../../utils/imageOptimizer';
import { useLanguage } from '../../../context/LanguageContext';
import {
  generateProductSlug,
  generateUniqueSku,
  sanitizeVideoUrl,
} from '../../../utils/richTextSanitizer';
import {
  DEFAULT_VARIANT_TYPES,
  MEASUREMENT_UNITS,
  formatVariantValueDisplay,
  generateVariantCombinations,
  mergeVariantLibraryWithProducts,
  normalizeTypeAliasKey,
  resolveVariantColorHex,
  sortMeasurementValuesNaturally,
  splitMeasurementValueAndUnit,
} from '../../../utils/variantSystem';
import { RichTextEditor } from './RichTextEditor';
import { ProductLivePreview } from './ProductLivePreview';
import { ProductVideoPlayer } from '../../ProductVideoPlayer';
import { BrandFormModal } from '../brands/BrandFormModal';
import { mergeBrandsWithProducts, normalizeBrandKey } from '../../../utils/brandSystem';
import {
  buildUnifiedSupplierDropdownOptions,
  canViewProductSupplierInfo,
  getSafeExternalHref,
} from '../../../utils/supplierContactUtils';
import {
  buildProductPayload,
  computeCompletionChecklist,
  createInitialFormState,
  DuplicateProductMatch,
  findDuplicateProducts,
  findDuplicateSkuProduct,
  getAutoSeoDescription,
  getAutoSeoTitle,
  getDefaultDisplayName,
  PRODUCT_UNITS,
  ProductEditorFormState,
  validateProductForm,
} from './productEditorPayload';
import { useHistoryModal } from '../../../utils/navigationHistory';

interface ProductEditorPageProps {
  products: Product[];
  categories: Category[];
  variantTypes?: VariantLibraryType[];
  onSaveVariantType?: (variantType: VariantLibraryType) => Promise<void> | void;
  brands?: BrandRecord[];
  onSaveBrand?: (brand: BrandRecord, previousName?: string) => Promise<void> | void;
  suppliers?: Supplier[];
  sourcingLocations?: SourcingLocation[];
  editingProduct?: Product | null;
  duplicateSource?: Product | null;
  defaultSupplierPreFill?: Supplier | null;
  defaultLowStockThreshold?: number;
  currentRole: UserRole;
  currentStaff?: StaffUser | null;
  onSaveProduct: (product: Product, isNew: boolean) => void | Promise<void>;
  onAddCategory: (category: Category) => void;
  onBackToProducts: () => void;
  onAddAnother: () => void;
  onDuplicateCurrent?: (product: Product) => void;
  onDirtyChange?: (isDirty: boolean) => void;
  onOpenPriceCalculator?: () => void;
  onViewPerformance?: (product: Product) => void;
  onOpenSupplier?: (supplierId: string) => void;
}

const DRAFT_STORAGE_PREFIX = 'kenax_product_editor_draft_v1:';
const CALC_RETURN_STORAGE_KEY = 'kenax_product_editor_calc_return_v1';
const MAX_PRODUCT_VIDEO_BYTES = 25 * 1024 * 1024; // 25MB
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBn(val: string | number): string {
  return String(val).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function fmtNum(n: number, isBn: boolean): string {
  const s = Math.round(n).toLocaleString('en-BD');
  return isBn ? toBn(s) : s;
}

function getSubcategoryOptions(categories: Category[], categoryName: string) {
  const cat = categories.find(
    (c) => (c.name || '').trim().toLowerCase() === categoryName.trim().toLowerCase()
  );
  if (!cat || !Array.isArray(cat.subcategories)) return [];
  return cat.subcategories.map((sub) => {
    if (typeof sub === 'string') {
      return { name: sub, children: [] as string[] };
    }
    const children = Array.isArray(sub.subSubcategories)
      ? sub.subSubcategories
          .map((ch: string | { name?: string }) => (typeof ch === 'string' ? ch : ch?.name || ''))
          .filter(Boolean)
      : [];
    return { name: sub.name, children };
  });
}

export const ProductEditorPage: React.FC<ProductEditorPageProps> = ({
  products,
  categories,
  variantTypes: passedVariantTypes,
  onSaveVariantType,
  brands: passedBrands,
  onSaveBrand,
  suppliers = [],
  sourcingLocations = [],
  editingProduct = null,
  duplicateSource = null,
  defaultSupplierPreFill = null,
  defaultLowStockThreshold = 5,
  currentRole,
  currentStaff = null,
  onSaveProduct,
  onAddCategory,
  onBackToProducts,
  onAddAnother,
  onDuplicateCurrent,
  onDirtyChange,
  onOpenPriceCalculator,
  onViewPerformance,
  onOpenSupplier,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const isEditing = !!editingProduct;
  const canManageCostPrice = currentRole === 'super_admin';
  const canManageSupplier = canViewProductSupplierInfo(
    currentRole,
    currentStaff?.permissions || []
  );

  const [localAddedTypes, setLocalAddedTypes] = useState<VariantLibraryType[]>([]);
  const effectiveVariantTypes = useMemo(() => {
    const baseList =
      passedVariantTypes && passedVariantTypes.length > 0
        ? passedVariantTypes
        : DEFAULT_VARIANT_TYPES;
    const map = new Map<string, VariantLibraryType>();
    baseList.forEach((vt) => map.set(vt.id, vt));
    localAddedTypes.forEach((vt) => map.set(vt.id, vt));
    return mergeVariantLibraryWithProducts(Array.from(map.values()), products);
  }, [passedVariantTypes, localAddedTypes, products]);

  const [localAddedBrands, setLocalAddedBrands] = useState<BrandRecord[]>([]);
  const [isBrandModalOpen, setIsBrandModalOpen] = useState(false);
  const effectiveBrands = useMemo(() => {
    const merged = mergeBrandsWithProducts(
      [...(passedBrands || []), ...localAddedBrands],
      products
    );
    return merged;
  }, [passedBrands, localAddedBrands, products]);

  const activeBrandOptions = useMemo(
    () => effectiveBrands.filter((b) => b.isActive !== false),
    [effectiveBrands]
  );

  const allUnifiedSupplierOptions = useMemo(
    () => buildUnifiedSupplierDropdownOptions(suppliers, sourcingLocations, true),
    [suppliers, sourcingLocations]
  );

  const [supplierDropdownOpen, setSupplierDropdownOpen] = useState(false);
  const [supplierSearchQuery, setSupplierSearchQuery] = useState('');
  const supplierDropdownRef = useRef<HTMLDivElement | null>(null);

  const draftKey = `${DRAFT_STORAGE_PREFIX}${editingProduct ? `edit:${editingProduct.id}` : 'new'}`;

  const [form, setForm] = useState<ProductEditorFormState>(() =>
    createInitialFormState({
      editingProduct,
      duplicateSource,
      categories,
      existingProducts: products,
      defaultLowStockThreshold,
      variantTypes: effectiveVariantTypes,
      suppliers,
      sourcingLocations,
      defaultSupplierPreFill,
    })
  );

  const [isDirty, setIsDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [highlightedSection, setHighlightedSection] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [savedProduct, setSavedProduct] = useState<Product | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Collapsible optional cards (auto-open variations if product already has variants)
  const [variationsOpen, setVariationsOpen] = useState(() => form.variants.length > 0);
  const [seoOpen, setSeoOpen] = useState(false);

  // Inline "+ নতুন মান" & "+ নতুন টাইপ" states inside Variations section
  const [inlineValInputByType, setInlineValInputByType] = useState<Record<string, string>>({});
  const [inlineValUnitByType, setInlineValUnitByType] = useState<Record<string, string>>({});
  const [inlineValColorByType, setInlineValColorByType] = useState<Record<string, string>>({});
  const [openInlineAddForType, setOpenInlineAddForType] = useState<string | null>(null);
  const [inlineValErrByType, setInlineValErrByType] = useState<Record<string, string>>({});
  const [isCreatingInlineType, setIsCreatingInlineType] = useState(false);
  const [inlineNewTypeName, setInlineNewTypeName] = useState('');
  const [inlineNewTypeKind, setInlineNewTypeKind] = useState<VariantTypeKind>('text');
  const [inlineNewTypeUnit, setInlineNewTypeUnit] = useState('গ্রাম');
  const [inlineNewTypeErr, setInlineNewTypeErr] = useState<string | null>(null);

  // Inline "+ নতুন ক্যাটাগরি" state
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryError, setNewCategoryError] = useState<string | null>(null);

  // Tag chip input
  const [tagInput, setTagInput] = useState('');

  // Image upload & URL input & drag-reorder state
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [isUploadingImages, setIsUploadingImages] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Product Video box state (upload device video OR paste link)
  const [videoInputMode, setVideoInputMode] = useState<'link' | 'upload'>(() =>
    form.videoSourceType === 'upload' ? 'upload' : 'link'
  );
  const [videoLinkInput, setVideoLinkInput] = useState<string>(() =>
    form.videoSourceType !== 'upload' && !form.videoUrl.startsWith('media://productVideoMedia/')
      ? form.videoUrl
      : ''
  );
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [videoUploadError, setVideoUploadError] = useState<string | null>(null);
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);

  // Local draft autosave restore state
  const [pendingRestorableDraft, setPendingRestorableDraft] = useState<{
    savedAt: string;
    state: ProductEditorFormState;
  } | null>(null);
  const [lastAutosavedAt, setLastAutosavedAt] = useState<string | null>(null);

  // Unsaved-changes modal & Duplicate confirmation modal state
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);
  const [duplicateConfirmState, setDuplicateConfirmState] = useState<{
    intent: 'draft' | 'published';
    matches: DuplicateProductMatch[];
  } | null>(null);

  useHistoryModal(
    isBrandModalOpen,
    () => setIsBrandModalOpen(false),
    'product-editor-brand-modal'
  );
  useHistoryModal(
    showUnsavedModal,
    () => setShowUnsavedModal(false),
    'product-editor-unsaved-modal'
  );
  useHistoryModal(
    Boolean(duplicateConfirmState),
    () => setDuplicateConfirmState(null),
    'product-editor-duplicate-modal'
  );

  // Section & field-level refs for Checklist & exact first-error Scroll/Focus
  const basicsRef = useRef<HTMLElement | null>(null);
  const imagesRef = useRef<HTMLElement | null>(null);
  const videoSectionRef = useRef<HTMLElement | null>(null);
  const pricingRef = useRef<HTMLElement | null>(null);
  const descriptionsRef = useRef<HTMLElement | null>(null);
  const supplierSectionRef = useRef<HTMLElement | null>(null);

  const banglaNameInputRef = useRef<HTMLInputElement | null>(null);
  const categorySelectRef = useRef<HTMLSelectElement | null>(null);
  const uploadPhotosBtnRef = useRef<HTMLButtonElement | null>(null);
  const videoUrlInputRef = useRef<HTMLInputElement | null>(null);
  const priceInputRef = useRef<HTMLInputElement | null>(null);
  const originalPriceInputRef = useRef<HTMLInputElement | null>(null);
  const stockInputRef = useRef<HTMLInputElement | null>(null);
  const fullDescWrapperRef = useRef<HTMLDivElement | null>(null);
  const supplierProductUrlInputRef = useRef<HTMLInputElement | null>(null);

  // Close searchable supplier dropdown on outside click
  useEffect(() => {
    if (!supplierDropdownOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        supplierDropdownRef.current &&
        !supplierDropdownRef.current.contains(event.target as Node)
      ) {
        setSupplierDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [supplierDropdownOpen]);

  const selectableSupplierOptions = useMemo(() => {
    const q = supplierSearchQuery.trim().toLowerCase();
    return allUnifiedSupplierOptions.filter((opt) => {
      if (opt.isInactive && opt.id !== form.supplierId) return false;
      if (!q) return true;
      return (
        opt.name.toLowerCase().includes(q) ||
        opt.typeLabelBn.toLowerCase().includes(q) ||
        (opt.phone && opt.phone.toLowerCase().includes(q))
      );
    });
  }, [allUnifiedSupplierOptions, form.supplierId, supplierSearchQuery]);

  const selectedSupplierOption = useMemo(() => {
    if (!form.supplierId) return null;
    const matched = allUnifiedSupplierOptions.find((opt) => opt.id === form.supplierId);
    if (matched) return matched;
    if (defaultSupplierPreFill && defaultSupplierPreFill.id === form.supplierId) {
      return {
        id: defaultSupplierPreFill.id,
        name: defaultSupplierPreFill.name,
        sourceType: 'dropshipping' as const,
        typeLabelBn: 'ড্রপশিপিং',
        websiteUrl: defaultSupplierPreFill.websiteUrl,
      };
    }
    const legacyName =
      editingProduct?.supplierName ||
      editingProduct?.sourcingVendorName ||
      duplicateSource?.supplierName ||
      duplicateSource?.sourcingVendorName;
    if (legacyName) {
      return {
        id: form.supplierId,
        name: legacyName,
        sourceType: 'dropshipping' as const,
        typeLabelBn: 'সাপ্লায়ার',
      };
    }
    return null;
  }, [
    allUnifiedSupplierOptions,
    form.supplierId,
    defaultSupplierPreFill,
    editingProduct?.supplierName,
    editingProduct?.sourcingVendorName,
    duplicateSource?.supplierName,
    duplicateSource?.sourcingVendorName,
  ]);

  const safeSupplierProductHref = useMemo(
    () => getSafeExternalHref(form.supplierProductUrl),
    [form.supplierProductUrl]
  );

  // Re-initialize form when switching target product or starting a fresh product
  const editorIdentity = `${editingProduct?.id || 'new'}:${duplicateSource?.id || 'none'}:${defaultSupplierPreFill?.id || 'none'}`;
  const prevIdentityRef = useRef(editorIdentity);
  useEffect(() => {
    if (prevIdentityRef.current !== editorIdentity) {
      prevIdentityRef.current = editorIdentity;
      const nextInit = createInitialFormState({
        editingProduct,
        duplicateSource,
        categories,
        existingProducts: products,
        defaultLowStockThreshold,
        variantTypes: effectiveVariantTypes,
        suppliers,
        sourcingLocations,
        defaultSupplierPreFill,
      });
      setForm(nextInit);
      setVideoInputMode(nextInit.videoSourceType === 'upload' ? 'upload' : 'link');
      setVideoLinkInput(
        nextInit.videoSourceType !== 'upload' &&
          !nextInit.videoUrl.startsWith('media://productVideoMedia/')
          ? nextInit.videoUrl
          : ''
      );
      setIsDirty(false);
      setErrors({});
      setSavedProduct(null);
      setVariationsOpen(nextInit.variants.length > 0);
      setSeoOpen(false);
      setSupplierDropdownOpen(false);
      setSupplierSearchQuery('');
      setPendingRestorableDraft(null);
      setLastAutosavedAt(null);
      setDuplicateConfirmState(null);
    }
  }, [
    editorIdentity,
    editingProduct,
    duplicateSource,
    categories,
    products,
    defaultLowStockThreshold,
    effectiveVariantTypes,
    suppliers,
    sourcingLocations,
    defaultSupplierPreFill,
  ]);

  // Check for saved local draft on mount / identity change (auto-restore seamlessly on Price Calculator return)
  useEffect(() => {
    if (typeof window === 'undefined' || duplicateSource) return;
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.state && parsed.savedAt) {
        const calcReturnKey = window.sessionStorage.getItem(CALC_RETURN_STORAGE_KEY);
        if (calcReturnKey === draftKey) {
          window.sessionStorage.removeItem(CALC_RETURN_STORAGE_KEY);
          const restored: ProductEditorFormState = parsed.state;
          setForm(restored);
          setVideoInputMode(restored.videoSourceType === 'upload' ? 'upload' : 'link');
          setVideoLinkInput(
            restored.videoSourceType !== 'upload' &&
              !(restored.videoUrl || '').startsWith('media://productVideoMedia/')
              ? restored.videoUrl || ''
              : ''
          );
          setVariationsOpen((restored.variants || []).length > 0);
          setIsDirty(true);
          setPendingRestorableDraft(null);
          return;
        }
        setPendingRestorableDraft(parsed);
      }
    } catch {
      // Ignore malformed draft
    }
  }, [draftKey, duplicateSource]);

  // Notify parent of dirty state
  useEffect(() => {
    if (onDirtyChange) onDirtyChange(isDirty && !savedProduct);
    return () => {
      if (onDirtyChange) onDirtyChange(false);
    };
  }, [isDirty, savedProduct, onDirtyChange]);

  // Browser tab-close unsaved changes guard
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handler = (e: BeforeUnloadEvent) => {
      if (isDirty && !savedProduct) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty, savedProduct]);

  // Debounced autosave local draft while dirty so half-filled forms survive any detour
  const formRef = useRef(form);
  formRef.current = form;
  useEffect(() => {
    if (typeof window === 'undefined' || !isDirty || savedProduct) return;
    const timer = window.setTimeout(() => {
      try {
        const snapshot = {
          savedAt: new Date().toISOString(),
          state: formRef.current,
        };
        window.localStorage.setItem(draftKey, JSON.stringify(snapshot));
        setLastAutosavedAt(
          new Date().toLocaleTimeString(isBn ? 'bn-BD' : 'en-US', {
            hour: '2-digit',
            minute: '2-digit',
          })
        );
      } catch {
        // Ignore storage quota errors (e.g. large base64 images)
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [form, isDirty, savedProduct, draftKey, isBn]);

  const updateForm = (updater: (prev: ProductEditorFormState) => ProductEditorFormState) => {
    setForm((prev) => updater(prev));
    setIsDirty(true);
  };

  // Derived data
  const checklist = useMemo(() => computeCompletionChecklist(form), [form]);
  const duplicateSkuMatch = useMemo(
    () => findDuplicateSkuProduct(form.sku, products, editingProduct?.id),
    [form.sku, products, editingProduct?.id]
  );

  const subcategoryOptions = useMemo(
    () => getSubcategoryOptions(categories, form.category),
    [categories, form.category]
  );

  const selectedSubObj = useMemo(
    () =>
      subcategoryOptions.find(
        (s) => s.name.trim().toLowerCase() === form.subcategory.trim().toLowerCase()
      ),
    [subcategoryOptions, form.subcategory]
  );

  // Live profit & discount computations
  const priceNum = Number(form.price) || 0;
  const oldPriceNum = Number(form.originalPrice) || 0;
  const costNum = Number(form.costPrice) || 0;
  const hasDiscount = oldPriceNum > priceNum && priceNum > 0;
  const discountPct = hasDiscount ? Math.round(((oldPriceNum - priceNum) / oldPriceNum) * 100) : 0;
  const hasProfitPreview = canManageCostPrice && costNum > 0 && priceNum > 0;
  const unitProfit = priceNum - costNum;
  const profitMarginPct = priceNum > 0 ? Math.round((unitProfit / priceNum) * 1000) / 10 : 0;
  const isSellingBelowCost = hasProfitPreview && unitProfit < 0;

  const effectiveSeoTitle = form.seoTitleManuallyEdited ? form.seoTitle : getAutoSeoTitle(form);
  const effectiveSeoDescription = form.seoDescriptionManuallyEdited
    ? form.seoDescription
    : getAutoSeoDescription(form);

  const scrollToSection = (
    section: 'basics' | 'images' | 'video' | 'pricing' | 'descriptions' | 'supplier'
  ) => {
    const map = {
      basics: basicsRef.current,
      images: imagesRef.current,
      video: videoSectionRef.current,
      pricing: pricingRef.current,
      descriptions: descriptionsRef.current,
      supplier: supplierSectionRef.current,
    };
    const el = map[section];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setHighlightedSection(section);
      window.setTimeout(() => setHighlightedSection((curr) => (curr === section ? null : curr)), 2400);
    }
  };

  const focusFieldError = (
    field: string | null,
    section: 'basics' | 'images' | 'video' | 'pricing' | 'descriptions' | 'supplier' | null
  ) => {
    if (section) {
      setHighlightedSection(section);
      window.setTimeout(() => setHighlightedSection((curr) => (curr === section ? null : curr)), 2600);
    }
    const targetMap: Record<string, HTMLElement | null> = {
      banglaName: banglaNameInputRef.current,
      category: categorySelectRef.current,
      images: uploadPhotosBtnRef.current || imagesRef.current,
      videoUrl: videoUrlInputRef.current || videoSectionRef.current,
      price: priceInputRef.current,
      originalPrice: originalPriceInputRef.current,
      stock: stockInputRef.current,
      supplierProductUrl: supplierProductUrlInputRef.current || supplierSectionRef.current,
      description:
        (fullDescWrapperRef.current?.querySelector('[contenteditable="true"]') as HTMLElement | null) ||
        fullDescWrapperRef.current ||
        descriptionsRef.current,
    };
    const targetEl = (field ? targetMap[field] : null) || (section ? {
      basics: basicsRef.current,
      images: imagesRef.current,
      video: videoSectionRef.current,
      pricing: pricingRef.current,
      descriptions: descriptionsRef.current,
      supplier: supplierSectionRef.current,
    }[section] : null);

    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => {
        try {
          targetEl.focus({ preventScroll: true });
        } catch {
          // Ignore unfocusable element
        }
      }, 120);
    }
  };

  const handleOpenPriceCalculatorClick = () => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          draftKey,
          JSON.stringify({
            savedAt: new Date().toISOString(),
            state: formRef.current,
          })
        );
        window.sessionStorage.setItem(CALC_RETURN_STORAGE_KEY, draftKey);
      } catch {
        // Ignore storage error
      }
    }
    if (onOpenPriceCalculator) onOpenPriceCalculator();
  };

  const handleBackClick = () => {
    if (isDirty && !savedProduct) {
      setShowUnsavedModal(true);
    } else {
      onBackToProducts();
    }
  };

  // Name handlers with auto-slug & auto-SKU sync (when not manually overridden)
  const handleNameChange = (field: 'banglaName' | 'englishName', val: string) => {
    updateForm((prev) => {
      const next = { ...prev, [field]: val };
      const primary = getDefaultDisplayName(next);
      if (!prev.slugManuallyEdited) {
        next.slug = generateProductSlug(next.englishName || next.banglaName, primary);
      }
      if (!prev.skuManuallyEdited && !isEditing) {
        const existingSkus = new Set(products.map((p) => (p.sku || '').toLowerCase()));
        next.sku = generateUniqueSku(next.category || 'KX', next.englishName || next.banglaName, existingSkus);
      }
      // Keep blank image alt texts synced to product name
      if (primary && prev.images.length > 0) {
        const prevPrimary = getDefaultDisplayName(prev);
        const updatedAlts = { ...prev.imageAlts };
        prev.images.forEach((img) => {
          if (!updatedAlts[img] || updatedAlts[img] === prevPrimary) {
            updatedAlts[img] = primary;
          }
        });
        next.imageAlts = updatedAlts;
      }
      return next;
    });
    if (errors.banglaName) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy.banglaName;
        return copy;
      });
    }
  };

  // Inline "+ নতুন ক্যাটাগরি" create without leaving page
  const handleCreateInlineCategory = () => {
    const clean = newCategoryName.trim();
    if (!clean) {
      setNewCategoryError(isBn ? 'ক্যাটাগরির নাম লিখুন।' : 'Enter a category name.');
      return;
    }
    const existing = categories.find(
      (c) => (c.name || '').trim().toLowerCase() === clean.toLowerCase()
    );
    if (existing) {
      updateForm((prev) => ({
        ...prev,
        category: existing.name,
        subcategory: '',
        subSubcategory: '',
      }));
      setIsAddingCategory(false);
      setNewCategoryName('');
      setNewCategoryError(null);
      return;
    }

    const newCat: Category = {
      id: `cat-${Date.now()}`,
      name: clean,
      slug: generateProductSlug(clean),
      icon: 'Package',
      itemCount: 0,
      subcategories: [],
    };
    onAddCategory(newCat);
    updateForm((prev) => ({
      ...prev,
      category: newCat.name,
      subcategory: '',
      subSubcategory: '',
    }));
    setIsAddingCategory(false);
    setNewCategoryName('');
    setNewCategoryError(null);
  };

  // Tags chip handlers
  const handleAddTag = () => {
    const clean = tagInput.trim();
    if (!clean) return;
    if (!form.tags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      updateForm((prev) => ({ ...prev, tags: [...prev.tags, clean] }));
    }
    setTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    updateForm((prev) => ({
      ...prev,
      tags: prev.tags.filter((t) => t !== tagToRemove),
    }));
  };

  // Multi-image upload using existing compressImage(file, 2560, 2560, 0.95)
  const handleImageFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setImageUploadError(null);
    setIsUploadingImages(true);
    try {
      const uploadedUrls: string[] = [];
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressImage(file, 2560, 2560, 0.95);
        if (compressed) uploadedUrls.push(compressed);
      }
      if (uploadedUrls.length > 0) {
        updateForm((prev) => {
          const defaultAlt = getDefaultDisplayName(prev);
          const nextAlts = { ...prev.imageAlts };
          uploadedUrls.forEach((url) => {
            if (!nextAlts[url]) nextAlts[url] = defaultAlt;
          });
          return {
            ...prev,
            images: [...prev.images, ...uploadedUrls],
            imageAlts: nextAlts,
          };
        });
        setErrors((prev) => {
          const copy = { ...prev };
          delete copy.images;
          return copy;
        });
      }
    } catch {
      setImageUploadError(
        isBn ? 'ছবি আপলোড করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' : 'Image upload failed. Please try again.'
      );
    } finally {
      setIsUploadingImages(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const raw = imageUrlInput.trim();
    if (!raw) return;
    const safeUrl = sanitizeVideoUrl(raw); // checks http:// or https://
    if (!safeUrl) {
      setImageUploadError(
        isBn ? 'সঠিক http:// বা https:// ছবির লিংক দিন।' : 'Enter a valid http:// or https:// image URL.'
      );
      return;
    }
    const optimized = getOptimizedImageUrl(safeUrl);
    setImageUploadError(null);
    updateForm((prev) => {
      if (prev.images.includes(optimized)) return prev;
      return {
        ...prev,
        images: [...prev.images, optimized],
        imageAlts: {
          ...prev.imageAlts,
          [optimized]: prev.imageAlts[optimized] || getDefaultDisplayName(prev),
        },
      };
    });
    setImageUrlInput('');
    setErrors((prev) => {
      const copy = { ...prev };
      delete copy.images;
      return copy;
    });
  };

  const handleSetMainImage = (idx: number) => {
    if (idx <= 0) return;
    updateForm((prev) => {
      const next = [...prev.images];
      const [picked] = next.splice(idx, 1);
      next.unshift(picked);
      return { ...prev, images: next };
    });
  };

  const handleMoveImage = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= form.images.length || fromIdx === toIdx) return;
    updateForm((prev) => {
      const next = [...prev.images];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, images: next };
    });
  };

  const handleRemoveImage = (idx: number) => {
    updateForm((prev) => {
      const removedUrl = prev.images[idx];
      const nextImages = prev.images.filter((_, i) => i !== idx);
      const nextAlts = { ...prev.imageAlts };
      if (removedUrl) delete nextAlts[removedUrl];
      return { ...prev, images: nextImages, imageAlts: nextAlts };
    });
  };

  // Product Video Box handlers (Device Video Upload or External Link)
  const handleProductVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setVideoUploadError(isBn ? 'সঠিক ভিডিও ফাইল বেছে নিন।' : 'Please choose a valid video file.');
      return;
    }
    if (file.size > MAX_PRODUCT_VIDEO_BYTES) {
      setVideoUploadError(
        isBn
          ? 'ভিডিও ফাইল সর্বোচ্চ ২৫ মেগাবাইট (25MB) হতে পারবে।'
          : 'Video file must be 25MB or smaller.'
      );
      if (videoFileInputRef.current) videoFileInputRef.current.value = '';
      return;
    }

    setVideoUploadError(null);
    setIsUploadingVideo(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Video read failed'));
        reader.readAsDataURL(file);
      });
      if (!dataUrl.startsWith('data:video/')) {
        throw new Error('Invalid video format');
      }
      const mediaId = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const mediaRef = await saveProductVideoMedia(mediaId, dataUrl);
      updateForm((prev) => ({
        ...prev,
        videoUrl: mediaRef,
        videoSourceType: 'upload',
      }));
      setVideoLinkInput('');
      setVideoInputMode('upload');
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy.videoUrl;
        return copy;
      });
    } catch {
      setVideoUploadError(
        isBn ? 'ভিডিও আপলোড করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' : 'Video upload failed.'
      );
    } finally {
      setIsUploadingVideo(false);
      if (videoFileInputRef.current) videoFileInputRef.current.value = '';
    }
  };

  const handleApplyVideoLink = () => {
    const raw = videoLinkInput.trim();
    if (!raw) {
      setVideoUploadError(isBn ? 'ভিডিওর লিংক লিখুন।' : 'Enter a video URL.');
      return;
    }
    const safeUrl = sanitizeVideoUrl(raw);
    if (!safeUrl) {
      setVideoUploadError(
        isBn ? 'সঠিক http:// বা https:// ভিডিও লিংক দিন।' : 'Enter a valid http:// or https:// video URL.'
      );
      return;
    }
    setVideoUploadError(null);
    updateForm((prev) => ({
      ...prev,
      videoUrl: safeUrl,
      videoSourceType: 'link',
    }));
    setVideoLinkInput(safeUrl);
    setVideoInputMode('link');
    setErrors((prev) => {
      const copy = { ...prev };
      delete copy.videoUrl;
      return copy;
    });
  };

  const handleRemoveProductVideo = () => {
    setVideoUploadError(null);
    setVideoLinkInput('');
    updateForm((prev) => ({
      ...prev,
      videoUrl: '',
      videoSourceType: '',
    }));
    setErrors((prev) => {
      const copy = { ...prev };
      delete copy.videoUrl;
      return copy;
    });
  };

  // Variations Library-driven helpers
  // Includes active library types PLUS any OFF/legacy axes already attached to the edited product
  const availableVariantTypesForEditor = useMemo(() => {
    const byId = new Map<string, VariantLibraryType>();
    effectiveVariantTypes.forEach((vt) => {
      if (vt.isActive || form.selectedTypeIds.includes(vt.id)) {
        byId.set(vt.id, vt);
      }
    });
    // Include any synthetic axis already attached to the edited product not present in library
    form.variationAxes.forEach((ax, idx) => {
      if (!byId.has(ax.typeId)) {
        byId.set(ax.typeId, {
          id: ax.typeId,
          name: ax.typeName,
          kind: ax.kind,
          unit: ax.unit,
          isActive: true,
          order: 500 + idx,
          values: ax.values.map((v, vIdx) => ({
            id: `prod-val-${ax.typeId}-${vIdx}`,
            label: v.label,
            unit: v.unit,
            colorHex: v.colorHex,
            order: vIdx + 1,
          })),
        });
      }
    });
    return Array.from(byId.values()).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  }, [effectiveVariantTypes, form.selectedTypeIds, form.variationAxes]);

  const rebuildVariationCombos = (
    nextSelectedTypeIds: string[],
    nextSelectedValuesByTypeId: Record<string, string[]>,
    currentForm: ProductEditorFormState
  ) => {
    const nextAxes: ProductVariantAxis[] = [];

    nextSelectedTypeIds.forEach((typeId) => {
      const vt = availableVariantTypesForEditor.find((t) => t.id === typeId);
      if (!vt) return;
      const pickedDisplays = nextSelectedValuesByTypeId[typeId] || [];
      if (pickedDisplays.length === 0) return;

      const existingAx = currentForm.variationAxes.find((a) => a.typeId === typeId);
      const axisValues: ProductVariantAxisValue[] = pickedDisplays.map((disp) => {
        const libMatch = vt.values.find(
          (lv) =>
            formatVariantValueDisplay(lv, vt.unit, vt.kind).toLowerCase() === disp.toLowerCase()
        );
        const prevVal = existingAx?.values.find(
          (pv) =>
            formatVariantValueDisplay(pv, vt.unit, vt.kind).toLowerCase() === disp.toLowerCase()
        );
        if (libMatch) {
          return {
            label: libMatch.label,
            ...(libMatch.unit ? { unit: libMatch.unit } : {}),
            ...(libMatch.colorHex ? { colorHex: libMatch.colorHex } : {}),
            ...(prevVal?.imageUrl ? { imageUrl: prevVal.imageUrl } : {}),
          };
        }
        if (prevVal) return prevVal;
        if (vt.kind === 'measurement') {
          const parsed = splitMeasurementValueAndUnit(disp, vt.unit);
          return { label: parsed.label, unit: parsed.unit || vt.unit };
        }
        return {
          label: disp,
          ...(vt.kind === 'color' ? { colorHex: resolveVariantColorHex(disp) } : {}),
        };
      });

      nextAxes.push({
        typeId: vt.id,
        typeName: vt.name,
        kind: vt.kind,
        ...(vt.unit ? { unit: vt.unit } : {}),
        values: axisValues,
      });
    });

    const nextVariants = generateVariantCombinations(
      nextAxes,
      currentForm.variants,
      currentForm.stock.trim() || '10'
    );

    return { nextAxes, nextVariants };
  };

  const handleToggleTypeSelection = (typeId: string) => {
    setVariationsOpen(true);
    updateForm((prev) => {
      const exists = prev.selectedTypeIds.includes(typeId);
      const nextSelectedTypeIds = exists
        ? prev.selectedTypeIds.filter((id) => id !== typeId)
        : [...prev.selectedTypeIds, typeId];
      const nextSelectedValuesByTypeId = { ...prev.selectedValuesByTypeId };
      if (exists) {
        delete nextSelectedValuesByTypeId[typeId];
      }
      const { nextAxes, nextVariants } = rebuildVariationCombos(
        nextSelectedTypeIds,
        nextSelectedValuesByTypeId,
        prev
      );
      return {
        ...prev,
        variantsTouched: true,
        selectedTypeIds: nextSelectedTypeIds,
        selectedValuesByTypeId: nextSelectedValuesByTypeId,
        variationAxes: nextAxes,
        variants: nextVariants,
      };
    });
  };

  const handleToggleAxisValue = (typeId: string, displayLabel: string) => {
    updateForm((prev) => {
      const currentList = prev.selectedValuesByTypeId[typeId] || [];
      const exists = currentList.some((v) => v.toLowerCase() === displayLabel.toLowerCase());
      const nextList = exists
        ? currentList.filter((v) => v.toLowerCase() !== displayLabel.toLowerCase())
        : [...currentList, displayLabel];
      const nextMap = {
        ...prev.selectedValuesByTypeId,
        [typeId]: nextList,
      };
      const { nextAxes, nextVariants } = rebuildVariationCombos(
        prev.selectedTypeIds,
        nextMap,
        prev
      );
      return {
        ...prev,
        variantsTouched: true,
        selectedValuesByTypeId: nextMap,
        variationAxes: nextAxes,
        variants: nextVariants,
      };
    });
  };

  const handleInlineAddLibraryValue = async (vt: VariantLibraryType) => {
    const raw = (inlineValInputByType[vt.id] || '').trim();
    if (!raw) {
      setInlineValErrByType((prev) => ({
        ...prev,
        [vt.id]: isBn ? 'মান লিখুন' : 'Enter a value',
      }));
      return;
    }

    let label = raw;
    let unit: string | undefined;
    let colorHex: string | undefined;

    if (vt.kind === 'measurement') {
      const chosenUnit = inlineValUnitByType[vt.id] || vt.unit || 'গ্রাম';
      const parsed = splitMeasurementValueAndUnit(raw, chosenUnit);
      label = parsed.label;
      unit = parsed.unit || chosenUnit;
    } else if (vt.kind === 'color') {
      colorHex = inlineValColorByType[vt.id] || resolveVariantColorHex(raw);
    }

    const displayLabel = formatVariantValueDisplay({ label, unit }, vt.unit, vt.kind);
    const alreadyInLib = vt.values.some(
      (v) =>
        formatVariantValueDisplay(v, vt.unit, vt.kind).toLowerCase() === displayLabel.toLowerCase()
    );
    if (alreadyInLib) {
      // If already in library, simply select it if not selected
      setInlineValErrByType((prev) => ({
        ...prev,
        [vt.id]: isBn ? 'আগেই আছে' : 'Already exists',
      }));
      return;
    }

    const newLibVal: VariantLibraryValue = {
      id: `vtv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      ...(unit ? { unit } : {}),
      ...(colorHex ? { colorHex } : {}),
      order: vt.values.length + 1,
    };

    const nextValuesRaw = [...vt.values, newLibVal];
    const nextValues =
      vt.kind === 'measurement'
        ? sortMeasurementValuesNaturally(nextValuesRaw, vt.unit)
        : nextValuesRaw.map((v, idx) => ({ ...v, order: idx + 1 }));

    const updatedVt: VariantLibraryType = {
      ...vt,
      values: nextValues,
      updatedAt: new Date().toISOString(),
    };

    setLocalAddedTypes((prev) => [
      ...prev.filter((item) => item.id !== updatedVt.id),
      updatedVt,
    ]);
    if (onSaveVariantType) {
      await Promise.resolve(onSaveVariantType(updatedVt)).catch(() => {});
    }

    setInlineValInputByType((prev) => ({ ...prev, [vt.id]: '' }));
    setOpenInlineAddForType(null);
    setInlineValErrByType((prev) => {
      const copy = { ...prev };
      delete copy[vt.id];
      return copy;
    });

    // Auto-select this newly created value onto the product
    updateForm((prev) => {
      const currentList = prev.selectedValuesByTypeId[vt.id] || [];
      const nextList = currentList.some((x) => x.toLowerCase() === displayLabel.toLowerCase())
        ? currentList
        : [...currentList, displayLabel];
      const nextMap = { ...prev.selectedValuesByTypeId, [vt.id]: nextList };
      const nextSelectedIds = prev.selectedTypeIds.includes(vt.id)
        ? prev.selectedTypeIds
        : [...prev.selectedTypeIds, vt.id];
      const { nextAxes, nextVariants } = rebuildVariationCombos(nextSelectedIds, nextMap, prev);
      return {
        ...prev,
        variantsTouched: true,
        selectedTypeIds: nextSelectedIds,
        selectedValuesByTypeId: nextMap,
        variationAxes: nextAxes,
        variants: nextVariants,
      };
    });
  };

  const handleInlineCreateType = async () => {
    const clean = inlineNewTypeName.trim();
    if (!clean) {
      setInlineNewTypeErr(isBn ? 'টাইপের নাম লিখুন' : 'Enter type name');
      return;
    }
    const alias = normalizeTypeAliasKey(clean);
    const dup = effectiveVariantTypes.find(
      (t) => t.name.trim().toLowerCase() === clean.toLowerCase() || normalizeTypeAliasKey(t.name) === alias
    );
    if (dup) {
      setInlineNewTypeErr(isBn ? 'আগেই আছে' : 'Already exists');
      return;
    }
    const maxOrder = effectiveVariantTypes.reduce((m, t) => Math.max(m, t.order || 0), 0);
    const newVt: VariantLibraryType = {
      id: `vt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      kind: inlineNewTypeKind,
      ...(inlineNewTypeKind === 'measurement' ? { unit: inlineNewTypeUnit } : {}),
      isActive: true,
      isDefaultStarter: false,
      order: maxOrder + 1,
      values: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setLocalAddedTypes((prev) => [...prev, newVt]);
    if (onSaveVariantType) {
      await Promise.resolve(onSaveVariantType(newVt)).catch(() => {});
    }
    setIsCreatingInlineType(false);
    setInlineNewTypeName('');
    setInlineNewTypeErr(null);
    setOpenInlineAddForType(newVt.id);

    updateForm((prev) => ({
      ...prev,
      variantsTouched: true,
      selectedTypeIds: prev.selectedTypeIds.includes(newVt.id)
        ? prev.selectedTypeIds
        : [...prev.selectedTypeIds, newVt.id],
    }));
  };

  const handleUpdateVariantRow = (
    id: string,
    field: 'priceOverride' | 'stock',
    val: string
  ) => {
    updateForm((prev) => {
      const nextVariants = prev.variants.map((row) =>
        row.id === id ? { ...row, [field]: val } : row
      );
      const nextTotalStock =
        field === 'stock'
          ? String(
              nextVariants.reduce(
                (sum, r) => sum + Math.max(0, Math.round(Number(r.stock) || 0)),
                0
              )
            )
          : prev.stock;
      return {
        ...prev,
        variantsTouched: true,
        variants: nextVariants,
        stock: nextTotalStock,
      };
    });
  };

  const handleRemoveVariantRow = (id: string) => {
    updateForm((prev) => {
      const nextVariants = prev.variants.filter((row) => row.id !== id);
      const nextTotalStock =
        nextVariants.length > 0
          ? String(
              nextVariants.reduce(
                (sum, r) => sum + Math.max(0, Math.round(Number(r.stock) || 0)),
                0
              )
            )
          : prev.stock;
      return {
        ...prev,
        variantsTouched: true,
        variants: nextVariants,
        stock: nextTotalStock,
      };
    });
  };

  // Execute save after validation + duplicate confirmation checks
  const performSave = async (intent: 'draft' | 'published') => {
    setErrors({});
    setIsSaving(true);
    try {
      const payload = buildProductPayload({
        form: {
          ...form,
          seoTitle: effectiveSeoTitle,
          seoDescription: effectiveSeoDescription,
        },
        editingProduct,
        duplicateSource,
        targetStatus: intent,
        canManageCostPrice,
        existingProducts: products,
        defaultSupplierPreFill,
        suppliers,
        sourcingLocations,
      });

      const trimmedBrand = (payload.brand || '').trim();
      const matchedBrand = trimmedBrand
        ? effectiveBrands.find(
            (b) => normalizeBrandKey(b.name) === normalizeBrandKey(trimmedBrand)
          )
        : undefined;
      if (matchedBrand) {
        payload.brand = matchedBrand.name;
        payload.brandId = matchedBrand.id;
      } else if (!trimmedBrand) {
        payload.brandId = undefined;
      }

      // Ensure any variant values selected on this product are registered in the shared Variant Library
      if (onSaveVariantType && Array.isArray(payload.variationAxes) && payload.variationAxes.length > 0) {
        const persistedBase =
          passedVariantTypes && passedVariantTypes.length > 0
            ? passedVariantTypes
            : DEFAULT_VARIANT_TYPES;
        for (const ax of payload.variationAxes) {
          if (!ax?.typeName || !Array.isArray(ax.values) || ax.values.length === 0) continue;
          const existingLib = effectiveVariantTypes.find((lt) => lt.id === ax.typeId)
            || persistedBase.find((lt) => lt.id === ax.typeId);
          if (!existingLib) continue;
          const persistedLib = persistedBase.find((lt) => lt.id === existingLib.id);
          const mergedVals = [...existingLib.values];
          let changed = !persistedLib;
          for (const axVal of ax.values) {
            const disp = formatVariantValueDisplay(axVal, existingLib.unit, existingLib.kind).toLowerCase();
            if (!disp) continue;
            const inMerged = mergedVals.some(
              (v) => formatVariantValueDisplay(v, existingLib.unit, existingLib.kind).toLowerCase() === disp
            );
            const inPersisted = persistedLib
              ? persistedLib.values.some(
                  (v) => formatVariantValueDisplay(v, persistedLib.unit, persistedLib.kind).toLowerCase() === disp
                )
              : false;
            if (!inMerged) {
              mergedVals.push({
                id: `vtv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                label: axVal.label,
                ...(axVal.unit ? { unit: axVal.unit } : {}),
                ...(existingLib.kind === 'color'
                  ? { colorHex: axVal.colorHex || resolveVariantColorHex(axVal.label) }
                  : {}),
                order: mergedVals.length + 1,
              });
              changed = true;
            } else if (!inPersisted) {
              changed = true;
            }
          }
          if (changed) {
            const syncedVt: VariantLibraryType = {
              ...existingLib,
              values:
                existingLib.kind === 'measurement'
                  ? sortMeasurementValuesNaturally(mergedVals, existingLib.unit)
                  : mergedVals.map((v, idx) => ({ ...v, order: idx + 1 })),
              updatedAt: new Date().toISOString(),
            };
            await Promise.resolve(onSaveVariantType(syncedVt)).catch(() => {});
          }
        }
      }

      await Promise.resolve(onSaveProduct(payload, !isEditing));

      // Clear local draft & calculator return flag on successful save
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(draftKey);
          if (window.sessionStorage.getItem(CALC_RETURN_STORAGE_KEY) === draftKey) {
            window.sessionStorage.removeItem(CALC_RETURN_STORAGE_KEY);
          }
        } catch {
          // Ignore storage error
        }
      }

      setIsDirty(false);
      setSavedProduct(payload);
    } finally {
      setIsSaving(false);
    }
  };

  // Save handler (Draft or Published)
  const handleSubmit = async (intent: 'draft' | 'published') => {
    const validation = validateProductForm({ form, intent, isBn });
    if (!validation.valid) {
      setErrors(validation.errors);
      focusFieldError(validation.firstErrorField, validation.firstErrorSection);
      return;
    }

    const dupMatches = findDuplicateProducts(form, products, editingProduct?.id);
    if (dupMatches.length > 0) {
      setErrors({});
      setDuplicateConfirmState({ intent, matches: dupMatches });
      return;
    }

    await performSave(intent);
  };

  // Post-save storefront URL
  const savedStorefrontUrl = useMemo(() => {
    if (!savedProduct) return '/';
    const slugOrId = encodeURIComponent(savedProduct.slug || savedProduct.id);
    if (typeof window !== 'undefined') {
      return `${window.location.origin}/?product=${slugOrId}`;
    }
    return `/?product=${slugOrId}`;
  }, [savedProduct]);

  const handleCopyProductLink = async () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(savedStorefrontUrl);
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2500);
      } catch {
        // Fallback ignored cleanly
      }
    }
  };

  // Post-save success screen
  if (savedProduct) {
    const isSavedDraft = savedProduct.publishStatus === 'draft' || savedProduct.status === 'draft';
    return (
      <div className="product-editor-surface min-h-[75vh] bg-[#FFF9EC] rounded-2xl p-4 sm:p-8 flex items-center justify-center">
        <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 text-center space-y-6">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center">
            <CheckCircle2 className="w-9 h-9" />
          </div>

          <div className="space-y-2">
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
              {isSavedDraft
                ? isBn
                  ? 'খসড়া সফলভাবে সংরক্ষিত হয়েছে'
                  : 'Draft Saved Successfully'
                : isEditing
                ? isBn
                  ? 'পণ্য সফলভাবে হালনাগাদ হয়েছে'
                  : 'Product Updated Successfully'
                : isBn
                ? 'পণ্য সফলভাবে প্রকাশিত হয়েছে'
                : 'Product Published Successfully'}
            </h2>
            <p className="text-sm font-semibold text-slate-700">
              {savedProduct.banglaName || savedProduct.name}
            </p>
            <div className="flex items-center justify-center gap-3 text-xs text-slate-500 font-medium">
              <span className="font-mono">{savedProduct.sku}</span>
              <span>·</span>
              <span className="font-bold text-slate-900">৳{fmtNum(savedProduct.price, isBn)}</span>
              <span>·</span>
              <span
                className={`px-2 py-0.5 rounded-md font-bold ${
                  isSavedDraft
                    ? 'bg-amber-50 text-amber-800'
                    : 'bg-teal-50 text-[#0F766E]'
                }`}
              >
                {isSavedDraft
                  ? isBn
                    ? 'খসড়া'
                    : 'Draft'
                  : isBn
                  ? 'প্রকাশিত'
                  : 'Published'}
              </span>
            </div>
          </div>

          <div className="space-y-2.5 pt-2">
            {/* 3 Prominent Post-Save Shortcut Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSavedProduct(null);
                  onAddAnother();
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{isBn ? 'আরেকটা পণ্য যোগ করুন' : 'Add Another'}</span>
              </button>

              {isSavedDraft ? (
                <button
                  type="button"
                  disabled
                  title={isBn ? 'খসড়া পণ্য স্টোরে দেখানো হয় না' : 'Draft products are hidden from storefront'}
                  className="w-full py-2.5 px-3 rounded-xl bg-slate-100 text-slate-400 border border-slate-200 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-not-allowed"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>{isBn ? 'পণ্যটি দেখুন' : 'View Product'}</span>
                </button>
              ) : (
                <a
                  href={savedStorefrontUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 px-3 rounded-xl bg-white hover:bg-[#FAF6EC] text-[#0F766E] border border-[#0F766E]/40 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>{isBn ? 'পণ্যটি দেখুন' : 'View Product'}</span>
                </a>
              )}

              {onViewPerformance ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = savedProduct;
                    setSavedProduct(null);
                    onViewPerformance(target);
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-[#FFF9EC] hover:bg-amber-50 text-slate-900 border border-[#F2A007]/60 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <BarChart3 className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>{isBn ? 'Performance দেখুন' : 'View Performance'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onBackToProducts}
                  className="w-full py-2.5 px-3 rounded-xl bg-white hover:bg-[#FAF6EC] text-slate-800 border border-slate-200 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  <span>{isBn ? 'পণ্য তালিকা' : 'All Products'}</span>
                </button>
              )}
            </div>

            {isSavedDraft && (
              <p className="text-[11px] font-medium text-amber-800 bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-1.5">
                {isBn
                  ? 'খসড়া পণ্য স্টোরে দেখানো হয় না — স্টোরে দেখতে চাইলে প্রকাশ করুন।'
                  : 'Draft products are hidden from the storefront until published.'}
              </p>
            )}

            {/* Secondary Utility Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={onBackToProducts}
                className="w-full py-2 px-4 rounded-xl bg-white hover:bg-[#FAF6EC] text-slate-700 border border-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {isBn ? 'পণ্য তালিকায় ফিরুন' : 'Back to Products'}
              </button>

              {!isSavedDraft ? (
                <button
                  type="button"
                  onClick={handleCopyProductLink}
                  className="w-full py-2 px-4 rounded-xl bg-white hover:bg-[#FAF6EC] text-slate-700 border border-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#0F766E]" />
                      {isBn ? 'লিংক কপি হয়েছে' : 'Link Copied'}
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                      {isBn ? 'লিংক কপি করুন' : 'Copy Link'}
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSavedProduct(null)}
                  className="w-full py-2 px-4 rounded-xl bg-white hover:bg-[#FAF6EC] text-slate-700 border border-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#0F766E]" />
                  {isBn ? 'সম্পাদনায় ফিরে যান' : 'Back to Editor'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const checklistItems: {
    key: keyof typeof checklist;
    section: 'images' | 'pricing' | 'descriptions';
    label: string;
    done: boolean;
  }[] = [
    { key: 'photo', section: 'images', label: isBn ? 'ছবি' : 'Photo', done: checklist.photo },
    { key: 'price', section: 'pricing', label: isBn ? 'দাম' : 'Price', done: checklist.price },
    {
      key: 'description',
      section: 'descriptions',
      label: isBn ? 'বর্ণনা' : 'Description',
      done: checklist.description,
    },
    { key: 'stock', section: 'pricing', label: isBn ? 'স্টক' : 'Stock', done: checklist.stock },
  ];

  const cardHighlight = (key: string) =>
    highlightedSection === key
      ? 'ring-2 ring-[#F2A007] border-[#F2A007]'
      : 'border-slate-200/90';

  return (
    <div className="product-editor-surface bg-[#FFF9EC] rounded-2xl p-3 sm:p-5 pb-24 lg:pb-8 space-y-4 sm:space-y-5 max-w-full overflow-x-clip">
      {/* Top Bar + Sticky Desktop Action Bar */}
      <div className="lg:sticky lg:top-2 z-20 bg-white rounded-2xl border border-slate-200/90 shadow-xs px-3.5 sm:px-5 py-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleBackClick}
              aria-label={isBn ? 'পণ্য তালিকায় ফিরুন' : 'Back to Products'}
              className="w-9 h-9 rounded-xl bg-[#FAF6EC] hover:bg-slate-100 text-slate-700 border border-slate-200 inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 className="text-base sm:text-xl font-extrabold text-slate-900 truncate">
                {isEditing
                  ? isBn
                    ? 'পণ্য সম্পাদনা'
                    : 'Edit Product'
                  : isBn
                  ? 'নতুন পণ্য যোগ করুন'
                  : 'Add New Product'}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isEditing && editingProduct && onDuplicateCurrent && (
              <button
                type="button"
                onClick={() => onDuplicateCurrent(editingProduct)}
                className="h-9 px-3 rounded-xl bg-white hover:bg-[#FAF6EC] text-slate-700 border border-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>{isBn ? 'কপি করে নতুন পণ্য' : 'Duplicate'}</span>
              </button>
            )}

            {/* Desktop Save Draft & Publish buttons */}
            <div className="hidden lg:flex items-center gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => handleSubmit('draft')}
                className="h-9 px-4 rounded-xl bg-white hover:bg-[#FAF6EC] text-slate-800 border border-slate-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5 text-slate-600" />
                {isBn ? 'খসড়া সংরক্ষণ করুন' : 'Save Draft'}
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => handleSubmit('published')}
                className="h-9 px-5 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {isSaving
                  ? isBn
                    ? 'সংরক্ষণ হচ্ছে...'
                    : 'Saving...'
                  : isBn
                  ? 'প্রকাশ করুন'
                  : 'Publish'}
              </button>
            </div>
          </div>
        </div>

        {/* Completion Checklist Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {checklistItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => scrollToSection(item.section)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 border transition-colors cursor-pointer ${
                  item.done
                    ? 'bg-teal-50 text-[#0F766E] border-teal-200'
                    : 'bg-amber-50/70 text-slate-700 border-amber-200/80 hover:border-[#F2A007]'
                }`}
              >
                {item.done ? (
                  <Check className="w-3.5 h-3.5 text-[#0F766E]" />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#F2A007]" />
                )}
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          {lastAutosavedAt && (
            <span className="text-[11px] font-medium text-slate-400">
              {isBn ? `অটো-সেভ: ${lastAutosavedAt}` : `Autosaved: ${lastAutosavedAt}`}
            </span>
          )}
        </div>
      </div>

      {/* Local Draft Restore Banner */}
      {pendingRestorableDraft && (
        <div className="bg-white rounded-2xl border border-[#F2A007]/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-slate-800">
            <RotateCcw className="w-4 h-4 text-[#F2A007] shrink-0" />
            <span>
              {isBn
                ? 'আগের অসংরক্ষিত খসড়া পাওয়া গেছে। এটি কি পুনরুদ্ধার করবেন?'
                : 'An unsaved local draft was found. Restore it?'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setForm(pendingRestorableDraft.state);
                setIsDirty(true);
                setPendingRestorableDraft(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold cursor-pointer"
            >
              {isBn ? 'পুনরুদ্ধার করুন' : 'Restore'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingRestorableDraft(null);
                try {
                  window.localStorage.removeItem(draftKey);
                } catch {
                  // Ignore
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
            >
              {isBn ? 'বাতিল করুন' : 'Discard'}
            </button>
          </div>
        </div>
      )}

      {/* Two-column Main Layout (2/3 Form Left, 1/3 Sticky Preview Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* LEFT COLUMN: 8 Clean Section Cards */}
        <div className="lg:col-span-8 space-y-4 sm:space-y-5 min-w-0">
          {/* 1. মূল তথ্য (Basics) */}
          <section
            ref={basicsRef}
            className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-4 transition-all ${cardHighlight('basics')}`}
          >
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Package className="w-4 h-4 text-[#0F766E]" />
              {isBn ? 'মূল তথ্য' : 'Basics'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'পণ্যের নাম (বাংলা) *' : 'Product Name (Bangla) *'}
                </label>
                <input
                  ref={banglaNameInputRef}
                  type="text"
                  value={form.banglaName}
                  onChange={(e) => handleNameChange('banglaName', e.target.value)}
                  placeholder={isBn ? 'যেমন: প্রিমিয়াম কটন পাঞ্জাবি' : 'e.g. প্রিমিয়াম কটন পাঞ্জাবি'}
                  className={`w-full h-10 px-3 text-sm rounded-xl border bg-white text-slate-900 focus:outline-none focus:border-[#0F766E] ${
                    errors.banglaName ? 'border-red-500 ring-2 ring-red-100' : 'border-slate-200'
                  }`}
                />
                {errors.banglaName && (
                  <p className="text-xs font-semibold text-red-600">{errors.banglaName}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'পণ্যের নাম (ইংরেজি — ঐচ্ছিক)' : 'Product Name (English — Optional)'}
                </label>
                <input
                  type="text"
                  value={form.englishName}
                  onChange={(e) => handleNameChange('englishName', e.target.value)}
                  placeholder="e.g. Premium Cotton Panjabi"
                  className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>

            {/* Editable Slug */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                {isBn ? 'স্লাগ (URL লিংক)' : 'Slug (URL Path)'}
              </label>
              <div className="flex items-center rounded-xl border border-slate-200 bg-[#FAF8F2] overflow-hidden focus-within:border-[#0F766E]">
                <span className="px-3 text-xs font-mono text-slate-500 shrink-0 select-none">
                  /?product=
                </span>
                <input
                  type="text"
                  value={form.slug}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      slug: e.target.value,
                      slugManuallyEdited: true,
                    }))
                  }
                  placeholder="premium-cotton-panjabi"
                  className="flex-1 h-10 px-2.5 text-sm font-mono bg-white text-slate-800 focus:outline-none min-w-0"
                />
              </div>
            </div>

            {/* Category + Inline "+ নতুন ক্যাটাগরি" + Sub-category */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-slate-700">
                    {isBn ? 'ক্যাটাগরি *' : 'Category *'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingCategory((v) => !v);
                      setNewCategoryError(null);
                    }}
                    className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    {isBn ? '+ নতুন ক্যাটাগরি' : '+ New Category'}
                  </button>
                </div>

                <select
                  ref={categorySelectRef}
                  value={form.category}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    if (nextVal === '__add_new__') {
                      setIsAddingCategory(true);
                      return;
                    }
                    updateForm((prev) => {
                      const next = {
                        ...prev,
                        category: nextVal,
                        subcategory: '',
                        subSubcategory: '',
                      };
                      if (!prev.skuManuallyEdited && !isEditing) {
                        const existingSkus = new Set(products.map((p) => (p.sku || '').toLowerCase()));
                        next.sku = generateUniqueSku(
                          nextVal || 'KX',
                          prev.englishName || prev.banglaName,
                          existingSkus
                        );
                      }
                      return next;
                    });
                    setErrors((prev) => {
                      const copy = { ...prev };
                      delete copy.category;
                      return copy;
                    });
                  }}
                  className={`w-full h-10 px-3 text-sm rounded-xl border bg-white text-slate-900 focus:outline-none focus:border-[#0F766E] cursor-pointer ${
                    errors.category ? 'border-red-500 ring-2 ring-red-100' : 'border-slate-200'
                  }`}
                >
                  <option value="">{isBn ? 'ক্যাটাগরি বেছে নিন' : 'Select category'}</option>
                  {categories.map((cat) => (
                    <option key={cat.id || cat.name} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                  {form.category &&
                    !categories.some(
                      (c) => c.name.toLowerCase() === form.category.trim().toLowerCase()
                    ) && <option value={form.category}>{form.category}</option>}
                  <option value="__add_new__">{isBn ? '+ নতুন ক্যাটাগরি যোগ করুন' : '+ Add New Category'}</option>
                </select>
                {errors.category && (
                  <p className="text-xs font-semibold text-red-600">{errors.category}</p>
                )}

                {/* Inline New Category Creator */}
                {isAddingCategory && (
                  <div className="p-2.5 rounded-xl bg-[#FAF8F2] border border-[#0F766E]/30 space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newCategoryName}
                        onChange={(e) => {
                          setNewCategoryName(e.target.value);
                          setNewCategoryError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCreateInlineCategory();
                          }
                        }}
                        placeholder={isBn ? 'নতুন ক্যাটাগরির নাম' : 'New category name'}
                        className="flex-1 h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 min-w-0"
                      />
                      <button
                        type="button"
                        onClick={handleCreateInlineCategory}
                        className="h-8 px-3 rounded-lg bg-[#0F766E] text-white text-xs font-bold shrink-0 cursor-pointer"
                      >
                        {isBn ? 'যোগ করুন' : 'Add'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsAddingCategory(false)}
                        className="h-8 w-8 rounded-lg bg-white border border-slate-200 text-slate-500 inline-flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {newCategoryError && (
                      <p className="text-[11px] font-medium text-red-600">{newCategoryError}</p>
                    )}
                  </div>
                )}
              </div>

              {/* Sub-category (shown when selected category has subcategories) */}
              {subcategoryOptions.length > 0 ? (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    {isBn ? 'সাব-ক্যাটাগরি' : 'Sub-category'}
                  </label>
                  <select
                    value={form.subcategory}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        subcategory: e.target.value,
                        subSubcategory: '',
                      }))
                    }
                    className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E] cursor-pointer"
                  >
                    <option value="">{isBn ? 'সাব-ক্যাটাগরি (ঐচ্ছিক)' : 'Sub-category (Optional)'}</option>
                    {subcategoryOptions.map((sub) => (
                      <option key={sub.name} value={sub.name}>
                        {sub.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                (() => {
                  const currentBrandTrimmed = (form.brand || '').trim();
                  const currentKey = normalizeBrandKey(currentBrandTrimmed);
                  const matchedActive = currentKey
                    ? activeBrandOptions.find((b) => normalizeBrandKey(b.name) === currentKey)
                    : undefined;
                  const matchedInactive =
                    currentKey && !matchedActive
                      ? effectiveBrands.find((b) => normalizeBrandKey(b.name) === currentKey)
                      : undefined;
                  const selectValue = matchedActive
                    ? matchedActive.name
                    : matchedInactive
                      ? matchedInactive.name
                      : currentBrandTrimmed;

                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs font-bold text-slate-700">
                          {isBn ? 'ব্র্যান্ড (ঐচ্ছিক)' : 'Brand (Optional)'}
                        </label>
                        <button
                          type="button"
                          onClick={() => setIsBrandModalOpen(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0F766E]/10 hover:bg-[#0F766E]/15 text-[#0F766E] text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{isBn ? 'নতুন ব্র্যান্ড' : 'New Brand'}</span>
                        </button>
                      </div>
                      <select
                        value={selectValue}
                        onChange={(e) => updateForm((prev) => ({ ...prev, brand: e.target.value }))}
                        className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E] cursor-pointer"
                      >
                        <option value="">{isBn ? 'ব্র্যান্ড নেই' : 'No Brand'}</option>
                        {activeBrandOptions.map((b) => (
                          <option key={b.id} value={b.name}>
                            {b.name}
                          </option>
                        ))}
                        {currentBrandTrimmed && !matchedActive && (
                          <option value={selectValue}>
                            {matchedInactive
                              ? `${matchedInactive.name} (${isBn ? 'বন্ধ' : 'Inactive'})`
                              : currentBrandTrimmed}
                          </option>
                        )}
                      </select>
                    </div>
                  );
                })()
              )}
            </div>

            {/* Child subcategory (if 3rd level exists) & Brand */}
            {subcategoryOptions.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {selectedSubObj && selectedSubObj.children.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700">
                      {isBn ? 'চাইল্ড সাব-ক্যাটাগরি' : 'Child Sub-category'}
                    </label>
                    <select
                      value={form.subSubcategory}
                      onChange={(e) =>
                        updateForm((prev) => ({ ...prev, subSubcategory: e.target.value }))
                      }
                      className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                    >
                      <option value="">{isBn ? 'নির্বাচন করুন (ঐচ্ছিক)' : 'Select (Optional)'}</option>
                      {selectedSubObj.children.map((ch) => (
                        <option key={ch} value={ch}>
                          {ch}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {(() => {
                  const currentBrandTrimmed = (form.brand || '').trim();
                  const currentKey = normalizeBrandKey(currentBrandTrimmed);
                  const matchedActive = currentKey
                    ? activeBrandOptions.find((b) => normalizeBrandKey(b.name) === currentKey)
                    : undefined;
                  const matchedInactive =
                    currentKey && !matchedActive
                      ? effectiveBrands.find((b) => normalizeBrandKey(b.name) === currentKey)
                      : undefined;
                  const selectValue = matchedActive
                    ? matchedActive.name
                    : matchedInactive
                      ? matchedInactive.name
                      : currentBrandTrimmed;

                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs font-bold text-slate-700">
                          {isBn ? 'ব্র্যান্ড (ঐচ্ছিক)' : 'Brand (Optional)'}
                        </label>
                        <button
                          type="button"
                          onClick={() => setIsBrandModalOpen(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0F766E]/10 hover:bg-[#0F766E]/15 text-[#0F766E] text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{isBn ? 'নতুন ব্র্যান্ড' : 'New Brand'}</span>
                        </button>
                      </div>
                      <select
                        value={selectValue}
                        onChange={(e) => updateForm((prev) => ({ ...prev, brand: e.target.value }))}
                        className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E] cursor-pointer"
                      >
                        <option value="">{isBn ? 'ব্র্যান্ড নেই' : 'No Brand'}</option>
                        {activeBrandOptions.map((b) => (
                          <option key={b.id} value={b.name}>
                            {b.name}
                          </option>
                        ))}
                        {currentBrandTrimmed && !matchedActive && (
                          <option value={selectValue}>
                            {matchedInactive
                              ? `${matchedInactive.name} (${isBn ? 'বন্ধ' : 'Inactive'})`
                              : currentBrandTrimmed}
                          </option>
                        )}
                      </select>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Tags (chip input) */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                {isBn ? 'ট্যাগ' : 'Tags'}
              </label>
              <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-xl border border-slate-200 bg-white focus-within:border-[#0F766E]">
                {form.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF6EC] text-slate-800 border border-slate-200 text-xs font-semibold"
                  >
                    <TagIcon className="w-3 h-3 text-[#0F766E]" />
                    <span>{tag}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  placeholder={isBn ? 'ট্যাগ লিখে Enter চাপুন...' : 'Type tag and press Enter...'}
                  className="flex-1 min-w-[140px] h-7 px-1.5 text-sm text-slate-800 focus:outline-none bg-transparent"
                />
                {tagInput.trim() && (
                  <button
                    type="button"
                    onClick={handleAddTag}
                    className="px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
                  >
                    {isBn ? 'যোগ' : 'Add'}
                  </button>
                )}
              </div>
            </div>

          </section>

          {/* 2. ছবি (Images) */}
          <section
            ref={imagesRef}
            className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-4 transition-all ${
              errors.images ? 'border-red-400 ring-2 ring-red-100' : cardHighlight('images')
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-[#0F766E]" />
                {isBn ? 'ছবি' : 'Images'}
              </h3>
              <span className="text-[11px] font-semibold text-slate-500">
                {isBn ? 'প্রস্তাবিত মাপ: ১০০০ × ১০০০ পিক্সেল (JPG/PNG/WebP)' : 'Recommended: 1000 × 1000 px (JPG/PNG/WebP)'}
              </span>
            </div>

            {/* Upload Trigger + URL Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleImageFileSelect}
                  className="hidden"
                />
                <button
                  ref={uploadPhotosBtnRef}
                  type="button"
                  disabled={isUploadingImages}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {isUploadingImages
                    ? isBn
                      ? 'ছবি প্রক্রিয়া হচ্ছে...'
                      : 'Uploading...'
                    : isBn
                    ? 'ডিভাইস থেকে ছবি আপলোড'
                    : 'Upload Photos'}
                </button>
              </div>

              <div className="sm:col-span-7 flex items-center gap-2">
                <input
                  type="url"
                  value={imageUrlInput}
                  onChange={(e) => setImageUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddImageUrl();
                    }
                  }}
                  placeholder={isBn ? 'অথবা ছবির URL লিংক বসান...' : 'Or paste image URL...'}
                  className="flex-1 h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E] min-w-0"
                />
                <button
                  type="button"
                  onClick={handleAddImageUrl}
                  className="h-10 px-3.5 rounded-xl bg-[#FAF6EC] hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-bold shrink-0 cursor-pointer"
                >
                  {isBn ? 'যোগ করুন' : 'Add'}
                </button>
              </div>
            </div>

            {imageUploadError && (
              <p className="text-xs font-medium text-red-600">{imageUploadError}</p>
            )}
            {errors.images && <p className="text-xs font-medium text-red-600">{errors.images}</p>}

            {/* Branded Empty Placeholder or Reorderable Gallery */}
            {form.images.length === 0 ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="rounded-2xl border-2 border-dashed border-slate-200 hover:border-[#0F766E]/60 bg-[#FAF8F2] p-8 text-center space-y-2 cursor-pointer transition-colors"
              >
                <div className="w-12 h-12 mx-auto rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#0F766E]">
                  <ImageIcon className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-slate-800">
                  {isBn ? 'KenaX BD — পণ্যের ছবি যোগ করুন' : 'KenaX BD — Add Product Photos'}
                </p>
                <p className="text-xs text-slate-500">
                  {isBn
                    ? 'একাধিক ছবি বেছে নিতে ক্লিক করুন। প্রথম ছবিটি মূল ছবি হিসেবে দেখাবে।'
                    : 'Click to select multiple photos. First image is used as the Main photo.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {form.images.map((imgUrl, idx) => (
                  <div
                    key={`${imgUrl.slice(0, 40)}-${idx}`}
                    draggable
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIndex !== null && dragIndex !== idx) {
                        handleMoveImage(dragIndex, idx);
                      }
                      setDragIndex(null);
                    }}
                    onDragEnd={() => setDragIndex(null)}
                    className={`rounded-xl border p-2.5 bg-[#FFFDF8] flex gap-3 items-start transition-colors ${
                      idx === 0 ? 'border-[#0F766E] ring-1 ring-[#0F766E]/25' : 'border-slate-200'
                    }`}
                  >
                    {/* Drag handle + Thumbnail */}
                    <div className="relative shrink-0">
                      <img
                        src={getOptimizedImageUrl(imgUrl)}
                        alt={form.imageAlts[imgUrl] || getDefaultDisplayName(form) || 'Product'}
                        className="w-20 h-20 rounded-lg object-cover border border-slate-200 bg-white"
                      />
                      {idx === 0 && (
                        <span className="absolute -top-1.5 -left-1.5 px-1.5 py-0.5 rounded-md bg-[#0F766E] text-white text-[10px] font-bold">
                          {isBn ? 'মূল ছবি' : 'Main'}
                        </span>
                      )}
                    </div>

                    {/* Controls + Alt Text */}
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1">
                          <span
                            title={isBn ? 'টেনে সাজান' : 'Drag to reorder'}
                            className="text-slate-400 cursor-grab active:cursor-grabbing"
                          >
                            <GripVertical className="w-4 h-4" />
                          </span>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => handleSetMainImage(idx)}
                              className="px-2 py-0.5 rounded-md bg-teal-50 hover:bg-teal-100 text-[#0F766E] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Star className="w-3 h-3" />
                              {isBn ? 'মূল ছবি' : 'Set Main'}
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveImage(idx, idx - 1)}
                            aria-label="Move up"
                            className="w-6 h-6 rounded-md bg-white border border-slate-200 text-slate-600 hover:text-slate-900 disabled:opacity-35 inline-flex items-center justify-center cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === form.images.length - 1}
                            onClick={() => handleMoveImage(idx, idx + 1)}
                            aria-label="Move down"
                            className="w-6 h-6 rounded-md bg-white border border-slate-200 text-slate-600 hover:text-slate-900 disabled:opacity-35 inline-flex items-center justify-center cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveImage(idx)}
                            aria-label="Remove image"
                            className="w-6 h-6 rounded-md bg-white border border-slate-200 text-slate-500 hover:text-red-600 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <input
                        type="text"
                        value={form.imageAlts[imgUrl] ?? ''}
                        onChange={(e) =>
                          updateForm((prev) => ({
                            ...prev,
                            imageAlts: { ...prev.imageAlts, [imgUrl]: e.target.value },
                          }))
                        }
                        placeholder={isBn ? 'ছবির Alt টেক্সট (SEO)' : 'Image Alt Text'}
                        className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 2B. ভিডিও (Product Video — Directly Under Images) */}
          <section
            ref={videoSectionRef}
            className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-4 transition-all ${
              errors.videoUrl ? 'border-red-400 ring-2 ring-red-100' : cardHighlight('video')
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Video className="w-4 h-4 text-[#0F766E]" />
                <span>{isBn ? 'ভিডিও' : 'Video'}</span>
              </h3>

              {/* Mode toggle: Upload Video vs Paste Link */}
              <div className="p-0.5 rounded-xl bg-[#FAF6EC] border border-slate-200 inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setVideoInputMode('upload')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    videoInputMode === 'upload'
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <Upload className="w-3 h-3" />
                  <span>{isBn ? 'ভিডিও আপলোড' : 'Upload Video'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVideoInputMode('link')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    videoInputMode === 'link'
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <Link2 className="w-3 h-3" />
                  <span>{isBn ? 'লিংক যোগ' : 'Paste Link'}</span>
                </button>
              </div>
            </div>

            {videoInputMode === 'upload' ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  ref={videoFileInputRef}
                  type="file"
                  accept="video/*"
                  onChange={handleProductVideoUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isUploadingVideo}
                  onClick={() => videoFileInputRef.current?.click()}
                  className="h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {isUploadingVideo
                    ? isBn
                      ? 'ভিডিও আপলোড হচ্ছে...'
                      : 'Uploading Video...'
                    : isBn
                    ? 'ডিভাইস থেকে ভিডিও আপলোড'
                    : 'Upload Video from Device'}
                </button>
                <span className="text-[11px] font-medium text-slate-500">
                  {isBn ? 'সর্বোচ্চ ২৫ মেগাবাইট (MP4 / WebM / MOV)' : 'Max 25MB (MP4 / WebM / MOV)'}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <input
                  ref={videoUrlInputRef}
                  type="url"
                  value={videoLinkInput}
                  onChange={(e) => {
                    setVideoLinkInput(e.target.value);
                    setVideoUploadError(null);
                    if (errors.videoUrl) {
                      setErrors((prev) => {
                        const copy = { ...prev };
                        delete copy.videoUrl;
                        return copy;
                      });
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleApplyVideoLink();
                    }
                  }}
                  placeholder="https://www.youtube.com/watch?v=... বা সরাসরি ভিডিও লিংক"
                  className={`flex-1 h-10 px-3 text-sm rounded-xl border bg-white text-slate-900 focus:outline-none focus:border-[#0F766E] min-w-0 ${
                    errors.videoUrl ? 'border-red-500 ring-2 ring-red-100' : 'border-slate-200'
                  }`}
                />
                <button
                  type="button"
                  onClick={handleApplyVideoLink}
                  className="h-10 px-3.5 rounded-xl bg-[#FAF6EC] hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-bold shrink-0 cursor-pointer"
                >
                  {isBn ? 'যোগ করুন' : 'Add'}
                </button>
              </div>
            )}

            {(videoUploadError || errors.videoUrl) && (
              <p className="text-xs font-semibold text-red-600">
                {videoUploadError || errors.videoUrl}
              </p>
            )}

            {/* Video Empty Placeholder OR Active Video Preview */}
            {!form.videoUrl.trim() ? (
              <div
                onClick={() =>
                  videoInputMode === 'upload'
                    ? videoFileInputRef.current?.click()
                    : videoUrlInputRef.current?.focus()
                }
                className="rounded-2xl border-2 border-dashed border-slate-200 hover:border-[#0F766E]/60 bg-[#FAF8F2] p-7 text-center space-y-2 cursor-pointer transition-colors"
              >
                <div className="w-12 h-12 mx-auto rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#0F766E]">
                  <Video className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-slate-800">
                  {isBn ? 'KenaX BD — পণ্যের ভিডিও যোগ করুন' : 'KenaX BD — Add Product Video'}
                </p>
                <p className="text-xs text-slate-500">
                  {videoInputMode === 'upload'
                    ? isBn
                      ? 'ডিভাইস থেকে ভিডিও আপলোড করতে ক্লিক করুন'
                      : 'Click to upload a video file from your device'
                    : isBn
                    ? 'YouTube বা সরাসরি ভিডিও লিংক বসিয়ে “যোগ করুন” চাপুন'
                    : 'Paste a YouTube or direct video link above and click Add'}
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-[#FFFDF8] p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 ${
                      form.videoSourceType === 'upload' ||
                      form.videoUrl.startsWith('media://productVideoMedia/') ||
                      form.videoUrl.startsWith('data:video')
                        ? 'bg-teal-50 text-[#0F766E] border border-teal-200'
                        : 'bg-amber-50 text-amber-900 border border-[#F2A007]/50'
                    }`}
                  >
                    {form.videoSourceType === 'upload' ||
                    form.videoUrl.startsWith('media://productVideoMedia/') ||
                    form.videoUrl.startsWith('data:video') ? (
                      <>
                        <Upload className="w-3 h-3" />
                        <span>{isBn ? 'আপলোড করা ভিডিও' : 'Uploaded Video'}</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3 h-3" />
                        <span>{isBn ? 'লিংক ভিডিও' : 'Video Link'}</span>
                      </>
                    )}
                  </span>

                  <button
                    type="button"
                    onClick={handleRemoveProductVideo}
                    className="h-8 px-2.5 rounded-lg bg-white hover:bg-red-50 text-red-600 border border-slate-200 hover:border-red-200 text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isBn ? 'ভিডিও সরান' : 'Remove Video'}</span>
                  </button>
                </div>

                <div className="rounded-xl overflow-hidden bg-black aspect-video border border-slate-200">
                  <ProductVideoPlayer
                    videoUrl={form.videoUrl}
                    title={getDefaultDisplayName(form) || 'Product Video'}
                    autoPlay={false}
                    useNativeControls
                    loop={false}
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
            )}
          </section>

          {/* 3. দাম ও স্টক (Price & Stock) */}
          <section
            ref={pricingRef}
            className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-4 transition-all ${cardHighlight('pricing')}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <span className="w-5 h-5 rounded-md bg-[#0F766E]/10 text-[#0F766E] text-xs font-black inline-flex items-center justify-center">
                  ৳
                </span>
                {isBn ? 'দাম ও স্টক' : 'Price & Stock'}
              </h3>

              {onOpenPriceCalculator && (
                <button
                  type="button"
                  onClick={handleOpenPriceCalculatorClick}
                  className="h-8 px-3 rounded-xl bg-[#FFF9EC] hover:bg-amber-50 text-slate-800 border border-[#F2A007]/60 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Calculator className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                  <span>{isBn ? 'প্রাইস ক্যালকুলেটর' : 'Price Calculator'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {/* Regular selling price */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'বিক্রয় মূল্য (৳) *' : 'Selling Price (৳) *'}
                </label>
                <input
                  ref={priceInputRef}
                  type="number"
                  min={0}
                  step="any"
                  value={form.price}
                  onChange={(e) => {
                    updateForm((prev) => ({ ...prev, price: e.target.value }));
                    if (errors.price || errors.originalPrice) {
                      setErrors((prev) => {
                        const copy = { ...prev };
                        delete copy.price;
                        delete copy.originalPrice;
                        return copy;
                      });
                    }
                  }}
                  placeholder="0"
                  className={`w-full h-10 px-3 text-sm font-bold rounded-xl border bg-white text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E] ${
                    errors.price ? 'border-red-500 ring-2 ring-red-100' : 'border-slate-200'
                  }`}
                />
                {errors.price && <p className="text-xs font-semibold text-red-600">{errors.price}</p>}
              </div>

              {/* Old / Compare price */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <label className="block text-xs font-bold text-slate-700">
                    {isBn ? 'পূর্বের মূল্য (৳ — ঐচ্ছিক)' : 'Old Price (৳ — Optional)'}
                  </label>
                  {hasDiscount && (
                    <span className="px-1.5 py-0.5 rounded bg-[#F2A007]/20 text-slate-900 text-[10px] font-extrabold tabular-nums">
                      -{isBn ? toBn(discountPct) : discountPct}%
                    </span>
                  )}
                </div>
                <input
                  ref={originalPriceInputRef}
                  type="number"
                  min={0}
                  step="any"
                  value={form.originalPrice}
                  onChange={(e) => {
                    updateForm((prev) => ({ ...prev, originalPrice: e.target.value }));
                    if (errors.originalPrice) {
                      setErrors((prev) => {
                        const copy = { ...prev };
                        delete copy.originalPrice;
                        return copy;
                      });
                    }
                  }}
                  placeholder={isBn ? 'ছাড় দেখাতে বেশি দাম দিন' : 'Higher compare price'}
                  className={`w-full h-10 px-3 text-sm rounded-xl border bg-white text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E] ${
                    errors.originalPrice ? 'border-red-500 ring-2 ring-red-100' : 'border-slate-200'
                  }`}
                />
                {errors.originalPrice && (
                  <p className="text-xs font-semibold text-red-600">{errors.originalPrice}</p>
                )}
              </div>

              {/* Cost price — Staff-only (Super Admin) */}
              {canManageCostPrice && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 flex items-center gap-1">
                    <Lock className="w-3 h-3 text-slate-400" />
                    {isBn ? 'ক্রয় মূল্য (৳ — শুধু স্টাফ)' : 'Cost Price (৳ — Staff Only)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={form.costPrice}
                    onChange={(e) => updateForm((prev) => ({ ...prev, costPrice: e.target.value }))}
                    placeholder="0"
                    className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              )}
            </div>

            {/* Live Profit Preview (Super Admin / Staff-only) */}
            {hasProfitPreview && (
              <div
                className={`rounded-xl px-4 py-3 border flex flex-wrap items-center justify-between gap-3 ${
                  isSellingBelowCost
                    ? 'bg-red-50/70 border-red-200 text-red-800'
                    : 'bg-[#FAF8F2] border-slate-200 text-slate-800'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-bold">
                  {isSellingBelowCost ? (
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0" />
                  )}
                  <span>
                    {isSellingBelowCost
                      ? isBn
                        ? 'সতর্কতা: বিক্রয় মূল্য ক্রয় মূল্যের চেয়ে কম!'
                        : 'Warning: Selling price is below cost price!'
                      : isBn
                      ? 'প্রতি ইউনিট আনুমানিক লাভ (স্টাফ-অনলি)'
                      : 'Estimated Profit per Unit (Staff Only)'}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-sm font-extrabold tabular-nums">
                  <span className={isSellingBelowCost ? 'text-red-700' : 'text-[#0F766E]'}>
                    {unitProfit < 0 ? '-' : '+'}৳{fmtNum(Math.abs(unitProfit), isBn)}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-xs font-bold ${
                      isSellingBelowCost
                        ? 'bg-red-100 text-red-700'
                        : 'bg-teal-50 text-[#0F766E]'
                    }`}
                  >
                    {isBn ? toBn(profitMarginPct) : profitMarginPct}%
                  </span>
                </div>
              </div>
            )}

            {/* SKU + Stock + Threshold + Unit */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-1">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">SKU</label>
                <input
                  type="text"
                  value={form.sku}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      sku: e.target.value,
                      skuManuallyEdited: true,
                    }))
                  }
                  placeholder="KX-1001"
                  className={`w-full h-10 px-3 text-sm font-mono rounded-xl border bg-white text-slate-900 focus:outline-none focus:border-[#0F766E] ${
                    duplicateSkuMatch ? 'border-[#F2A007]' : 'border-slate-200'
                  }`}
                />
                {duplicateSkuMatch && (
                  <p className="text-[11px] font-semibold text-amber-800 flex items-start gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#F2A007] shrink-0 mt-0.5" />
                    <span>
                      {isBn
                        ? `এই SKU আগেই "${duplicateSkuMatch.banglaName || duplicateSkuMatch.name}" পণ্যে ব্যবহৃত।`
                        : `SKU already used by "${duplicateSkuMatch.name}".`}
                    </span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                {(() => {
                  const hasVariantRows = form.variants.length > 0;
                  const computedStockVal = hasVariantRows
                    ? form.variants.reduce(
                        (sum, r) => sum + Math.max(0, Math.round(Number(r.stock) || 0)),
                        0
                      )
                    : Math.max(0, Math.round(Number(form.stock) || 0));
                  const isPlaceholder999 = !form.isPreOrder && computedStockVal === 999;
                  return (
                    <>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label className="block text-xs font-bold text-slate-700">
                          {isBn ? 'স্টকের পরিমাণ *' : 'Stock Quantity *'}
                        </label>
                        {isPlaceholder999 && (
                          <span className="inline-flex items-center rounded-md border border-[#F2A007]/60 bg-[#FEF7E6] px-2 py-0.5 text-[10px] font-bold text-amber-950 whitespace-nowrap">
                            স্টক যাচাই প্রয়োজন
                          </span>
                        )}
                      </div>
                      <input
                        ref={stockInputRef}
                        type="number"
                        min={0}
                        readOnly={hasVariantRows}
                        value={hasVariantRows ? String(computedStockVal) : form.stock}
                        onChange={(e) => {
                          if (hasVariantRows) return;
                          updateForm((prev) => ({ ...prev, stock: e.target.value }));
                          if (errors.stock) {
                            setErrors((prev) => {
                              const copy = { ...prev };
                              delete copy.stock;
                              return copy;
                            });
                          }
                        }}
                        className={`w-full h-10 px-3 text-sm font-bold rounded-xl border tabular-nums focus:outline-none focus:border-[#0F766E] ${
                          hasVariantRows
                            ? 'bg-slate-50 text-slate-700 cursor-not-allowed'
                            : 'bg-white text-slate-900'
                        } ${
                          errors.stock ? 'border-red-500 ring-2 ring-red-100' : 'border-slate-200'
                        }`}
                      />
                      {errors.stock && <p className="text-xs font-semibold text-red-600">{errors.stock}</p>}
                    </>
                  );
                })()}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'কম স্টক সতর্কতা' : 'Low-Stock Alert'}
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.lowStockThreshold}
                  onChange={(e) =>
                    updateForm((prev) => ({ ...prev, lowStockThreshold: e.target.value }))
                  }
                  className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'ইউনিট' : 'Unit'}
                </label>
                <select
                  value={form.unit}
                  onChange={(e) => updateForm((prev) => ({ ...prev, unit: e.target.value }))}
                  className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E] cursor-pointer"
                >
                  {PRODUCT_UNITS.map((u) => (
                    <option key={u.value} value={u.value}>
                      {isBn ? u.bn : `${u.bn} (${u.en})`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* 4. ভ্যারিয়েশন (Variations — Library-driven picker + flat list) */}
          <section className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden">
            <button
              type="button"
              onClick={() => setVariationsOpen((v) => !v)}
              className="w-full px-4 sm:px-5 py-4 flex items-center justify-between gap-2 text-left hover:bg-[#FFFDF8] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-base font-extrabold text-slate-900">
                  {isBn ? 'ভ্যারিয়েশন' : 'Variations'}
                </h3>
                {form.variants.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-teal-50 text-[#0F766E] text-xs font-bold tabular-nums">
                    {isBn ? toBn(form.variants.length) : form.variants.length}
                  </span>
                )}
              </div>
              {variationsOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" />
              )}
            </button>

            {variationsOpen && (
              <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-slate-100 space-y-4">
                {/* Step 1: Pick Variant Types */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700">
                      {isBn ? 'ভ্যারিয়েন্ট টাইপ বাছাই করুন' : 'Select Variant Types'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCreatingInlineType((v) => !v);
                        setInlineNewTypeErr(null);
                      }}
                      className="text-xs font-bold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isBn ? 'নতুন টাইপ' : 'New Type'}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {availableVariantTypesForEditor.map((vt) => {
                      const isPicked = form.selectedTypeIds.includes(vt.id);
                      return (
                        <button
                          key={vt.id}
                          type="button"
                          onClick={() => handleToggleTypeSelection(vt.id)}
                          className={`h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                            isPicked
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-[#FAF8F2] text-slate-800 border-slate-200 hover:border-[#0F766E]/60'
                          }`}
                        >
                          {isPicked && <Check className="w-3.5 h-3.5" />}
                          <span>{vt.name}</span>
                          {!vt.isActive && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 text-[10px] font-bold">
                              OFF
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Inline "+ নতুন টাইপ" */}
                  {isCreatingInlineType && (
                    <div className="p-3 rounded-xl bg-[#FAF8F2] border border-[#0F766E]/30 space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={inlineNewTypeName}
                          onChange={(e) => {
                            setInlineNewTypeName(e.target.value);
                            setInlineNewTypeErr(null);
                          }}
                          placeholder={isBn ? 'টাইপের নাম (যেমন: ফ্লেভার)' : 'Type name'}
                          className="sm:col-span-5 h-9 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900"
                        />
                        <select
                          value={inlineNewTypeKind}
                          onChange={(e) =>
                            setInlineNewTypeKind(e.target.value as VariantTypeKind)
                          }
                          className="sm:col-span-3 h-9 px-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-800"
                        >
                          <option value="text">{isBn ? 'টেক্সট' : 'Text'}</option>
                          <option value="color">{isBn ? 'রং' : 'Colour'}</option>
                          <option value="measurement">{isBn ? 'পরিমাপ' : 'Measure'}</option>
                        </select>
                        {inlineNewTypeKind === 'measurement' && (
                          <select
                            value={inlineNewTypeUnit}
                            onChange={(e) => setInlineNewTypeUnit(e.target.value)}
                            className="sm:col-span-2 h-9 px-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-800"
                          >
                            {MEASUREMENT_UNITS.map((u) => (
                              <option key={u.value} value={u.value}>
                                {u.value}
                              </option>
                            ))}
                          </select>
                        )}
                        <div className="sm:col-span-2 flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={handleInlineCreateType}
                            className="h-9 px-3 rounded-lg bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
                          >
                            {isBn ? 'যোগ' : 'Add'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsCreatingInlineType(false)}
                            className="h-9 w-9 rounded-lg bg-white border border-slate-200 text-slate-500 inline-flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {inlineNewTypeErr && (
                        <p className="text-[11px] font-semibold text-red-600">
                          {inlineNewTypeErr}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Step 2: Pick Value Chips per Ticked Type */}
                {form.selectedTypeIds.length > 0 && (
                  <div className="space-y-3">
                    {form.selectedTypeIds.map((typeId) => {
                      const vt = availableVariantTypesForEditor.find((t) => t.id === typeId);
                      if (!vt) return null;
                      const pickedValues = form.selectedValuesByTypeId[typeId] || [];

                      // Merge library values with any product-attached custom values
                      const existingAxis = form.variationAxes.find((a) => a.typeId === typeId);
                      const mergedChips: Array<{ display: string; hex?: string }> = [];
                      const seenChip = new Set<string>();
                      vt.values.forEach((lv) => {
                        const display = formatVariantValueDisplay(lv, vt.unit, vt.kind);
                        if (!display) return;
                        const k = display.toLowerCase();
                        if (!seenChip.has(k)) {
                          seenChip.add(k);
                          mergedChips.push({
                            display,
                            hex:
                              vt.kind === 'color'
                                ? resolveVariantColorHex(lv.label, lv.colorHex)
                                : undefined,
                          });
                        }
                      });
                      existingAxis?.values.forEach((pv) => {
                        const display = formatVariantValueDisplay(pv, vt.unit, vt.kind);
                        if (!display) return;
                        const k = display.toLowerCase();
                        if (!seenChip.has(k)) {
                          seenChip.add(k);
                          mergedChips.push({
                            display,
                            hex:
                              vt.kind === 'color'
                                ? resolveVariantColorHex(pv.label, pv.colorHex)
                                : undefined,
                          });
                        }
                      });

                      const isInlineOpen = openInlineAddForType === vt.id;
                      const valErr = inlineValErrByType[vt.id];

                      return (
                        <div
                          key={vt.id}
                          className="p-3 rounded-xl bg-[#FAF8F2] border border-slate-200/80 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-slate-800">
                              {vt.name}
                              {vt.kind === 'measurement' && vt.unit ? ` (${vt.unit})` : ''}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setOpenInlineAddForType(isInlineOpen ? null : vt.id)
                              }
                              className="text-xs font-bold text-[#0F766E] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{isBn ? 'নতুন' : 'New'}</span>
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {mergedChips.map((chip) => {
                              const selected = pickedValues.some(
                                (p) => p.toLowerCase() === chip.display.toLowerCase()
                              );
                              return (
                                <button
                                  key={chip.display}
                                  type="button"
                                  onClick={() => handleToggleAxisValue(vt.id, chip.display)}
                                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-teal-50 text-[#0F766E] border-[#0F766E]'
                                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  {chip.hex && (
                                    <span
                                      className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                                      style={{ backgroundColor: chip.hex }}
                                    />
                                  )}
                                  <span>{chip.display}</span>
                                </button>
                              );
                            })}
                          </div>

                          {isInlineOpen && (
                            <div className="pt-1 space-y-1">
                              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                                {vt.kind === 'color' && (
                                  <input
                                    type="color"
                                    value={inlineValColorByType[vt.id] || '#0F766E'}
                                    onChange={(e) =>
                                      setInlineValColorByType((prev) => ({
                                        ...prev,
                                        [vt.id]: e.target.value,
                                      }))
                                    }
                                    className="w-8 h-8 p-0.5 rounded-lg border border-slate-200 bg-white cursor-pointer shrink-0"
                                  />
                                )}
                                <input
                                  type="text"
                                  value={inlineValInputByType[vt.id] || ''}
                                  onChange={(e) => {
                                    setInlineValInputByType((prev) => ({
                                      ...prev,
                                      [vt.id]: e.target.value,
                                    }));
                                    if (inlineValErrByType[vt.id]) {
                                      setInlineValErrByType((prev) => {
                                        const c = { ...prev };
                                        delete c[vt.id];
                                        return c;
                                      });
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleInlineAddLibraryValue(vt);
                                    }
                                  }}
                                  placeholder={
                                    vt.kind === 'measurement'
                                      ? isBn
                                        ? 'যেমন: 750'
                                        : 'e.g. 750'
                                      : isBn
                                      ? 'নতুন মান লিখুন'
                                      : 'New value'
                                  }
                                  className="flex-1 min-w-0 h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900"
                                />
                                {vt.kind === 'measurement' && (
                                  <select
                                    value={inlineValUnitByType[vt.id] || vt.unit || 'গ্রাম'}
                                    onChange={(e) =>
                                      setInlineValUnitByType((prev) => ({
                                        ...prev,
                                        [vt.id]: e.target.value,
                                      }))
                                    }
                                    className="h-8 px-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-800 shrink-0"
                                  >
                                    {MEASUREMENT_UNITS.map((u) => (
                                      <option key={u.value} value={u.value}>
                                        {u.value}
                                      </option>
                                    ))}
                                  </select>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleInlineAddLibraryValue(vt)}
                                  className="h-8 px-3 rounded-lg bg-[#0F766E] text-white text-xs font-bold shrink-0 cursor-pointer"
                                >
                                  {isBn ? 'যোগ' : 'Add'}
                                </button>
                              </div>
                              {valErr && (
                                <p className="text-[11px] font-semibold text-red-600">{valErr}</p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Step 3: Simple Flat Combination List (Label, Optional Price, Stock, Delete) */}
                {form.variants.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="text-xs font-bold text-slate-700">
                      {isBn
                        ? `ভ্যারিয়েন্ট তালিকা (${toBn(form.variants.length)}টি)`
                        : `Generated Variants (${form.variants.length})`}
                    </div>
                    <div className="space-y-2">
                      {form.variants.map((row) => (
                        <div
                          key={row.id}
                          className="grid grid-cols-12 gap-2 p-2.5 rounded-xl bg-[#FAF8F2] border border-slate-200/80 items-end"
                        >
                          <div className="col-span-12 sm:col-span-5 flex items-center gap-2 min-w-0 sm:pb-2">
                            <span className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                              {row.label}
                            </span>
                          </div>
                          <div className="col-span-6 sm:col-span-3 space-y-1">
                            <label className="block text-[11px] font-bold text-slate-600">
                              {isBn ? 'বিক্রয় মূল্য (৳)' : 'Selling Price (৳)'}
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={row.priceOverride}
                              onChange={(e) =>
                                handleUpdateVariantRow(row.id, 'priceOverride', e.target.value)
                              }
                              placeholder={form.price || (isBn ? 'মূল দাম' : 'Base')}
                              className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E]"
                            />
                          </div>
                          <div className="col-span-4 sm:col-span-3 space-y-1">
                            <label className="block text-[11px] font-bold text-slate-600">
                              {isBn ? 'স্টক' : 'Stock'}
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={row.stock}
                              onChange={(e) =>
                                handleUpdateVariantRow(row.id, 'stock', e.target.value)
                              }
                              className="w-full h-9 px-2.5 text-xs font-bold rounded-lg border border-slate-200 bg-white text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E]"
                            />
                          </div>
                          <div className="col-span-2 sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleRemoveVariantRow(row.id)}
                              aria-label="Remove variant"
                              className="h-9 w-9 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-red-600 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 5. বর্ণনা (Descriptions — Rich Text Editors) */}
          <section
            ref={descriptionsRef}
            className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-5 transition-all ${cardHighlight('descriptions')}`}
          >
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#0F766E]" />
              {isBn ? 'বর্ণনা' : 'Descriptions'}
            </h3>

            {/* Short Description with Rich Text Editor + Word/Char count */}
            <RichTextEditor
              id="product-short-description"
              label={isBn ? 'সংক্ষিপ্ত বর্ণনা' : 'Short Description'}
              value={form.shortDescriptionHtml}
              onChange={(html) =>
                updateForm((prev) => ({
                  ...prev,
                  shortDescriptionHtml: html,
                  shortDescriptionTouched: true,
                }))
              }
              placeholder={
                isBn
                  ? 'পণ্যের মূল বৈশিষ্ট্য সংক্ষেপে লিখুন...'
                  : 'Write a brief summary of key highlights...'
              }
              minHeight={110}
              isBn={isBn}
              showWordCharCount
              recommendedCharRange={[80, 200]}
            />

            {/* Full Description with Rich Text Editor + Media Insert */}
            <div ref={fullDescWrapperRef}>
              <RichTextEditor
                id="product-full-description"
                label={isBn ? 'বিস্তারিত বর্ণনা *' : 'Full Description *'}
                value={form.descriptionHtml}
                onChange={(html) => {
                  updateForm((prev) => ({
                    ...prev,
                    descriptionHtml: html,
                    descriptionTouched: true,
                  }));
                  if (errors.description) {
                    setErrors((prev) => {
                      const copy = { ...prev };
                      delete copy.description;
                      return copy;
                    });
                  }
                }}
                placeholder={
                  isBn
                    ? 'পণ্যের বিস্তারিত বিবরণ, মাপের টেবিল, ব্যবহারবিধি ও ওয়ারেন্টি তথ্য লিখুন...'
                    : 'Write full product details, size chart table, usage & warranty...'
                }
                minHeight={220}
                isBn={isBn}
                error={errors.description}
                allowMediaInsert
              />
            </div>
          </section>

          {/* 6. ডেলিভারি অতিরিক্ত (Delivery Extras) */}
          <section className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#0F766E]" />
              {isBn ? 'ডেলিভারি অতিরিক্ত' : 'Delivery Extras'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'ওজন (কেজি — ঐচ্ছিক)' : 'Weight (kg — Optional)'}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.05"
                  value={form.weightKg}
                  onChange={(e) => updateForm((prev) => ({ ...prev, weightKg: e.target.value }))}
                  placeholder="0.5"
                  className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FAF8F2] border border-slate-200 cursor-pointer select-none">
                <span className="text-sm font-bold text-slate-800">
                  {isBn ? 'ফ্রি ডেলিভারি' : 'Free Delivery'}
                </span>
                <input
                  type="checkbox"
                  checked={form.freeDelivery}
                  onChange={(e) =>
                    updateForm((prev) => ({ ...prev, freeDelivery: e.target.checked }))
                  }
                  className="w-5 h-5 accent-[#0F766E] rounded cursor-pointer"
                />
              </label>
            </div>
          </section>

          {/* 7. সাপ্লায়ার ও সোর্স লিংক (Admin/Staff Only — Optional) */}
          {canManageSupplier && (
            <section
              ref={supplierSectionRef}
              className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-4 transition-all ${cardHighlight('supplier')}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#0F766E]" />
                  <span>{isBn ? 'সাপ্লায়ার ও সোর্স লিংক' : 'Supplier & Source Link'}</span>
                  <span className="text-xs font-semibold text-slate-500">
                    ({isBn ? 'ঐচ্ছিক · শুধু অ্যাডমিন' : 'Optional · Admin Only'})
                  </span>
                </h3>

                {selectedSupplierOption &&
                  allUnifiedSupplierOptions.some((o) => o.id === selectedSupplierOption.id) &&
                  onOpenSupplier && (
                    <button
                      type="button"
                      onClick={() => onOpenSupplier(selectedSupplierOption.id)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
                    >
                      <span>{isBn ? 'সাপ্লায়ার পেজে দেখুন' : 'View in Suppliers'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                {/* (ক) সাপ্লায়ার (Searchable Dropdown, Optional) */}
                <div ref={supplierDropdownRef} className="space-y-1.5 relative">
                  <label className="block text-xs font-bold text-slate-700">
                    {isBn ? 'সাপ্লায়ার' : 'Supplier'}
                  </label>
                  <div className="relative flex items-center">
                    <button
                      type="button"
                      onClick={() => setSupplierDropdownOpen((prev) => !prev)}
                      className="w-full min-h-[42px] px-3 py-2 text-left text-sm rounded-xl border border-slate-200 bg-white text-slate-900 hover:border-[#0F766E] focus:outline-none focus:border-[#0F766E] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="min-w-0 flex items-center gap-2 truncate">
                        {selectedSupplierOption ? (
                          <>
                            <span className="font-bold text-slate-900 truncate">
                              {selectedSupplierOption.name}
                            </span>
                            <span className="text-[11px] font-semibold text-[#0F766E] shrink-0">
                              ({selectedSupplierOption.typeLabelBn})
                            </span>
                          </>
                        ) : (
                          <span className="text-slate-400">
                            {isBn ? 'সাপ্লায়ার বাছাই করুন (ঐচ্ছিক)' : 'Select supplier (optional)'}
                          </span>
                        )}
                      </span>
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>

                    {form.supplierId && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateForm((prev) => ({ ...prev, supplierId: '' }));
                          setSupplierDropdownOpen(false);
                        }}
                        aria-label={isBn ? 'সাপ্লায়ার সরান' : 'Clear supplier'}
                        title={isBn ? 'সাপ্লায়ার সরান' : 'Clear supplier'}
                        className="absolute right-8 p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {supplierDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
                      <div className="p-2 border-b border-slate-100 bg-[#FFF9EC]/60">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={supplierSearchQuery}
                            onChange={(e) => setSupplierSearchQuery(e.target.value)}
                            placeholder={isBn ? 'সাপ্লায়ারের নাম বা ধরন খুঁজুন...' : 'Search supplier...'}
                            autoFocus
                            className="w-full h-9 pl-8 pr-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                          />
                        </div>
                      </div>

                      <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                        <button
                          type="button"
                          onClick={() => {
                            updateForm((prev) => ({ ...prev, supplierId: '' }));
                            setSupplierDropdownOpen(false);
                            setSupplierSearchQuery('');
                          }}
                          className={`w-full px-3 py-2.5 text-left text-xs font-semibold flex items-center justify-between gap-2 hover:bg-[#FFF9EC] cursor-pointer ${
                            !form.supplierId ? 'bg-teal-50/70 text-[#0F766E]' : 'text-slate-600'
                          }`}
                        >
                          <span>{isBn ? 'সাপ্লায়ার নেই / সাফ করুন' : 'No supplier (Clear)'}</span>
                          {!form.supplierId && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>

                        {selectableSupplierOptions.length === 0 ? (
                          <div className="px-3 py-4 text-center text-xs text-slate-500">
                            {isBn
                              ? 'কোনো সাপ্লায়ার পাওয়া যায়নি — Suppliers ট্যাব থেকে যোগ করুন।'
                              : 'No suppliers found — add one from the Suppliers tab.'}
                          </div>
                        ) : (
                          selectableSupplierOptions.map((opt) => {
                            const isSelected = form.supplierId === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  updateForm((prev) => ({ ...prev, supplierId: opt.id }));
                                  setSupplierDropdownOpen(false);
                                  setSupplierSearchQuery('');
                                }}
                                className={`w-full px-3 py-2.5 text-left text-xs flex items-center justify-between gap-2 hover:bg-[#FFF9EC] cursor-pointer ${
                                  isSelected ? 'bg-teal-50 text-[#0F766E] font-bold' : 'text-slate-800'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="font-bold truncate">
                                    {opt.name}
                                    {opt.isInactive
                                      ? isBn
                                        ? ' (নিষ্ক্রিয়)'
                                        : ' (Inactive)'
                                      : ''}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {opt.typeLabelBn}
                                    {opt.phone ? ` · ${opt.phone}` : ''}
                                  </div>
                                </div>
                                {isSelected && <Check className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* (খ) সাপ্লায়ারের প্রোডাক্ট লিংক (Optional URL + খুলুন button) */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    {isBn ? 'সাপ্লায়ারের প্রোডাক্ট লিংক' : 'Supplier Product Link'}
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={supplierProductUrlInputRef}
                        type="url"
                        value={form.supplierProductUrl}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          updateForm((prev) => ({ ...prev, supplierProductUrl: nextVal }));
                          if (errors.supplierProductUrl) {
                            setErrors((prev) => {
                              const copy = { ...prev };
                              delete copy.supplierProductUrl;
                              return copy;
                            });
                          }
                        }}
                        placeholder="https://supplier.com/product/..."
                        className={`w-full min-h-[42px] pl-8 pr-3 text-sm rounded-xl border bg-white text-slate-900 focus:outline-none ${
                          errors.supplierProductUrl
                            ? 'border-rose-400 focus:border-rose-500'
                            : 'border-slate-200 focus:border-[#0F766E]'
                        }`}
                      />
                    </div>

                    {safeSupplierProductHref && (
                      <a
                        href={safeSupplierProductHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
                      >
                        <span>{isBn ? 'খুলুন' : 'Open'}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    )}
                  </div>
                  {errors.supplierProductUrl && (
                    <p className="text-xs font-semibold text-rose-600">{errors.supplierProductUrl}</p>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* 8. প্রকাশনা (Publishing) */}
          <section className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0F766E]" />
              {isBn ? 'প্রকাশনা' : 'Publishing'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Draft / Published segmented toggle */}
              <div className="p-1 rounded-xl bg-[#FAF6EC] border border-slate-200 grid grid-cols-2">
                <button
                  type="button"
                  onClick={() => updateForm((prev) => ({ ...prev, publishStatus: 'draft' }))}
                  className={`py-2 px-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    form.publishStatus === 'draft'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isBn ? 'খসড়া' : 'Draft'}
                </button>
                <button
                  type="button"
                  onClick={() => updateForm((prev) => ({ ...prev, publishStatus: 'published' }))}
                  className={`py-2 px-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    form.publishStatus === 'published'
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isBn ? 'প্রকাশিত' : 'Published'}
                </button>
              </div>

              {/* Featured toggle */}
              <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FAF8F2] border border-slate-200 cursor-pointer select-none">
                <span className="text-xs font-bold text-slate-800">
                  {isBn ? 'ফিচার্ড পণ্য' : 'Featured'}
                </span>
                <input
                  type="checkbox"
                  checked={form.isFeatured}
                  onChange={(e) =>
                    updateForm((prev) => ({ ...prev, isFeatured: e.target.checked }))
                  }
                  className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                />
              </label>

              {/* Pre-order switch */}
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FAF8F2] border border-slate-200 select-none">
                <span className="text-xs font-bold text-slate-800">
                  {isBn ? 'প্রি অর্ডার' : 'Pre-order'}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.isPreOrder}
                  data-testid="product-preorder-switch"
                  onClick={() =>
                    updateForm((prev) => ({ ...prev, isPreOrder: !prev.isPreOrder }))
                  }
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    form.isPreOrder ? 'bg-[#0F766E]' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                      form.isPreOrder ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>

            {form.isPreOrder && (
              <div className="space-y-1.5 max-w-xs">
                <label className="block text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#0F766E]" />
                  {isBn ? 'সম্ভাব্য প্রাপ্যতার তারিখ' : 'Expected Availability Date'}
                </label>
                <input
                  type="date"
                  value={form.preOrderDate}
                  onChange={(e) =>
                    updateForm((prev) => ({ ...prev, preOrderDate: e.target.value }))
                  }
                  className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            )}
          </section>

          {/* 8. SEO (COLLAPSED by default) */}
          <section className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden">
            <button
              type="button"
              onClick={() => setSeoOpen((v) => !v)}
              className="w-full px-4 sm:px-5 py-4 flex items-center justify-between gap-2 text-left hover:bg-[#FFFDF8] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-base font-extrabold text-slate-900">SEO</h3>
              </div>
              {seoOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" />
              )}
            </button>

            {seoOpen && (
              <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-slate-100 space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label className="font-bold text-slate-700">
                      {isBn ? 'SEO শিরোনাম' : 'SEO Title'}
                    </label>
                    <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                      {effectiveSeoTitle.length}/60
                    </span>
                  </div>
                  <input
                    type="text"
                    value={effectiveSeoTitle}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        seoTitle: e.target.value,
                        seoTitleManuallyEdited: true,
                      }))
                    }
                    className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label className="font-bold text-slate-700">
                      {isBn ? 'SEO বিবরণ' : 'SEO Description'}
                    </label>
                    <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                      {effectiveSeoDescription.length}/160
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={effectiveSeoDescription}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        seoDescription: e.target.value,
                        seoDescriptionManuallyEdited: true,
                      }))
                    }
                    className="w-full p-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN: Sticky Live Preview (Collapsible on mobile) */}
        <aside className="lg:col-span-4 lg:sticky lg:top-28 min-w-0">
          <ProductLivePreview form={form} isBn={isBn} />
        </aside>
      </div>

      {/* Sticky Bottom Action Bar on Mobile */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-3 py-2.5 shadow-lg safe-pb">
        <div className="grid grid-cols-2 gap-2 max-w-lg mx-auto">
          <button
            type="button"
            disabled={isSaving}
            onClick={() => handleSubmit('draft')}
            className="h-10 px-2.5 rounded-xl bg-white text-slate-800 border border-slate-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer truncate"
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{isBn ? 'খসড়া সংরক্ষণ করুন' : 'Save Draft'}</span>
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => handleSubmit('published')}
            className="h-10 px-2.5 rounded-xl bg-[#0F766E] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer truncate"
          >
            <Send className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {isSaving
                ? isBn
                  ? 'সংরক্ষণ হচ্ছে...'
                  : 'Saving...'
                : isBn
                ? 'প্রকাশ করুন'
                : 'Publish'}
            </span>
          </button>
        </div>
      </div>

      {/* Duplicate Product Warning Confirmation Modal */}
      {duplicateConfirmState && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setDuplicateConfirmState(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-[#F2A007] border border-[#F2A007]/40 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0 flex-1">
                <h4 className="text-base font-extrabold text-slate-900">
                  {isBn ? 'সম্ভাব্য ডুপ্লিকেট পণ্য' : 'Possible Duplicate Product'}
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {isBn
                    ? `একই নামের পণ্য আগেই আছে: "${
                        duplicateConfirmState.matches[0].product.banglaName ||
                        duplicateConfirmState.matches[0].product.name
                      }"`
                    : `A product with the same name or SKU already exists: "${
                        duplicateConfirmState.matches[0].product.name
                      }"`}
                </p>
              </div>
            </div>

            <div className="max-h-40 overflow-y-auto space-y-1.5 bg-[#FFF9EC] border border-slate-200 rounded-xl p-2.5">
              {duplicateConfirmState.matches.map((m) => (
                <div
                  key={m.product.id}
                  className="bg-white rounded-lg border border-slate-200/80 px-3 py-2 text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">
                      {m.product.banglaName || m.product.name}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">SKU: {m.product.sku}</p>
                  </div>
                  <div className="flex flex-wrap gap-1 shrink-0">
                    {m.matchedByName && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                        {isBn ? 'একই নাম' : 'Same Name'}
                      </span>
                    )}
                    {m.matchedBySku && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                        {isBn ? 'একই SKU' : 'Same SKU'}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setDuplicateConfirmState(null)}
                className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer"
              >
                {isBn ? 'বাতিল করুন' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={async () => {
                  const targetIntent = duplicateConfirmState.intent;
                  setDuplicateConfirmState(null);
                  await performSave(targetIntent);
                }}
                className="h-9 px-3 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {isBn ? 'তবুও সংরক্ষণ করুন' : 'Save Anyway'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Changes Confirmation Modal */}
      {showUnsavedModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowUnsavedModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-[#F2A007] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-extrabold text-slate-900">
                  {isBn ? 'অসংরক্ষিত পরিবর্তন রয়েছে' : 'Unsaved Changes'}
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {isBn
                    ? 'আপনি এখনো পরিবর্তনগুলো সংরক্ষণ করেননি। এখন বেরিয়ে গেলে পরিবর্তনগুলো হারিয়ে যাবে।'
                    : 'You have unsaved changes. Leaving now will discard them.'}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowUnsavedModal(false)}
                className="h-9 px-3 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
              >
                {isBn ? 'থাকুন' : 'Stay'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowUnsavedModal(false);
                  onBackToProducts();
                }}
                className="h-9 px-3 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold cursor-pointer"
              >
                {isBn ? 'বেরিয়ে যান' : 'Leave'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Inline "+ নতুন ব্র্যান্ড" Modal */}
      <BrandFormModal
        isOpen={isBrandModalOpen}
        editingBrand={null}
        existingBrands={effectiveBrands}
        onClose={() => setIsBrandModalOpen(false)}
        onSave={async (newBrand) => {
          setLocalAddedBrands((prev) => {
            const exists = prev.some((b) => b.id === newBrand.id);
            return exists ? prev.map((b) => (b.id === newBrand.id ? newBrand : b)) : [...prev, newBrand];
          });
          if (onSaveBrand) {
            await onSaveBrand(newBrand);
          }
          updateForm((prev) => ({ ...prev, brand: newBrand.name }));
        }}
      />
    </div>
  );
};
