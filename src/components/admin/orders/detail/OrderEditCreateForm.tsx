import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Save,
  X,
  UserRound,
  ShoppingBag,
  Search,
  Plus,
  Minus,
  Trash2,
  AlertTriangle,
  AlertCircle,
  Check,
  CreditCard,
  Globe,
  Phone,
  Store,
  Share2,
  Compass,
} from 'lucide-react';
import { WhatsAppIcon as SiWhatsapp, FacebookIcon as SiFacebook, MessengerIcon as SiMessenger } from '../../../common/BrandSocialIcons';
import type {
  DeliveryZone,
  ManualOrderSourceChannel,
  Order,
  OrderItem,
  PaymentMethod,
  Product,
  SiteSettings,
} from '../../../../types/index.ts';
import { getRealCustomerEmail } from '../../../../utils/customerEmailPlaceholder.ts';
import {
  MANUAL_ORDER_SOURCE_OPTIONS,
  checkEditItemsStockWarnings,
  formatMoney,
  isManualOrder,
} from '../../../../utils/orderStatusMachine.ts';
import {
  cleanBDPhoneNumber,
  validateBangladeshMobile,
} from '../../../../utils/phoneUtils.ts';
import { getOptimizedImageUrl, handleImageError } from '../../../../utils/imageOptimizer.ts';
import {
  findMatchingProductVariant,
  formatOrderItemVariantLabel,
  formatVariantValueDisplay,
  isColorAxis,
  isSizeAxis,
  isVariantChoiceOutOfStock,
  resolveProductVariantSchema,
} from '../../../../utils/variantSystem.ts';

export interface EditCreateSavePayload {
  customerName: string;
  customerMobile: string;
  customerEmail: string;
  fullAddress: string;
  division: string;
  district: string;
  upazila: string;
  area: string;
  deliveryInstructions: string;
  items: OrderItem[];
  subtotal: number;
  deliveryCharge: number;
  discount: number;
  discountReason?: string;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  orderSourceChannel?: ManualOrderSourceChannel;
  orderSourceCustomText?: string;
  initialStatus?: 'Pending' | 'Confirmed';
  advancePaid?: number;
  senderMobileNumber?: string;
  transactionId?: string;
}

interface OrderEditCreateFormProps {
  mode: 'edit' | 'create';
  initialOrder?: Order | null;
  prefillOrder?: Order | null; // For R5 Re-order from Cancelled/Returned
  products: Product[];
  allOrders: Order[];
  deliveryZones?: DeliveryZone[];
  settings?: SiteSettings;
  isSaving: boolean;
  isBn: boolean;
  onCancel: () => void;
  onSubmit: (payload: EditCreateSavePayload) => Promise<void> | void;
  onDirtyChange?: (isDirty: boolean) => void;
}

const DIVISIONS = [
  'Dhaka',
  'Chittagong',
  'Rajshahi',
  'Khulna',
  'Barisal',
  'Sylhet',
  'Rangpur',
  'Mymensingh',
];

const PAYMENT_METHODS: PaymentMethod[] = [
  'Cash on Delivery',
  'bKash',
  'Nagad',
  'Rocket',
  'Bank Transfer',
];

function renderSourceChannelIcon(id: ManualOrderSourceChannel) {
  switch (id) {
    case 'whatsapp':
      return <SiWhatsapp className="w-4 h-4" />;
    case 'messenger':
      return <SiMessenger className="w-4 h-4" />;
    case 'facebook':
      return <SiFacebook className="w-4 h-4" />;
    case 'phone_call':
      return <Phone className="w-4 h-4" />;
    case 'website':
      return <Globe className="w-4 h-4" />;
    case 'walk_in':
      return <Store className="w-4 h-4" />;
    default:
      return <Share2 className="w-4 h-4" />;
  }
}

/**
 * Sections 9 & 10: Full-page EDIT MODE (for existing non-locked orders)
 * and MANUAL ORDER CREATE MODE (same page + mandatory clickable Source Icon Picker + Re-order prefill).
 */
export const OrderEditCreateForm: React.FC<OrderEditCreateFormProps> = ({
  mode,
  initialOrder,
  prefillOrder,
  products,
  allOrders,
  settings,
  isSaving,
  isBn,
  onCancel,
  onSubmit,
  onDirtyChange,
}) => {
  const seed = mode === 'edit' ? initialOrder : prefillOrder;
  const configuredFormZones = Array.isArray(settings?.deliveryZones) ? settings.deliveryZones : [];
  const insideZoneFromSettings = configuredFormZones.find(
    (z) => z.id === 'inside_dhaka' || String(z.name || '').toLowerCase().includes('inside dhaka')
  );
  const outsideZoneFromSettings = configuredFormZones.find(
    (z) => z.id === 'outside_dhaka' || String(z.name || '').toLowerCase().includes('outside dhaka')
  );
  const insideDhakaFee =
    insideZoneFromSettings?.charge ??
    settings?.deliveryInsideDhaka ??
    settings?.insideDhakaDeliveryFee ??
    settings?.insideDhakaDeliveryCharge ??
    60;
  const outsideDhakaFee =
    outsideZoneFromSettings?.charge ??
    settings?.deliveryOutsideDhaka ??
    settings?.outsideDhakaDeliveryFee ??
    settings?.outsideDhakaDeliveryCharge ??
    120;

  const canEditSource = mode === 'create' || isManualOrder(initialOrder);

  const [customerName, setCustomerName] = useState(
    seed?.deliveryName || seed?.customerName || ''
  );
  const [customerMobile, setCustomerMobile] = useState(
    cleanBDPhoneNumber(seed?.deliveryMobile || seed?.customerMobile || seed?.phone || '')
  );
  const [customerEmail, setCustomerEmail] = useState(
    getRealCustomerEmail(seed?.customerEmail)
  );
  const [fullAddress, setFullAddress] = useState(
    seed?.fullAddress || seed?.deliveryAddress || seed?.address || ''
  );
  const [division, setDivision] = useState(seed?.division || 'Dhaka');
  const [district, setDistrict] = useState(seed?.district || 'Dhaka');
  const [upazila, setUpazila] = useState(seed?.upazila || '');
  const [deliveryInstructions, setDeliveryInstructions] = useState(
    seed?.deliveryInstructions || seed?.customerNotes || ''
  );

  const [items, setItems] = useState<OrderItem[]>(
    Array.isArray(seed?.items) ? seed.items.map((i) => ({ ...i })) : []
  );
  const [deliveryCharge, setDeliveryCharge] = useState<number>(
    seed?.deliveryCharge !== undefined ? Number(seed.deliveryCharge) : insideDhakaFee
  );
  const [discount, setDiscount] = useState<number>(
    mode === 'edit' ? Number(seed?.discount ?? seed?.discountAmount ?? 0) : 0
  );
  const [discountReason, setDiscountReason] = useState<string>(seed?.discountReason || '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    seed?.paymentMethod && PAYMENT_METHODS.includes(seed.paymentMethod)
      ? seed.paymentMethod
      : 'Cash on Delivery'
  );
  const [initialStatus, setInitialStatus] = useState<'Pending' | 'Confirmed'>('Pending');
  const [advancePaid, setAdvancePaid] = useState<number>(0);
  const [senderMobileNumber, setSenderMobileNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');

  // Section 10: Mandatory Order Source Picker (empty on create unless prefilled from channel)
  const [sourceChannel, setSourceChannel] = useState<ManualOrderSourceChannel | ''>(
    mode === 'edit'
      ? initialOrder?.orderSourceChannel || ''
      : prefillOrder?.orderSourceChannel || ''
  );
  const [sourceCustomText, setSourceCustomText] = useState<string>(
    mode === 'edit'
      ? initialOrder?.orderSourceCustomText || ''
      : prefillOrder?.orderSourceCustomText || ''
  );

  // Product search & variant picker
  const [productQuery, setProductQuery] = useState('');
  const [pickedProduct, setPickedProduct] = useState<Product | null>(null);
  const [pickedAxes, setPickedAxes] = useState<Record<string, string>>({});
  const [pickedQty, setPickedQty] = useState(1);

  const [isDirty, setIsDirty] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const markDirty = () => {
    if (!isDirty) {
      setIsDirty(true);
      onDirtyChange?.(true);
    }
    if (formError) setFormError(null);
  };

  const subtotal = useMemo(
    () =>
      items.reduce(
        (sum, i) => sum + Math.max(0, Number(i.price || 0)) * Math.max(1, Number(i.quantity || 1)),
        0
      ),
    [items]
  );

  const totalAmount = Math.max(0, subtotal + Math.max(0, deliveryCharge) - Math.max(0, discount));
  const effectivePaid = mode === 'edit' ? Math.max(0, Number(initialOrder?.paidAmount || 0)) : Math.max(0, advancePaid);
  const dueAmount = Math.max(0, totalAmount - effectivePaid);

  const prevDiscount = mode === 'edit' ? Number(initialOrder?.discount ?? initialOrder?.discountAmount ?? 0) : 0;
  const discountChanged = discount !== prevDiscount && discount > 0;

  // Real-time stock check on qty increases / new items (Section 9)
  const stockWarnings = useMemo(
    () =>
      checkEditItemsStockWarnings(
        mode === 'edit' && initialOrder?.items ? initialOrder.items : [],
        items,
        products,
        allOrders,
        mode === 'edit' ? initialOrder?.id : undefined
      ),
    [mode, initialOrder, items, products, allOrders]
  );

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter(
        (p) =>
          p.name?.toLowerCase().includes(q) ||
          p.banglaName?.toLowerCase().includes(q) ||
          p.sku?.toLowerCase().includes(q) ||
          p.category?.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [productQuery, products]);

  const pickedSchema = useMemo(
    () => resolveProductVariantSchema(pickedProduct),
    [pickedProduct]
  );

  const pickedEval = useMemo(
    () => findMatchingProductVariant(pickedProduct, pickedAxes),
    [pickedProduct, pickedAxes]
  );

  const handleSelectProduct = (prod: Product) => {
    setPickedProduct(prod);
    setProductQuery('');
    setPickedQty(1);
    const schema = resolveProductVariantSchema(prod);
    const initialAxes: Record<string, string> = {};
    schema.axes.forEach((ax) => {
      if (ax.values.length > 0) {
        const firstInStock = ax.values.find(
          (v) =>
            schema.variants.length === 0 ||
            !isVariantChoiceOutOfStock(
              prod,
              ax.typeName,
              formatVariantValueDisplay(v, ax.unit, ax.kind),
              initialAxes
            )
        );
        const pick = firstInStock || ax.values[0];
        initialAxes[ax.typeName] = formatVariantValueDisplay(pick, ax.unit, ax.kind);
      }
    });
    setPickedAxes(initialAxes);
  };

  const handleAddPickedItem = () => {
    if (!pickedProduct) return;
    markDirty();

    const variantLabel = pickedSchema.axes
      .map((ax) => pickedAxes[ax.typeName])
      .filter((v): v is string => Boolean(v && v.trim()))
      .join(' · ');

    const colorAxis = pickedSchema.axes.find((ax) => isColorAxis(ax));
    const sizeAxis = pickedSchema.axes.find((ax) => isSizeAxis(ax));
    const pickedColorName = colorAxis ? pickedAxes[colorAxis.typeName] : undefined;
    const pickedSizeName = sizeAxis ? pickedAxes[sizeAxis.typeName] : undefined;

    let img = pickedProduct.images?.[0] || '';
    if (colorAxis && pickedColorName) {
      const valObj = colorAxis.values.find(
        (v) =>
          formatVariantValueDisplay(v, colorAxis.unit, colorAxis.kind).toLowerCase() === pickedColorName.toLowerCase() ||
          v.label.toLowerCase() === pickedColorName.toLowerCase()
      );
      if (valObj?.imageUrl) img = valObj.imageUrl;
    }

    const matchedVariantId = pickedEval.matchedVariant?.id;
    const unitPrice = pickedEval.effectivePrice || pickedProduct.price;
    const unitSku = pickedEval.effectiveSku || pickedProduct.sku;

    const variantAttrs: Record<string, string> = {};
    pickedSchema.axes.forEach((ax) => {
      const val = pickedAxes[ax.typeName]?.trim();
      if (val) variantAttrs[ax.typeName] = val;
    });

    const existingIdx = items.findIndex((it) => {
      if (it.productId !== pickedProduct.id) return false;
      if (it.variantId && matchedVariantId) return it.variantId === matchedVariantId;
      return (it.variant || '') === (variantLabel || '');
    });

    if (existingIdx >= 0) {
      const next = [...items];
      const nextQty = next[existingIdx].quantity + pickedQty;
      next[existingIdx] = {
        ...next[existingIdx],
        quantity: nextQty,
        total: next[existingIdx].price * nextQty,
      };
      setItems(next);
    } else {
      setItems([
        ...items,
        {
          productId: pickedProduct.id,
          productName: pickedProduct.name,
          productImage: img,
          sku: unitSku,
          ...(variantLabel ? { variant: variantLabel, selectedVariation: variantLabel } : {}),
          ...(matchedVariantId ? { variantId: matchedVariantId } : {}),
          ...(Object.keys(variantAttrs).length > 0 ? { variantAttributes: variantAttrs } : {}),
          ...(pickedColorName ? { selectedColor: pickedColorName } : {}),
          ...(pickedSizeName ? { selectedSize: pickedSizeName } : {}),
          quantity: pickedQty,
          price: unitPrice,
          total: unitPrice * pickedQty,
          costPrice: pickedProduct.costPrice,
        },
      ]);
    }
    setPickedProduct(null);
    setPickedAxes({});
    setPickedQty(1);
  };

  const handleChangeItemQty = (index: number, delta: number) => {
    markDirty();
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== index) return it;
        const nextQty = Math.max(1, it.quantity + delta);
        return { ...it, quantity: nextQty, total: it.price * nextQty };
      })
    );
  };

  const handleRemoveItem = (index: number) => {
    markDirty();
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const validateForm = (): string | null => {
    if (mode === 'create' && !sourceChannel) {
      return isBn
        ? 'অর্ডারটি কোন উৎস (Source) থেকে এসেছে তা নির্বাচন করুন।'
        : 'Please select where this order came from (Order Source).';
    }
    if (sourceChannel === 'other' && !sourceCustomText.trim()) {
      return isBn
        ? '"অন্যান্য" উৎসের নাম লিখুন।'
        : 'Please specify the custom order source.';
    }
    if (!customerName.trim()) {
      return isBn ? 'কাস্টমারের নাম লিখুন।' : 'Customer name is required.';
    }
    const phoneCheck = validateBangladeshMobile(customerMobile, { lang: isBn ? 'bn' : 'en' });
    if (!phoneCheck.isValid) {
      return phoneCheck.error || (isBn ? 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।' : 'Valid 11-digit phone required.');
    }
    if (!fullAddress.trim() || fullAddress.trim().length < 5) {
      return isBn ? 'পূর্ণাঙ্গ ডেলিভারি ঠিকানা লিখুন।' : 'Complete delivery address is required.';
    }
    if (items.length === 0) {
      return isBn ? 'কমপক্ষে ১টি পণ্য যোগ করুন।' : 'Add at least 1 product item.';
    }
    if (discountChanged && !discountReason.trim()) {
      return isBn
        ? 'ডিসকাউন্ট পরিবর্তনের কারণ লেখা আবশ্যক।'
        : 'A reason note is required when applying or changing a discount.';
    }
    return null;
  };

  const handleRequestSave = (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateForm();
    if (err) {
      setFormError(err);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setFormError(null);
    setShowSaveConfirm(true);
  };

  const handleConfirmSave = async () => {
    setShowSaveConfirm(false);
    await onSubmit({
      customerName: customerName.trim(),
      customerMobile: cleanBDPhoneNumber(customerMobile),
      customerEmail: customerEmail.trim(),
      fullAddress: fullAddress.trim(),
      division,
      district: district.trim() || division,
      upazila: upazila.trim() || district.trim() || division,
      area: upazila.trim() || district.trim() || division,
      deliveryInstructions: deliveryInstructions.trim(),
      items,
      subtotal,
      deliveryCharge: Math.max(0, deliveryCharge),
      discount: Math.max(0, discount),
      discountReason: discountReason.trim() || undefined,
      totalAmount,
      paymentMethod,
      orderSourceChannel: canEditSource && sourceChannel ? sourceChannel : initialOrder?.orderSourceChannel,
      orderSourceCustomText:
        canEditSource && sourceChannel === 'other'
          ? sourceCustomText.trim()
          : initialOrder?.orderSourceCustomText,
      initialStatus: mode === 'create' ? initialStatus : undefined,
      advancePaid: mode === 'create' ? Math.max(0, advancePaid) : undefined,
      senderMobileNumber: mode === 'create' ? senderMobileNumber.trim() || undefined : undefined,
      transactionId: mode === 'create' ? transactionId.trim() || undefined : undefined,
    });
  };

  const handleCancelClick = () => {
    if (isDirty) {
      setShowCancelConfirm(true);
    } else {
      onCancel();
    }
  };

  return (
    <form onSubmit={handleRequestSave} className="space-y-4 pb-24 sm:pb-8">
      {/* Sticky Edit / Create Banner Header */}
      <div className="sticky top-0 z-30 -mx-1 px-3 py-2.5 rounded-2xl bg-[#0F766E] text-white shadow-md flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleCancelClick}
            className="h-9 px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isBn ? 'ফিরে যান' : 'Back'}</span>
          </button>
          <h1 className="text-sm sm:text-base font-extrabold truncate">
            {mode === 'create'
              ? prefillOrder
                ? isBn
                  ? `নতুন অর্ডার তৈরি (#${prefillOrder.id} থেকে)`
                  : `Re-order from #${prefillOrder.id}`
                : isBn
                ? 'নতুন ম্যানুয়াল অর্ডার তৈরি'
                : 'Create Manual Order'
              : isBn
              ? `সম্পাদনা মোড — #${initialOrder?.id}`
              : `Edit Mode — #${initialOrder?.id}`}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCancelClick}
            disabled={isSaving}
            className="h-9 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="h-9 px-4 rounded-xl bg-[#F2A007] hover:bg-[#d98e04] text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>
              {isSaving
                ? isBn
                  ? 'সংরক্ষণ হচ্ছে...'
                  : 'Saving...'
                : mode === 'create'
                ? isBn
                  ? 'অর্ডার তৈরি করুন'
                  : 'Create Order'
                : isBn
                ? 'পরিবর্তন সংরক্ষণ'
                : 'Save Changes'}
            </span>
          </button>
        </div>
      </div>

      {/* Validation Error Banner */}
      {formError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {/* Dirty Cancel Confirmation Strip (Inline, clean) */}
      {showCancelConfirm && (
        <div className="p-4 rounded-2xl bg-amber-50 border-2 border-[#F2A007] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
            <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0" />
            <span>
              {isBn
                ? 'অসংরক্ষিত পরিবর্তন রয়েছে — সত্যিই বাতিল করে বের হয়ে যাবেন?'
                : 'You have unsaved changes. Discard and leave?'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCancelConfirm(false)}
              className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 cursor-pointer"
            >
              {isBn ? 'থাকুন' : 'Keep Editing'}
            </button>
            <button
              type="button"
              onClick={() => {
                onDirtyChange?.(false);
                onCancel();
              }}
              className="h-8 px-3 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
            >
              {isBn ? 'হ্যাঁ, বাতিল করুন' : 'Discard'}
            </button>
          </div>
        </div>
      )}

      {/* Save Confirmation Strip with Live Recomputed Totals */}
      {showSaveConfirm && (
        <div className="p-4 rounded-2xl bg-teal-50 border-2 border-[#0F766E] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-extrabold text-slate-900">
              {mode === 'create'
                ? isBn
                  ? 'নতুন অর্ডার সংরক্ষণ নিশ্চিত করুন'
                  : 'Confirm Manual Order Creation'
                : isBn
                ? `অর্ডার #${initialOrder?.id} এর পরিবর্তন নিশ্চিত করুন`
                : `Confirm Updates to Order #${initialOrder?.id}`}
            </p>
            <span className="text-sm font-extrabold text-[#0F766E] tabular-nums">
              {isBn ? 'সর্বমোট: ' : 'Total: '}
              {formatMoney(totalAmount, isBn)}
            </span>
          </div>
          {stockWarnings.length > 0 && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 font-semibold">
              {isBn
                ? `স্টক সতর্কতা: ${stockWarnings.map((w) => `${w.productName} (বিক্রিযোগ্য ${w.availableStock}, অতিরিক্ত চাওয়া হয়েছে ${w.requestedDelta})`).join(', ')}`
                : `Stock warning: ${stockWarnings.map((w) => `${w.productName} (available ${w.availableStock}, requested +${w.requestedDelta})`).join(', ')}`}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowSaveConfirm(false)}
              className="h-9 px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 cursor-pointer"
            >
              {isBn ? 'ফিরে দেখুন' : 'Review Again'}
            </button>
            <button
              type="button"
              onClick={handleConfirmSave}
              disabled={isSaving}
              className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{isBn ? 'হ্যাঁ, সংরক্ষণ করুন' : 'Yes, Save Now'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Section 10: Mandatory Order Source Picker (Shown on Create OR Manual Order Edit) */}
      {canEditSource && (
        <section className="bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <Compass className="w-4.5 h-4.5" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              {isBn ? 'অর্ডারের উৎস *' : 'Order Source *'}
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {MANUAL_ORDER_SOURCE_OPTIONS.map((opt) => {
              const active = sourceChannel === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    markDirty();
                    setSourceChannel(opt.id);
                  }}
                  className={`p-3 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    active
                      ? 'bg-[#0F766E] border-[#0F766E] text-white shadow-sm'
                      : 'bg-[#FFF9EC]/60 border-[#EAE0C8] text-slate-800 hover:border-[#0F766E]'
                  }`}
                >
                  {renderSourceChannelIcon(opt.id)}
                  <span className="text-center leading-tight">
                    {isBn ? opt.labelBn : opt.labelEn}
                  </span>
                </button>
              );
            })}
          </div>

          {sourceChannel === 'other' && (
            <input
              type="text"
              value={sourceCustomText}
              onChange={(e) => {
                markDirty();
                setSourceCustomText(e.target.value);
              }}
              placeholder={isBn ? 'অন্য উৎসের নাম লিখুন (যেমন: Instagram, রেফারেল)...' : 'Specify source (e.g. Instagram, Referral)...'}
              className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-xs font-medium focus:border-[#0F766E] outline-none"
            />
          )}
        </section>
      )}

      {/* Main 2-column responsive layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Customer + Address */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <UserRound className="w-4.5 h-4.5" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              {isBn ? 'কাস্টমার ও ঠিকানা' : 'Customer & Address'}
            </h2>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {isBn ? 'কাস্টমারের নাম *' : 'Customer Name *'}
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => {
                  markDirty();
                  setCustomerName(e.target.value);
                }}
                placeholder={isBn ? 'পূর্ণ নাম লিখুন' : 'Full name'}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:border-[#0F766E] outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'মোবাইল নম্বর *' : 'Mobile Number *'}
                </label>
                <input
                  type="tel"
                  value={customerMobile}
                  onChange={(e) => {
                    markDirty();
                    setCustomerMobile(cleanBDPhoneNumber(e.target.value));
                  }}
                  placeholder="01XXXXXXXXX"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:border-[#0F766E] outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'ইমেইল (ঐচ্ছিক)' : 'Email (Optional)'}
                </label>
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => {
                    markDirty();
                    setCustomerEmail(e.target.value);
                  }}
                  placeholder="name@email.com"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:border-[#0F766E] outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {isBn ? 'পূর্ণাঙ্গ ডেলিভারি ঠিকানা *' : 'Full Delivery Address *'}
              </label>
              <textarea
                rows={2}
                value={fullAddress}
                onChange={(e) => {
                  markDirty();
                  setFullAddress(e.target.value);
                }}
                placeholder={isBn ? 'বাসা, রোড, এলাকা...' : 'House, road, area...'}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:border-[#0F766E] outline-none resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'বিভাগ' : 'Division'}
                </label>
                <select
                  value={division}
                  onChange={(e) => {
                    const div = e.target.value;
                    markDirty();
                    setDivision(div);
                    if (mode === 'create') {
                      setDeliveryCharge(div === 'Dhaka' ? insideDhakaFee : outsideDhakaFee);
                    }
                  }}
                  className="w-full h-10 px-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 outline-none"
                >
                  {DIVISIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'জেলা' : 'District'}
                </label>
                <input
                  type="text"
                  value={district}
                  onChange={(e) => {
                    markDirty();
                    setDistrict(e.target.value);
                  }}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs text-slate-900 outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'থানা / এলাকা' : 'Upazila / Area'}
                </label>
                <input
                  type="text"
                  value={upazila}
                  onChange={(e) => {
                    markDirty();
                    setUpazila(e.target.value);
                  }}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs text-slate-900 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {isBn ? 'কাস্টমার নোট (ঐচ্ছিক)' : 'Customer Note (Optional)'}
              </label>
              <input
                type="text"
                value={deliveryInstructions}
                onChange={(e) => {
                  markDirty();
                  setDeliveryInstructions(e.target.value);
                }}
                placeholder={isBn ? 'ডেলিভারি নির্দেশনা...' : 'Delivery instructions...'}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs text-slate-900 outline-none"
              />
            </div>
          </div>
        </section>

        {/* Right: Products + Pricing + Payment */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-[#EAE0C8] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <ShoppingBag className="w-4.5 h-4.5" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              {isBn ? 'পণ্য ও বিল হিসাব' : 'Products & Pricing'}
            </h2>
          </div>

          {/* Product Search Picker */}
          <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-3.5 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder={isBn ? 'পণ্যের নাম বা SKU লিখে খুঁজুন...' : 'Search product by name or SKU...'}
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm outline-none focus:border-[#0F766E]"
              />

              {productQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl bg-white border border-[#EAE0C8] shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100">
                  {filteredProducts.length === 0 ? (
                    <div className="p-3 text-center text-xs text-slate-500">
                      {isBn ? 'কোনো পণ্য পাওয়া যায়নি' : 'No products found'}
                    </div>
                  ) : (
                    filteredProducts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectProduct(p)}
                        className="w-full p-2.5 hover:bg-[#FFF9EC] flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={getOptimizedImageUrl(p.images?.[0] || '', 80)}
                            onError={handleImageError}
                            alt={p.name}
                            className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">{p.name}</p>
                            <p className="text-[11px] text-slate-500">
                              SKU: {p.sku} · {isBn ? 'স্টক:' : 'Stock:'} {p.stock}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-extrabold text-[#0F766E] tabular-nums shrink-0">
                          {formatMoney(p.price, isBn)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {pickedProduct && (
              <div className="p-3 rounded-xl bg-white border border-[#0F766E]/30 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{pickedProduct.name}</p>
                    <p className="text-[11px] font-bold text-[#0F766E] tabular-nums">
                      {formatMoney(pickedEval.effectivePrice || pickedProduct.price, isBn)}
                      {pickedSchema.variants.length > 0 && pickedEval.matchedVariant ? (
                        <span className="text-slate-500 font-medium">
                          {' '}· {isBn ? 'স্টক:' : 'Stock:'} {pickedEval.matchedVariant.stock}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPickedProduct(null);
                      setPickedAxes({});
                    }}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  {pickedSchema.axes.map((ax) => (
                    <select
                      key={ax.typeId || ax.typeName}
                      value={pickedAxes[ax.typeName] || ''}
                      onChange={(e) =>
                        setPickedAxes((prev) => ({ ...prev, [ax.typeName]: e.target.value }))
                      }
                      aria-label={ax.typeName}
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      {ax.values.map((v, vIdx) => {
                        const display = formatVariantValueDisplay(v, ax.unit, ax.kind);
                        const oos =
                          pickedSchema.variants.length > 0 &&
                          isVariantChoiceOutOfStock(pickedProduct, ax.typeName, display, pickedAxes);
                        return (
                          <option key={display || vIdx} value={display}>
                            {ax.typeName}: {display}{oos ? (isBn ? ' (স্টক নেই)' : ' (Out of Stock)') : ''}
                          </option>
                        );
                      })}
                    </select>
                  ))}
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      value={pickedQty}
                      onChange={(e) => setPickedQty(Math.max(1, Number(e.target.value) || 1))}
                      className="w-20 h-9 px-2.5 rounded-lg border border-slate-300 font-bold text-center"
                    />
                    <button
                      type="button"
                      onClick={handleAddPickedItem}
                      className="flex-1 h-9 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0B5D56] text-white font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isBn ? 'যোগ করুন' : 'Add'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Stock Warning Banner (Section 9) */}
          {stockWarnings.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 font-semibold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                {stockWarnings.map((w) => (
                  <p key={w.productId}>
                    {isBn
                      ? `${w.productName}: বিক্রিযোগ্য স্টক ${w.availableStock}টি, কিন্তু অতিরিক্ত ${w.requestedDelta}টি চাওয়া হয়েছে।`
                      : `${w.productName}: only ${w.availableStock} available, requested +${w.requestedDelta}.`}
                  </p>
                ))}
              </div>
            </div>
          )}

          {/* Selected Items List */}
          <div className="space-y-2">
            {items.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                {isBn ? 'উপরে সার্চ করে অর্ডারের পণ্য যোগ করুন।' : 'Search above to add products to this order.'}
              </div>
            ) : (
              items.map((item, idx) => (
                <div
                  key={`${item.productId}-${idx}`}
                  className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <img
                      src={getOptimizedImageUrl(item.productImage || item.image || '', 80)}
                      onError={handleImageError}
                      alt={item.productName}
                      className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{item.productName}</p>
                      <p className="text-[11px] text-slate-500">
                        {formatOrderItemVariantLabel(item) ? `${formatOrderItemVariantLabel(item)} · ` : ''}
                        {formatMoney(item.price, isBn)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center rounded-lg border border-slate-300 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => handleChangeItemQty(idx, -1)}
                        className="w-8 h-8 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-8 text-center text-xs font-bold tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleChangeItemQty(idx, 1)}
                        className="w-8 h-8 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <span className="text-xs font-extrabold text-slate-900 tabular-nums w-20 text-right">
                      {formatMoney(item.price * item.quantity, isBn)}
                    </span>

                    <button
                      type="button"
                      onClick={() => handleRemoveItem(idx)}
                      className="w-8 h-8 rounded-lg text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Financial & Payment Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[#EAE0C8] text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {isBn ? 'ডেলিভারি চার্জ (৳)' : 'Delivery Charge (৳)'}
              </label>
              <input
                type="number"
                min={0}
                value={deliveryCharge}
                onChange={(e) => {
                  markDirty();
                  setDeliveryCharge(Math.max(0, Number(e.target.value) || 0));
                }}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 font-bold tabular-nums outline-none"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {isBn ? 'ডিসকাউন্ট (৳)' : 'Discount (৳)'}
              </label>
              <input
                type="number"
                min={0}
                value={discount}
                onChange={(e) => {
                  markDirty();
                  setDiscount(Math.max(0, Number(e.target.value) || 0));
                }}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 font-bold tabular-nums outline-none"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => {
                  markDirty();
                  setPaymentMethod(e.target.value as PaymentMethod);
                }}
                className="w-full h-10 px-2.5 rounded-xl border border-slate-300 bg-white font-semibold outline-none"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {discountChanged && (
            <div>
              <label className="block text-xs font-bold text-amber-900 mb-1">
                {isBn ? 'ডিসকাউন্টের কারণ (আবশ্যক) *' : 'Discount Reason (Required) *'}
              </label>
              <input
                type="text"
                value={discountReason}
                onChange={(e) => {
                  markDirty();
                  setDiscountReason(e.target.value);
                }}
                placeholder={isBn ? 'ডিসকাউন্ট দেওয়ার কারণ লিখুন...' : 'Reason for applying discount...'}
                className="w-full h-10 px-3 rounded-xl border border-amber-300 bg-amber-50/40 text-xs outline-none"
              />
            </div>
          )}

          {/* Create-only initial status & optional advance payment */}
          {mode === 'create' && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-3 text-xs">
              <div className="flex items-center gap-2 font-bold text-slate-800">
                <CreditCard className="w-4 h-4 text-[#0F766E]" />
                <span>{isBn ? 'প্রাথমিক স্ট্যাটাস ও অগ্রিম পেমেন্ট' : 'Initial Status & Advance Payment'}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'প্রাথমিক স্ট্যাটাস' : 'Initial Status'}
                  </label>
                  <select
                    value={initialStatus}
                    onChange={(e) => setInitialStatus(e.target.value as 'Pending' | 'Confirmed')}
                    className="w-full h-10 px-2.5 rounded-xl border border-slate-300 bg-white font-semibold outline-none"
                  >
                    <option value="Pending">{isBn ? 'পেন্ডিং' : 'Pending'}</option>
                    <option value="Confirmed">{isBn ? 'কনফার্মড' : 'Confirmed'}</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'অগ্রিম পরিশোধিত (৳)' : 'Advance Paid (৳)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={totalAmount}
                    value={advancePaid}
                    onChange={(e) => setAdvancePaid(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white font-bold tabular-nums outline-none"
                  />
                </div>
              </div>

              {advancePaid > 0 && paymentMethod !== 'Cash on Delivery' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="tel"
                    value={senderMobileNumber}
                    onChange={(e) => setSenderMobileNumber(e.target.value)}
                    placeholder={isBn ? 'প্রেরকের নম্বর' : 'Sender Number'}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white font-mono outline-none"
                  />
                  <input
                    type="text"
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value)}
                    placeholder="TrxID"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white font-mono uppercase outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* Live Reconciled Totals Strip */}
          <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-4 space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-700">
              <span>{isBn ? 'সাবটোটাল' : 'Subtotal'}</span>
              <span className="font-bold tabular-nums">{formatMoney(subtotal, isBn)}</span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span>{isBn ? 'ডেলিভারি চার্জ' : 'Delivery'}</span>
              <span className="font-bold tabular-nums">{formatMoney(deliveryCharge, isBn)}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>{isBn ? 'ডিসকাউন্ট' : 'Discount'}</span>
                <span className="font-bold tabular-nums">-{formatMoney(discount, isBn)}</span>
              </div>
            )}
            <div className="pt-2 border-t border-[#EAE0C8] flex justify-between text-sm font-extrabold text-slate-900">
              <span>{isBn ? 'সর্বমোট বিল' : 'Final Total'}</span>
              <span className="text-[#0F766E] tabular-nums">{formatMoney(totalAmount, isBn)}</span>
            </div>
            <div className="flex justify-between font-bold text-amber-800">
              <span>{isBn ? 'বকেয়া' : 'Due'}</span>
              <span className="tabular-nums">{formatMoney(dueAmount, isBn)}</span>
            </div>
          </div>
        </section>
      </div>
    </form>
  );
};
