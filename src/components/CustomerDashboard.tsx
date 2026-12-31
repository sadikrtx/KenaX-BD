import React, { useState, useEffect, useMemo } from 'react';
import {
  Package,
  MapPin,
  Heart,
  Plus,
  Trash2,
  Phone,
  Mail,
  Home,
  Briefcase,
  CheckCircle,
  ShoppingCart,
  X,
  Pencil,
  RefreshCw,
  ArrowRight,
  AlertCircle,
  LogOut,
  Globe,
} from 'lucide-react';
import { Order, DeliveryAddress, Product, CustomerRecord, OrderItem } from '../types';
import { normalizePhoneNumber, fetchCustomerOrdersFromDB } from '../lib/firebase';
import { BANGLADESH_LOCATIONS } from '../data/bangladeshData';
import { CartItemImage } from './CartItemImage';
import { ClickableOrderId } from './common/ClickableOrderId';
import { getOptimizedImageUrl, handleImageError } from '../utils/imageOptimizer';
import {
  cleanBDPhoneNumber,
  isValidBDMobileNumber,
  getBDPhoneValidationError,
} from '../utils/phoneUtils';
import { useLanguage } from '../context/LanguageContext';
import { formatOrderItemVariantLabel } from '../utils/variantSystem';
import { useHistoryModal } from '../utils/navigationHistory';
import emptyCartFlatlayImg from '../assets/images/empty_cart_flatlay_1795335560566.jpg';
import {
  dedupeAddressesForDisplay,
  findMatchingAddress,
  formatShortAddressLine,
  getAddressTypeLabel,
  maskPhoneForDisplay,
} from '../utils/addressUtils';

interface CustomerDashboardProps {
  orders: Order[];
  savedAddresses: DeliveryAddress[];
  onAddAddress: (addr: DeliveryAddress) => void;
  onUpdateAddress?: (addr: DeliveryAddress) => void;
  onDeleteAddress: (id: string) => void;
  wishlist: Product[];
  cart?: OrderItem[];
  onUpdateCartQuantity?: (productId: string, quantity: number, targetVariant?: string) => void;
  onRemoveCartItem?: (productId: string, targetVariant?: string) => void;
  onOpenCheckout?: () => void;
  onTrackOrder: (order: Order) => void;
  onNavigate: (view: string) => void;
  onSelectProduct?: (product: Product) => void;
  onAddToCart?: (product: Product, quantity?: number) => void;
  onBuyNow?: (product: Product, quantity?: number) => void;
  onToggleWishlist?: (product: Product) => void;
  currentCustomer?: CustomerRecord | null;
  products?: Product[];
  onOpenCustomerAuth?: () => void;
  onLogout?: () => void;
  initialTab?: 'orders' | 'cart' | 'addresses' | 'wishlist';
  onTabChange?: (tab: 'orders' | 'cart' | 'addresses' | 'wishlist') => void;
}

export const CustomerDashboard: React.FC<CustomerDashboardProps> = ({
  orders = [],
  savedAddresses = [],
  onAddAddress,
  onUpdateAddress,
  onDeleteAddress,
  wishlist = [],
  cart = [],
  products = [],
  onUpdateCartQuantity,
  onRemoveCartItem,
  onOpenCheckout,
  onTrackOrder,
  onNavigate,
  onSelectProduct,
  onAddToCart,
  onBuyNow,
  onToggleWishlist,
  currentCustomer,
  onOpenCustomerAuth,
  onLogout,
  initialTab,
  onTabChange,
}) => {
  const { language, setLanguage, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'orders' | 'cart' | 'addresses' | 'wishlist'>(
    initialTab || 'orders'
  );

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  const handleTabSwitch = (tab: 'orders' | 'cart' | 'addresses' | 'wishlist') => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  const [showAddressModal, setShowAddressModal] = useState(false);
  useHistoryModal(showAddressModal, () => setShowAddressModal(false), 'customer-address-modal');
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addressFormError, setAddressFormError] = useState<string | null>(null);

  const [addrLabel, setAddrLabel] = useState<'Home' | 'Office' | 'Other'>('Home');
  const [recipientName, setRecipientName] = useState(currentCustomer?.name || '');
  const [recipientPhone, setRecipientPhone] = useState(currentCustomer?.mobile || '');
  const [division, setDivision] = useState('Dhaka');
  const [district, setDistrict] = useState('Dhaka');
  const [upazila, setUpazila] = useState('Dhanmondi');
  const [fullAddress, setFullAddress] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [isDefaultAddr, setIsDefaultAddr] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [addressNotice, setAddressNotice] = useState<string | null>(null);

  const visibleSavedAddresses = useMemo(
    () => dedupeAddressesForDisplay(savedAddresses || []),
    [savedAddresses]
  );

  const availableDistricts =
    division && BANGLADESH_LOCATIONS[division]
      ? Object.keys(BANGLADESH_LOCATIONS[division].districts)
      : [];

  const availableUpazilas =
    division && district && BANGLADESH_LOCATIONS[division]?.districts[district]
      ? BANGLADESH_LOCATIONS[division].districts[district].upazilas
      : [];

  const handleDivisionChange = (newDiv: string) => {
    setDivision(newDiv);
    const districts = BANGLADESH_LOCATIONS[newDiv]?.districts
      ? Object.keys(BANGLADESH_LOCATIONS[newDiv].districts)
      : [];
    const firstDistrict = districts[0] || '';
    setDistrict(firstDistrict);
    const upazilas =
      firstDistrict && BANGLADESH_LOCATIONS[newDiv]?.districts[firstDistrict]?.upazilas
        ? BANGLADESH_LOCATIONS[newDiv].districts[firstDistrict].upazilas
        : [];
    setUpazila(upazilas[0] || '');
  };

  const handleDistrictChange = (newDist: string) => {
    setDistrict(newDist);
    const upazilas =
      division && BANGLADESH_LOCATIONS[division]?.districts[newDist]?.upazilas
        ? BANGLADESH_LOCATIONS[division].districts[newDist].upazilas
        : [];
    setUpazila(upazilas[0] || '');
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowAddressModal(false);
        setEditingAddressId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleOpenAddModal = () => {
    setEditingAddressId(null);
    setAddressFormError(null);
    setAddrLabel('Home');
    setRecipientName(currentCustomer?.name || '');
    setRecipientPhone(currentCustomer?.mobile || '');
    setDivision('Dhaka');
    setDistrict('Dhaka');
    setUpazila('Dhanmondi');
    setFullAddress('');
    setPostalCode('');
    setIsDefaultAddr(visibleSavedAddresses.length === 0);
    setAddressNotice(null);
    setShowAddressModal(true);
  };

  const handleOpenEditModal = (addr: DeliveryAddress) => {
    setEditingAddressId(addr.id);
    setAddressFormError(null);
    setAddrLabel(
      addr.label === 'Home' || addr.label === 'Office' || addr.label === 'Other'
        ? addr.label
        : 'Home'
    );
    setRecipientName(addr.recipientName || currentCustomer?.name || '');
    setRecipientPhone(addr.recipientPhone || currentCustomer?.mobile || '');

    const div = addr.division && BANGLADESH_LOCATIONS[addr.division] ? addr.division : 'Dhaka';
    const dist =
      addr.district && BANGLADESH_LOCATIONS[div]?.districts[addr.district]
        ? addr.district
        : Object.keys(BANGLADESH_LOCATIONS[div]?.districts || {})[0] || 'Dhaka';
    const upz = addr.upazila || BANGLADESH_LOCATIONS[div]?.districts[dist]?.upazilas[0] || 'Dhanmondi';

    setDivision(div);
    setDistrict(dist);
    setUpazila(upz);
    setFullAddress(addr.fullAddress || '');
    setPostalCode(addr.postalCode || '');
    setIsDefaultAddr(Boolean(addr.isDefault));
    setAddressNotice(null);
    setShowAddressModal(true);
  };

  const handleSaveAddress = (e: React.FormEvent) => {
    e.preventDefault();
    setAddressFormError(null);
    if (!fullAddress.trim()) {
      setAddressFormError(t('অনুগ্রহ করে সম্পূর্ণ ঠিকানা লিখুন।', 'Please enter your complete street address.'));
      return;
    }

    const cleanPhone =
      cleanBDPhoneNumber(recipientPhone) || cleanBDPhoneNumber(currentCustomer?.mobile || '');
    if (cleanPhone && !isValidBDMobileNumber(cleanPhone)) {
      setAddressFormError(
        getBDPhoneValidationError(cleanPhone) ||
          t('অনুগ্রহ করে সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (০১৩–০১৯)।', 'Please enter a valid 11-digit mobile number starting with 013 to 019.')
      );
      return;
    }

    if (editingAddressId) {
      const updatedAddr: DeliveryAddress = {
        id: editingAddressId,
        label: addrLabel,
        recipientName: recipientName.trim() || currentCustomer?.name || 'Customer',
        recipientPhone: cleanPhone,
        division,
        district,
        upazila,
        fullAddress: fullAddress.trim(),
        postalCode: postalCode.trim() || undefined,
        isDefault: isDefaultAddr,
      };
      const otherAddrs = savedAddresses.filter((a) => a.id !== editingAddressId);
      if (findMatchingAddress(otherAddrs, updatedAddr)) {
        setAddressFormError('এই ঠিকানা আগেই সেভ করা আছে');
        return;
      }
      if (onUpdateAddress) onUpdateAddress(updatedAddr);
      else onAddAddress(updatedAddr);
    } else {
      const newAddr: DeliveryAddress = {
        id: 'addr-' + Date.now(),
        label: addrLabel,
        recipientName: recipientName.trim() || currentCustomer?.name || 'Customer',
        recipientPhone: cleanPhone,
        division,
        district,
        upazila,
        fullAddress: fullAddress.trim(),
        postalCode: postalCode.trim() || undefined,
        isDefault: visibleSavedAddresses.length === 0 || isDefaultAddr,
      };
      if (findMatchingAddress(savedAddresses, newAddr)) {
        setAddressFormError(null);
        setAddressNotice('এই ঠিকানা আগেই সেভ করা আছে');
        setShowAddressModal(false);
        setEditingAddressId(null);
        setFullAddress('');
        setPostalCode('');
        return;
      }
      onAddAddress(newAddr);
    }

    setAddressNotice(null);
    setShowAddressModal(false);
    setEditingAddressId(null);
    setFullAddress('');
    setPostalCode('');
  };

  const [isSyncing, setIsSyncing] = useState(false);
  const [dbSyncedOrders, setDbSyncedOrders] = useState<Order[]>([]);

  const handleManualSync = async () => {
    if (!currentCustomer) return;
    setIsSyncing(true);
    try {
      const fresh = await fetchCustomerOrdersFromDB(currentCustomer);
      if (Array.isArray(fresh)) setDbSyncedOrders(fresh);
    } catch {}
    finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    if (!currentCustomer) {
      setDbSyncedOrders([]);
      return;
    }
    let isMounted = true;
    const syncCustomerOrders = async () => {
      try {
        const fresh = await fetchCustomerOrdersFromDB(currentCustomer);
        if (isMounted && Array.isArray(fresh)) setDbSyncedOrders(fresh);
      } catch {}
    };
    syncCustomerOrders();
    window.addEventListener('kenax_order_placed', syncCustomerOrders);
    return () => {
      isMounted = false;
      window.removeEventListener('kenax_order_placed', syncCustomerOrders);
    };
  }, [currentCustomer?.id, currentCustomer?.email, currentCustomer?.mobile]);

  const allOrdersPool = useMemo(() => {
    const map = new Map<string, Order>();
    (orders || []).forEach((o) => {
      if (o && o.id) map.set(o.id, o);
    });
    (dbSyncedOrders || []).forEach((o) => {
      if (o && o.id) map.set(o.id, o);
    });
    return Array.from(map.values());
  }, [orders, dbSyncedOrders]);

  const customerOrders = useMemo(() => {
    if (!currentCustomer) return [];
    return allOrdersPool
      .filter((o) => {
        if (!o) return false;
        const emailMatch = Boolean(
          o.customerEmail &&
            currentCustomer.email &&
            o.customerEmail.trim().toLowerCase() === currentCustomer.email.trim().toLowerCase()
        );
        const cPhone = normalizePhoneNumber(currentCustomer.mobile || currentCustomer.phone);
        const oPhone = normalizePhoneNumber(
          o.customerMobile || (o as any).customerPhone || (o as any).phone || (o as any).mobile
        );
        const dPhone = normalizePhoneNumber(o.deliveryMobile);
        const phoneMatch = Boolean(
          cPhone &&
            (oPhone === cPhone ||
              dPhone === cPhone ||
              (cPhone.length >= 10 &&
                (oPhone.endsWith(cPhone.slice(-10)) || dPhone.endsWith(cPhone.slice(-10)))) ||
              (oPhone.length >= 10 && cPhone.endsWith(oPhone.slice(-10))) ||
              (dPhone.length >= 10 && cPhone.endsWith(dPhone.slice(-10))))
        );
        const idMatch = Boolean(
          (o.customerId &&
            currentCustomer.id &&
            (o.customerId === currentCustomer.id || o.customerId === `cust-${currentCustomer.id}`)) ||
            (currentCustomer.orderIds && currentCustomer.orderIds.includes(o.id))
        );
        return Boolean(emailMatch || phoneMatch || idMatch);
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [allOrdersPool, currentCustomer]);

  const totalOrdersCount = customerOrders.length;
  const totalSpentBDT = customerOrders.reduce((sum, o) => sum + (o?.totalAmount || 0), 0);
  const deliveredOrdersCount = customerOrders.filter(
    (o) => o?.orderStatus === 'Delivered' || o?.orderStatus === 'Completed'
  ).length;
  const activeShipmentsCount = customerOrders.filter(
    (o) =>
      o?.orderStatus === 'Processing' ||
      o?.orderStatus === 'Shipped' ||
      o?.orderStatus === 'Pending' ||
      o?.orderStatus === 'Confirmed'
  ).length;

  const allStatsZero =
    totalOrdersCount === 0 && totalSpentBDT === 0 && deliveredOrdersCount === 0 && activeShipmentsCount === 0;

  const totalCartCount = (cart || []).reduce((sum, i) => sum + i.quantity, 0);
  const totalCartValue = (cart || []).reduce((sum, i) => sum + i.price * i.quantity, 0);

  const popularProducts = useMemo(
    () =>
      products
        .filter((p) => p && p.status !== 'draft' && p.status !== 'archived' && p.stock > 0)
        .slice(0, 4),
    [products]
  );

  const initials = currentCustomer?.name
    ? currentCustomer.name
        .split(' ')
        .filter(Boolean)
        .map((n) => n[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : 'KB';

  const recentActivityLine =
    customerOrders.length > 0
      ? t(
          `সর্বশেষ অর্ডার #${customerOrders[0].id} • ${customerOrders[0].orderStatus}`,
          `Latest order #${customerOrders[0].id} • ${customerOrders[0].orderStatus}`
        )
      : wishlist.length > 0
      ? t(
          `আপনার উইশলিস্টে ${wishlist.length}টি পছন্দের পণ্য সংরক্ষিত আছে।`,
          `You have ${wishlist.length} saved item${wishlist.length === 1 ? '' : 's'} in your wishlist.`
        )
      : t('এখনও কোনো অর্ডার কার্যক্রম নেই — শপ থেকে প্রথম অর্ডার করুন।', 'No recent orders yet — explore our collection to get started.');

  return (
    <div className="bg-[#FAF6F0] py-6 sm:py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-6 sm:space-y-8">
        {/* 1. Profile Header Card */}
        {currentCustomer ? (
          <div className="bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] p-6 sm:p-8 space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-[#0E6B5C] text-white flex items-center justify-center sf-serif text-xl sm:text-2xl font-bold shrink-0">
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="sf-serif text-2xl sm:text-3xl font-bold text-[#1B1B1B] truncate">
                      {currentCustomer.name}
                    </h1>
                    {deliveredOrdersCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E7A46]">
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>{t('ভেরিফায়েড ক্রেতা', 'Verified')}</span>
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm text-[#5C5A57] mt-1">
                    {currentCustomer.email && (
                      <span className="inline-flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-[#0E6B5C]" />
                        {currentCustomer.email}
                      </span>
                    )}
                    {(currentCustomer.mobile || currentCustomer.phone) && (
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-[#0E6B5C]" />
                        {currentCustomer.mobile || currentCustomer.phone}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Your Recent Activity Line */}
            <p className="text-xs sm:text-sm text-[#5C5A57] pt-3 border-t border-[#EDE7DD]">
              <strong className="text-[#1B1B1B]">{t('আপনার সাম্প্রতিক কার্যক্রম:', 'Your recent activity:')}</strong>{' '}
              {recentActivityLine}
            </p>

            {/* Stat Row — Replace all-zero stat tiles with Warm Welcome Card */}
            {allStatsZero ? (
              <div className="p-5 sm:p-6 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="sf-serif text-base sm:text-lg font-bold text-[#1B1B1B]">
                  {t(
                    'স্বাগতম — আপনার প্রথম অর্ডার মাত্র এক ক্লিক দূরে।',
                    'Welcome — your first order is one tap away.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('shop')}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0"
                >
                  <span>{t('শপ দেখুন', 'Shop Now')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white border border-[#EDE7DD] rounded-xl p-4">
                  <span className="text-xs text-[#5C5A57] block">{t('মোট অর্ডার', 'Total Orders')}</span>
                  <span className="sf-serif text-2xl font-bold text-[#0E6B5C] mt-1 block">
                    {totalOrdersCount}
                  </span>
                </div>
                <div className="bg-white border border-[#EDE7DD] rounded-xl p-4">
                  <span className="text-xs text-[#5C5A57] block">{t('মোট খরচ', 'Total Spent')}</span>
                  <span className="sf-serif text-2xl font-bold text-[#0E6B5C] mt-1 block">
                    ৳{totalSpentBDT.toLocaleString('en-BD')}
                  </span>
                </div>
                <div className="bg-white border border-[#EDE7DD] rounded-xl p-4">
                  <span className="text-xs text-[#5C5A57] block">{t('ডেলিভারি সম্পন্ন', 'Delivered')}</span>
                  <span className="sf-serif text-2xl font-bold text-[#0E6B5C] mt-1 block">
                    {deliveredOrdersCount}
                  </span>
                </div>
                <div className="bg-white border border-[#EDE7DD] rounded-xl p-4">
                  <span className="text-xs text-[#5C5A57] block">{t('চলমান অর্ডার', 'In Transit')}</span>
                  <span className="sf-serif text-2xl font-bold text-[#0E6B5C] mt-1 block">
                    {activeShipmentsCount}
                  </span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] p-8 text-center space-y-4">
            <h1 className="sf-serif text-2xl sm:text-3xl font-bold text-[#1B1B1B]">
              {t('আমার অ্যাকাউন্ট', 'My Account')}
            </h1>
            <p className="text-sm text-[#5C5A57] max-w-md mx-auto">
              {t('অর্ডার ইতিহাস, সংরক্ষিত ঠিকানা এবং উইশলিস্ট দেখতে লগইন করুন।', 'Sign in to view your orders, saved addresses, and wishlist.')}
            </p>
            <button
              type="button"
              onClick={() => (onOpenCustomerAuth ? onOpenCustomerAuth() : onNavigate('login'))}
              className="px-7 py-3 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {t('লগইন / রেজিস্টার', 'Sign In / Register')}
            </button>
          </div>
        )}

        {/* 2. Section Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-1">
          {[
            { id: 'orders' as const, label: t('অর্ডারসমূহ', 'Orders'), count: customerOrders.length, icon: Package },
            { id: 'cart' as const, label: t('কার্ট', 'Cart'), count: totalCartCount, icon: ShoppingCart },
            { id: 'addresses' as const, label: t('ঠিকানা', 'Addresses'), count: visibleSavedAddresses.length, icon: MapPin },
            { id: 'wishlist' as const, label: t('উইশলিস্ট', 'Wishlist'), count: wishlist.length, icon: Heart },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabSwitch(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#0E6B5C] text-white'
                    : 'bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
                <span className="text-[11px] opacity-85">({tab.count})</span>
              </button>
            );
          })}

          {currentCustomer && (
            <button
              type="button"
              onClick={handleManualSync}
              disabled={isSyncing}
              className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-[#EDE7DD] hover:border-[#0E6B5C] text-xs font-semibold text-[#5C5A57] hover:text-[#0E6B5C] transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{t('রিফ্রেশ', 'Refresh')}</span>
            </button>
          )}
        </div>

        {/* 3. Tab Panels */}
        {activeTab === 'orders' && (
          <div className="space-y-6">
            {customerOrders.length === 0 ? (
              <div className="bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] p-6 sm:p-10 space-y-8">
                <div className="text-center space-y-4 max-w-md mx-auto">
                  <div className="w-48 aspect-[4/3] mx-auto rounded-xl overflow-hidden border border-[#EDE7DD] bg-[#FAF6F0]">
                    <img
                      src={emptyCartFlatlayImg}
                      alt={t('কোনো অর্ডার নেই', 'No orders yet')}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <h2 className="sf-serif text-xl sm:text-2xl font-bold text-[#1B1B1B]">
                    {t('এখনও কোনো অর্ডার করা হয়নি', 'No orders yet')}
                  </h2>
                  <p className="text-sm text-[#5C5A57]">
                    {t(
                      'পছন্দের পোশাক ও নিত্যপ্রয়োজনীয় পণ্য অর্ডার করুন ক্যাশ অন ডেলিভারিতে।',
                      'Browse our curated fashion and home essentials with nationwide Cash on Delivery.'
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('shop')}
                    className="px-7 py-3 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {t('শপ দেখুন', 'Shop Collection')}
                  </button>
                </div>

                {/* Popular This Week Strip */}
                {popularProducts.length > 0 && (
                  <div className="pt-6 border-t border-[#EDE7DD] space-y-4">
                    <h3 className="sf-serif text-lg font-bold text-[#1B1B1B]">
                      {t('এই সপ্তাহের জনপ্রিয়', 'Popular this week')}
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                      {popularProducts.map((prod) => (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => onSelectProduct?.(prod)}
                          className="text-left bg-[#FAF6F0] rounded-xl border border-[#EDE7DD] hover:border-[#0E6B5C] overflow-hidden transition-colors cursor-pointer"
                        >
                          <div className="aspect-square bg-white overflow-hidden">
                            <img
                              src={
                                prod.images?.[0]
                                  ? getOptimizedImageUrl(prod.images[0], 400)
                                  : emptyCartFlatlayImg
                              }
                              alt={prod.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => handleImageError(e, emptyCartFlatlayImg)}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="p-3 space-y-1">
                            <p className="text-xs font-semibold text-[#1B1B1B] line-clamp-1">
                              {language === 'bn' && prod.banglaName ? prod.banglaName : prod.name}
                            </p>
                            <p className="text-xs font-bold text-[#0E6B5C]">
                              ৳{(prod.price || 0).toLocaleString('en-BD')}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {customerOrders.map((order) => (
                  <div
                    key={order.id}
                    className="bg-white rounded-xl border border-[#EDE7DD] hover:border-[#0E6B5C]/45 hover:bg-[#F5FBF9]/70 shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] hover:shadow-[0_8px_24px_-6px_rgba(14,107,92,0.14)] transition-all duration-150 p-5 sm:p-6 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EDE7DD]">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span
                          onClick={() => onTrackOrder(order)}
                          className="cursor-pointer inline-flex items-center"
                        >
                          <ClickableOrderId
                            orderId={order.id}
                            className="sf-serif text-base font-bold text-[#0E6B5C]"
                          />
                        </span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-[#ECF5F3] text-[#0E6B5C] text-xs font-semibold">
                          {order.orderStatus}
                        </span>
                      </div>
                      <span className="text-xs text-[#9A968F]">
                        {order.createdAt ? new Date(order.createdAt).toLocaleDateString('en-GB') : ''}
                      </span>
                    </div>

                    <div className="divide-y divide-[#EDE7DD]">
                      {(order.items || []).map((item, idx) => (
                        <div key={`${item.productId}-${idx}`} className="py-2.5 flex items-center gap-3">
                          <CartItemImage item={item} sizeClassName="w-14 h-14" />
                          <div className="flex-1 min-w-0">
                            <p className="text-xs sm:text-sm font-semibold text-[#1B1B1B] truncate">
                              {item.productName}
                            </p>
                            <p className="text-[11px] text-[#5C5A57]">
                              {t('পরিমাণ:', 'Qty:')} {item.quantity}
                              {formatOrderItemVariantLabel(item) ? ` • ${formatOrderItemVariantLabel(item)}` : ''}
                            </p>
                          </div>
                          <span className="text-xs sm:text-sm font-bold text-[#1B1B1B]">
                            ৳{(item.price * item.quantity).toLocaleString('en-BD')}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#EDE7DD]">
                      <div className="text-sm">
                        <span className="text-[#5C5A57]">{t('মোট:', 'Total:')} </span>
                        <strong className="sf-serif text-lg text-[#1B1B1B]">
                          ৳{(order.totalAmount || 0).toLocaleString('en-BD')}
                        </strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => onTrackOrder(order)}
                        className="px-5 py-2 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        {t('অর্ডার ট্র্যাক করুন', 'Track Order')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'cart' && (
          <div className="bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] p-6 space-y-5">
            {cart.length === 0 ? (
              <div className="text-center py-8 space-y-4">
                <div className="w-44 aspect-[4/3] mx-auto rounded-xl overflow-hidden border border-[#EDE7DD]">
                  <img src={emptyCartFlatlayImg} alt="Empty Cart" className="w-full h-full object-cover" />
                </div>
                <h2 className="sf-serif text-xl font-bold text-[#1B1B1B]">
                  {t('আপনার কার্ট খালি', 'Your cart is empty')}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('shop')}
                  className="px-6 py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-sm font-semibold cursor-pointer"
                >
                  {t('শপ দেখুন', 'Shop New Arrivals')}
                </button>
              </div>
            ) : (
              <>
                <div className="divide-y divide-[#EDE7DD]">
                  {cart.map((item, idx) => {
                    const variantLabel = formatOrderItemVariantLabel(item);
                    return (
                    <div key={`${item.productId}-${item.variantId || item.variant || ''}-${idx}`} className="py-3.5 flex items-center gap-4">
                      <CartItemImage item={item} sizeClassName="w-16 h-16" />
                      <div className="flex-1 min-w-0">
                        <h3 className="text-sm font-semibold text-[#1B1B1B] truncate">{item.productName}</h3>
                        {variantLabel && (
                          <p className="text-[11px] text-[#5C5A57] truncate mt-0.5">{variantLabel}</p>
                        )}
                        <p className="text-xs text-[#0E6B5C] font-bold mt-0.5">
                          ৳{(item.price * item.quantity).toLocaleString('en-BD')}
                        </p>
                      </div>
                      {onUpdateCartQuantity && (
                        <div className="inline-flex items-center rounded-xl border border-[#EDE7DD] bg-[#FAF6F0]">
                          <button
                            type="button"
                            onClick={() => onUpdateCartQuantity(item.productId, item.quantity - 1, item.variant)}
                            className="px-2.5 py-1 text-xs font-bold cursor-pointer"
                          >
                            -
                          </button>
                          <span className="px-2 text-xs font-bold">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => onUpdateCartQuantity(item.productId, item.quantity + 1, item.variant)}
                            className="px-2.5 py-1 text-xs font-bold cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      )}
                      {onRemoveCartItem && (
                        <button
                          type="button"
                          onClick={() => onRemoveCartItem(item.productId, item.variant)}
                          className="p-2 text-[#9A968F] hover:text-[#1B1B1B] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    );
                  })}
                </div>

                <div className="pt-4 border-t border-[#EDE7DD] flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div>
                    <span className="text-xs text-[#5C5A57]">{t('মোট মূল্য:', 'Subtotal:')} </span>
                    <span className="sf-serif text-xl font-bold text-[#0E6B5C]">
                      ৳{totalCartValue.toLocaleString('en-BD')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => (onOpenCheckout ? onOpenCheckout() : onNavigate('checkout'))}
                    className="w-full sm:w-auto px-7 py-3 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-sm font-semibold cursor-pointer"
                  >
                    {t('অর্ডার কনফার্ম করুন', 'Proceed to Checkout')}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'addresses' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="sf-serif text-xl font-bold text-[#1B1B1B]">
                {t('সংরক্ষিত ঠিকানা', 'Saved Addresses')}
              </h2>
              <button
                type="button"
                onClick={handleOpenAddModal}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t('নতুন ঠিকানা যোগ করুন', 'Add Address')}</span>
              </button>
            </div>

            {addressNotice && (
              <div
                role="status"
                className="px-3.5 py-2.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/45 text-[#9A3412] text-xs font-semibold flex items-center justify-between gap-2"
              >
                <span>{addressNotice}</span>
                <button
                  type="button"
                  onClick={() => setAddressNotice(null)}
                  className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                  aria-label={t('বন্ধ করুন', 'Close')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {visibleSavedAddresses.length === 0 ? (
              <div className="bg-white rounded-xl border border-[#EDE7DD] p-8 text-center space-y-3">
                <p className="text-sm text-[#5C5A57]">
                  {t('এখনও কোনো ঠিকানা সংরক্ষণ করা হয়নি।', 'No saved addresses yet.')}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visibleSavedAddresses.map((addr) => {
                  const isConfirming = confirmDeleteId === addr.id;
                  const typeLabel = getAddressTypeLabel(addr.label, language === 'bn');
                  const rawLblLow = String(addr.label || '').trim().toLowerCase();
                  const recipient = String(
                    addr.recipientName || addr.fullName || currentCustomer?.name || ''
                  ).trim();
                  const maskedPhone = maskPhoneForDisplay(
                    addr.recipientPhone || addr.mobileNumber || ''
                  );
                  const shortLine = formatShortAddressLine(addr);

                  return (
                    <div
                      key={addr.id}
                      className="bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] p-5 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0E6B5C]">
                            {rawLblLow === 'office' || rawLblLow === 'অফিস' ? (
                              <Briefcase className="w-3.5 h-3.5" />
                            ) : rawLblLow === 'home' || rawLblLow === 'বাসা' ? (
                              <Home className="w-3.5 h-3.5" />
                            ) : (
                              <MapPin className="w-3.5 h-3.5" />
                            )}
                            <span>{typeLabel}</span>
                          </span>
                          {addr.isDefault && (
                            <span className="px-2 py-0.5 rounded-md bg-[#ECF5F3] text-[#0E6B5C] text-[10px] font-bold">
                              {t('ডিফল্ট', 'Default')}
                            </span>
                          )}
                        </div>
                        {recipient && <p className="text-sm font-bold text-[#1B1B1B]">{recipient}</p>}
                        {maskedPhone && (
                          <p className="text-xs font-mono text-[#5C5A57] tabular-nums">{maskedPhone}</p>
                        )}
                        <p className="text-xs text-[#5C5A57] leading-relaxed break-words">
                          {shortLine}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EDE7DD]">
                        {isConfirming ? (
                          <>
                            <span className="text-xs font-semibold text-[#9A3412]">
                              {t('মুছে ফেলবেন?', 'Delete address?')}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-3 py-1.5 rounded-lg border border-[#EDE7DD] text-xs font-semibold text-[#5C5A57] hover:text-[#1B1B1B] cursor-pointer"
                              >
                                {t('না', 'Cancel')}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (addr.id) onDeleteAddress(addr.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold cursor-pointer"
                              >
                                {t('হ্যাঁ, মুছুন', 'Delete')}
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(addr)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] text-xs font-semibold cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>{t('এডিট', 'Edit')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(addr.id || null)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#EDE7DD] text-[#5C5A57] hover:text-[#B91C1C] text-xs font-semibold cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{t('মুছুন', 'Delete')}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'wishlist' && (
          <div className="space-y-4">
            {wishlist.length === 0 ? (
              <div className="bg-white rounded-xl border border-[#EDE7DD] p-10 text-center space-y-4">
                <h2 className="sf-serif text-xl font-bold text-[#1B1B1B]">
                  {t('আপনার উইশলিস্ট খালি', 'Your wishlist is empty')}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('shop')}
                  className="px-6 py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-sm font-semibold cursor-pointer"
                >
                  {t('পণ্য দেখুন', 'Browse Products')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {wishlist.map((prod) => (
                  <div
                    key={prod.id}
                    className="bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] overflow-hidden flex flex-col justify-between"
                  >
                    <div
                      onClick={() => onSelectProduct?.(prod)}
                      className="aspect-square bg-[#FAF6F0] cursor-pointer overflow-hidden"
                    >
                      <img
                        src={
                          prod.images?.[0]
                            ? getOptimizedImageUrl(prod.images[0], 500)
                            : emptyCartFlatlayImg
                        }
                        alt={prod.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => handleImageError(e, emptyCartFlatlayImg)}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-3.5 space-y-2.5">
                      <h3
                        onClick={() => onSelectProduct?.(prod)}
                        className="text-xs sm:text-sm font-semibold text-[#1B1B1B] line-clamp-2 cursor-pointer"
                      >
                        {language === 'bn' && prod.banglaName ? prod.banglaName : prod.name}
                      </h3>
                      <p className="text-sm font-bold text-[#0E6B5C]">
                        ৳{(prod.price || 0).toLocaleString('en-BD')}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => (onBuyNow ? onBuyNow(prod, 1) : onAddToCart?.(prod, 1))}
                          className="flex-1 py-2 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-xs font-semibold cursor-pointer"
                        >
                          {t('অর্ডার করুন', 'Order')}
                        </button>
                        {onToggleWishlist && (
                          <button
                            type="button"
                            onClick={() => onToggleWishlist(prod)}
                            className="p-2 rounded-xl border border-[#EDE7DD] text-[#5C5A57] hover:text-[#1B1B1B] cursor-pointer"
                            aria-label="Remove from wishlist"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {/* 4. Account Preferences & Session Footer (Language Switcher + Safe Bottom Logout) */}
        <div
          data-testid="profile-account-footer"
          className="bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
        >
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#1B1B1B]">
              <Globe className="w-4 h-4 text-[#0E6B5C] shrink-0" />
              <span>{t('ভাষা পরিবর্তন', 'Language')}</span>
            </span>
            <div
              data-testid="profile-language-switcher"
              role="group"
              aria-label={t('ভাষা পরিবর্তন করুন', 'Switch language')}
              className="inline-flex items-center p-1 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD]"
            >
              <button
                type="button"
                onClick={() => setLanguage('bn')}
                aria-pressed={language === 'bn'}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  language === 'bn'
                    ? 'bg-[#0E6B5C] text-white'
                    : 'text-[#5C5A57] hover:text-[#1B1B1B]'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => setLanguage('en')}
                aria-pressed={language === 'en'}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  language === 'en'
                    ? 'bg-[#0E6B5C] text-white'
                    : 'text-[#5C5A57] hover:text-[#1B1B1B]'
                }`}
              >
                English
              </button>
            </div>
          </div>

          {currentCustomer && onLogout && (
            <button
              type="button"
              data-testid="profile-logout-btn"
              onClick={onLogout}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white border-[1.5px] border-red-200 text-red-600 hover:bg-red-50 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{t('লগ আউট', 'Log Out')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Add / Edit Address Modal */}
      {showAddressModal && (
        <div
          onClick={() => setShowAddressModal(false)}
          className="fixed inset-0 z-50 bg-[#1B1B1B]/45 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-xl border border-[#EDE7DD] shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 bg-[#FAF6F0] border-b border-[#EDE7DD] flex items-center justify-between">
              <h3 className="sf-serif text-lg font-bold text-[#1B1B1B]">
                {editingAddressId
                  ? t('ঠিকানা সম্পাদনা করুন', 'Edit Address')
                  : t('নতুন ডেলিভারি ঠিকানা', 'Add Delivery Address')}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddressModal(false)}
                className="p-1 text-[#5C5A57] hover:text-[#1B1B1B] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAddress} className="p-6 space-y-4 text-sm">
              {addressFormError && (
                <div className="p-3 rounded-xl bg-[#FDF5E4] border border-[#E9A426]/50 text-[#1B1B1B] text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-[#9A6708] shrink-0" />
                  <span>{addressFormError}</span>
                </div>
              )}

              <div className="flex gap-2">
                {(['Home', 'Office', 'Other'] as const).map((lbl) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => setAddrLabel(lbl)}
                    className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      addrLabel === lbl
                        ? 'bg-[#0E6B5C] text-white'
                        : 'bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C]'
                    }`}
                  >
                    {lbl === 'Home' ? t('বাসা', 'Home') : lbl === 'Office' ? t('অফিস', 'Office') : t('অন্যান্য', 'Other')}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1B1B1B] mb-1">
                    {t('প্রাপকের নাম', 'Recipient Name')}
                  </label>
                  <input
                    type="text"
                    required
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1B1B1B] mb-1">
                    {t('মোবাইল নম্বর', 'Mobile Number')}
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={11}
                    required
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(cleanBDPhoneNumber(e.target.value))}
                    placeholder="017XXXXXXXX"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1B1B1B] mb-1">
                    {t('বিভাগ', 'Division')}
                  </label>
                  <select
                    value={division}
                    onChange={(e) => handleDivisionChange(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                  >
                    {Object.keys(BANGLADESH_LOCATIONS).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1B1B1B] mb-1">
                    {t('জেলা', 'District')}
                  </label>
                  <select
                    value={district}
                    onChange={(e) => handleDistrictChange(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                  >
                    {availableDistricts.map((dist) => (
                      <option key={dist} value={dist}>
                        {dist}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1B1B1B] mb-1">
                    {t('থানা / উপজেলা', 'Area / Thana')}
                  </label>
                  <select
                    value={upazila}
                    onChange={(e) => setUpazila(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                  >
                    {availableUpazilas.map((upz) => (
                      <option key={upz} value={upz}>
                        {upz}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1B1B1B] mb-1">
                  {t('সম্পূর্ণ ডেলিভারি ঠিকানা', 'Full Street Address')} *
                </label>
                <textarea
                  rows={2}
                  required
                  value={fullAddress}
                  onChange={(e) => setFullAddress(e.target.value)}
                  placeholder={t('বাসা নং, রোড নং, এলাকার নাম...', 'House, road, landmark...')}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1B1B1B] mb-1">
                  {t('পোস্ট কোড (ঐচ্ছিক)', 'Postal Code (Optional)')}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value.replace(/[^\d০-৯]/g, ''))}
                  placeholder="1207"
                  className="w-full sm:w-40 px-3 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-xs text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C]"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[#5C5A57] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isDefaultAddr}
                  onChange={(e) => setIsDefaultAddr(e.target.checked)}
                  className="w-4 h-4 accent-[#0E6B5C]"
                />
                <span>{t('ডিফল্ট ডেলিভারি ঠিকানা হিসেবে সেট করুন', 'Set as default delivery address')}</span>
              </label>

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                {t('ঠিকানা সংরক্ষণ করুন', 'Save Address')}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
