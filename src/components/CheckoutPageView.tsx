import React from 'react';
import {
  ShieldCheck,
  Truck,
  ArrowLeft,
  ShoppingBag,
  Lock,
  Headphones,
  RotateCcw,
  Check,
} from 'lucide-react';
import {
  Order,
  OrderItem,
  DeliveryAddress,
  CustomerRecord,
  SiteSettings,
  Product,
  VariantLibraryType,
} from '../types';
import { CheckoutModal } from './CheckoutModal';
import { useLanguage } from '../context/LanguageContext';
import { getStoreContactInfo } from '../utils/storefrontHelpers';

interface CheckoutPageViewProps {
  cartItems: OrderItem[];
  fullCart?: OrderItem[];
  discountAmount: number;
  couponCode?: string;
  orderSource?: 'chatbot' | 'manual' | string;
  onOrderPlaced: (order: Order) => void;
  onClose: () => void;
  savedAddresses?: DeliveryAddress[];
  onAddAddress?: (addr: DeliveryAddress) => void;
  onUpdateAddress?: (addr: DeliveryAddress) => void;
  onDeleteAddress?: (id: string) => void;
  defaultInsideCityFee?: number;
  defaultOutsideCityFee?: number;
  currentCustomer?: CustomerRecord | null;
  onCustomerCreated?: (customer: CustomerRecord) => void;
  onRemoveItem?: (productId: string, targetVariant?: string) => void;
  onUpdateCartItem?: (productId: string, updates: Partial<OrderItem>, targetVariant?: string) => void;
  products?: Product[];
  variantTypes?: VariantLibraryType[];
  siteSettings?: SiteSettings;
  onNavigate?: (view: string) => void;
}

export const CheckoutPageView: React.FC<CheckoutPageViewProps> = ({
  cartItems,
  fullCart = [],
  discountAmount,
  couponCode,
  orderSource = 'manual',
  onOrderPlaced,
  onClose,
  savedAddresses = [],
  onAddAddress,
  onUpdateAddress,
  onDeleteAddress,
  defaultInsideCityFee = 60,
  defaultOutsideCityFee = 120,
  currentCustomer,
  onCustomerCreated,
  onRemoveItem,
  onUpdateCartItem,
  products = [],
  variantTypes,
  siteSettings,
  onNavigate,
}) => {
  const { t } = useLanguage();
  const effectiveItems = cartItems.length > 0 ? cartItems : fullCart;
  const contact = getStoreContactInfo(siteSettings);

  const handleBack = () => {
    if (onClose) {
      onClose();
    } else if (onNavigate) {
      onNavigate('home');
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF6F0] py-4 sm:py-8 px-3 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Top Bar — Standalone Title (No subtitle under title) */}
        <div className="flex items-center justify-between gap-3 bg-white p-4 rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              className="px-3 py-2 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer shrink-0"
              title={t('কেনাকাটায় ফিরে যান', 'Back to Shopping')}
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">{t('কেনাকাটায় ফিরুন', 'Back')}</span>
            </button>
            <h1 className="sf-serif text-lg sm:text-xl font-bold text-[#1B1B1B] truncate">
              {t('অর্ডার চেকআউট', 'Checkout')}
            </h1>
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#ECF5F3] text-[#0E6B5C] text-xs font-semibold shrink-0">
            <Lock className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">{t('নিরাপদ চেকআউট', 'Secure Checkout')}</span>
          </div>
        </div>

        {/* 4-Step Progress Stepper: Done = Teal Tick, Active = Deep Teal, Upcoming = Muted */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 bg-white p-3 rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)]">
          <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#ECF5F3]">
            <div className="w-6 h-6 rounded-full bg-[#0E6B5C] text-white flex items-center justify-center shrink-0">
              <Check className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold text-[#0E6B5C]">{t('ধাপ ১', 'Step 1')}</p>
              <p className="text-xs font-bold text-[#1B1B1B] truncate">{t('পণ্য নির্বাচন', 'Select Item')}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#0E6B5C] text-white">
            <div className="w-6 h-6 rounded-full bg-white text-[#0E6B5C] flex items-center justify-center text-xs font-bold shrink-0">
              {t('২', '2')}
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-medium text-white/80">{t('ধাপ ২', 'Step 2')}</p>
              <p className="text-xs font-bold truncate">{t('ডেলিভারি ঠিকানা', 'Delivery Address')}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#FAF6F0]">
            <div className="w-6 h-6 rounded-full bg-[#EDE7DD] text-[#9A968F] flex items-center justify-center text-xs font-bold shrink-0">
              {t('৩', '3')}
            </div>
            <div className="min-w-0">
              <p className="text-[10px] text-[#9A968F]">{t('ধাপ ৩', 'Step 3')}</p>
              <p className="text-xs font-semibold text-[#9A968F] truncate">{t('পেমেন্ট পদ্ধতি', 'Payment')}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#FAF6F0]">
            <div className="w-6 h-6 rounded-full bg-[#EDE7DD] text-[#9A968F] flex items-center justify-center text-xs font-bold shrink-0">
              {t('৪', '4')}
            </div>
            <div className="min-w-0">
              <p className="text-[10px] text-[#9A968F]">{t('ধাপ ৪', 'Step 4')}</p>
              <p className="text-xs font-semibold text-[#9A968F] truncate">{t('অর্ডার কনফার্ম', 'Confirm')}</p>
            </div>
          </div>
        </div>

        {/* Checkout Body */}
        {effectiveItems.length === 0 ? (
          <div className="bg-white rounded-xl p-10 text-center border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] space-y-4">
            <div className="w-14 h-14 rounded-xl bg-[#ECF5F3] text-[#0E6B5C] flex items-center justify-center mx-auto">
              <ShoppingBag className="w-7 h-7" />
            </div>
            <h2 className="sf-serif text-xl font-bold text-[#1B1B1B]">
              {t('আপনার চেকআউট লিস্ট খালি রয়েছে', 'Your checkout list is empty')}
            </h2>
            <button
              type="button"
              onClick={() => (onNavigate ? onNavigate('shop') : handleBack())}
              className="px-7 py-3 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm transition-colors cursor-pointer inline-flex items-center gap-2"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>{t('শপিং শুরু করুন', 'Start Shopping')}</span>
            </button>
          </div>
        ) : (
          <div className="relative">
            <CheckoutModal
              isOpen={true}
              mode="page"
              onClose={handleBack}
              onBackToShopping={handleBack}
              cartItems={effectiveItems}
              fullCart={fullCart}
              discountAmount={discountAmount}
              couponCode={couponCode}
              orderSource={orderSource}
              onOrderPlaced={onOrderPlaced}
              savedAddresses={savedAddresses}
              onAddAddress={onAddAddress}
              onUpdateAddress={onUpdateAddress}
              onDeleteAddress={onDeleteAddress}
              defaultInsideCityFee={defaultInsideCityFee}
              defaultOutsideCityFee={defaultOutsideCityFee}
              currentCustomer={currentCustomer}
              onCustomerCreated={onCustomerCreated}
              onRemoveItem={onRemoveItem}
              onUpdateCartItem={onUpdateCartItem}
              products={products}
              variantTypes={variantTypes}
              siteSettings={siteSettings}
            />
          </div>
        )}

        {/* Bottom Trust Strip — Uniform White Cards with Deep Teal Icons + Single Helpline */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          <div className="p-3.5 bg-white rounded-xl border border-[#EDE7DD] flex items-center gap-3">
            <Truck className="w-5 h-5 text-[#0E6B5C] shrink-0" />
            <div>
              <h4 className="text-xs font-bold text-[#1B1B1B]">{t('দ্রুত ডেলিভারি', 'Fast Delivery')}</h4>
              <p className="text-[11px] text-[#5C5A57]">{t('৬৪ জেলায় হোম ডেলিভারি', 'All 64 Districts')}</p>
            </div>
          </div>

          <div className="p-3.5 bg-white rounded-xl border border-[#EDE7DD] flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-[#0E6B5C] shrink-0" />
            <div>
              <h4 className="text-xs font-bold text-[#1B1B1B]">{t('ক্যাশ অন ডেলিভারি', 'Cash on Delivery')}</h4>
              <p className="text-[11px] text-[#5C5A57]">{t('হাতে পেয়ে টাকা দিন', 'Pay upon delivery')}</p>
            </div>
          </div>

          <div className="p-3.5 bg-white rounded-xl border border-[#EDE7DD] flex items-center gap-3">
            <RotateCcw className="w-5 h-5 text-[#0E6B5C] shrink-0" />
            <div>
              <h4 className="text-xs font-bold text-[#1B1B1B]">{t('সহজ রিটার্ন', 'Easy Return')}</h4>
              <p className="text-[11px] text-[#5C5A57]">{t('৭ দিনের গ্যারান্টি', '7-day return window')}</p>
            </div>
          </div>

          <div className="p-3.5 bg-white rounded-xl border border-[#EDE7DD] flex items-center gap-3">
            <Headphones className="w-5 h-5 text-[#0E6B5C] shrink-0" />
            <div>
              <h4 className="text-xs font-bold text-[#1B1B1B]">{t('হেল্পলাইন', 'Helpline')}</h4>
              <p className="text-[11px] text-[#0E6B5C] font-semibold">{contact.phone}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
