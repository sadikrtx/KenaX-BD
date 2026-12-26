import React, { useState } from 'react';
import {
  Mail,
  Phone,
  MapPin,
  Clock,
  Send,
  CheckCircle2,
  MessageCircle,
  ExternalLink,
} from 'lucide-react';
import { SiteSettings, Product, CategoryItem } from '../types';
import {
  cleanBDPhoneNumber,
  isValidBDMobileNumber,
  getBDPhoneValidationError,
} from '../utils/phoneUtils';
import { getStoreContactInfo } from '../utils/storefrontHelpers';
import { getUnifiedDeliverySettings } from '../utils/deliveryZoneHelper';
import { useLanguage } from '../context/LanguageContext';
import { resolvePageBlocks, DEFAULT_CONTACT_FORM_FIELDS, type StorePageBlock } from '../utils/storePageBuilder';
import { StorefrontContentBlock } from './StorefrontContentBlock';
import { trackPixelContact } from '../utils/pixelTracker';
import showroomImg from '../assets/images/contact_dhaka_showroom_1795335564305.jpg';

interface ContactViewProps {
  siteSettings?: SiteSettings;
  products?: Product[];
  categories?: CategoryItem[];
  wishlist?: Product[];
  onNavigate?: (view: string, subtab?: string) => void;
  onSelectCategory?: (cat: string) => void;
  onOpenProductDetail?: (product: Product) => void;
  onAddToCart?: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onBuyNow?: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onToggleWishlist?: (product: Product) => void;
}

export const ContactView: React.FC<ContactViewProps> = ({
  siteSettings,
  products = [],
  categories = [],
  wishlist = [],
  onNavigate,
  onSelectCategory,
  onOpenProductDetail,
  onAddToCart,
  onBuyNow,
  onToggleWishlist,
}) => {
  const { t } = useLanguage();
  const contactBlocks = React.useMemo(
    () => resolvePageBlocks('contact', siteSettings).filter((b) => b.enabled !== false),
    [siteSettings]
  );
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [isSent, setIsSent] = useState(false);
  const [phoneError, setPhoneError] = useState('');

  const contact = getStoreContactInfo(siteSettings);
  const delivery = getUnifiedDeliverySettings(siteSettings);
  const waHref = contact.whatsappHref || 'https://wa.me/8801887713212';
  const hours = siteSettings?.supportHours || t('সকাল ৯টা – রাত ১০টা (প্রতিদিন)', '9:00 AM – 10:00 PM (Every Day)');
  const subDhakaPartBn =
    delivery.subDhakaFee > 0 &&
    delivery.subDhakaFee !== delivery.insideDhakaFee &&
    delivery.subDhakaFee !== delivery.outsideDhakaFee
      ? ` • ঢাকার পার্শ্ববর্তী এলাকা ৳${delivery.subDhakaFee}`
      : '';
  const subDhakaPartEn =
    delivery.subDhakaFee > 0 &&
    delivery.subDhakaFee !== delivery.insideDhakaFee &&
    delivery.subDhakaFee !== delivery.outsideDhakaFee
      ? ` • Sub-Dhaka ৳${delivery.subDhakaFee}`
      : '';
  const freePartBn =
    delivery.freeDeliveryThreshold > 0
      ? ` • ৳${delivery.freeDeliveryThreshold.toLocaleString('en-BD')}+ ফ্রি ডেলিভারি`
      : '';
  const freePartEn =
    delivery.freeDeliveryThreshold > 0
      ? ` • Free over ৳${delivery.freeDeliveryThreshold.toLocaleString('en-BD')}`
      : '';
  const deliveryText =
    siteSettings?.nationwideDeliveryText ||
    t(
      `ঢাকার ভিতরে ৳${delivery.insideDhakaFee} (২৪–৪৮ ঘণ্টা)${subDhakaPartBn} • ঢাকার বাইরে ৳${delivery.outsideDhakaFee} (৩–৫ দিন)${freePartBn}`,
      `Inside Dhaka ৳${delivery.insideDhakaFee} (${delivery.deliveryTimeInside})${subDhakaPartEn} • Outside Dhaka ৳${delivery.outsideDhakaFee} (${delivery.deliveryTimeOutside})${freePartEn}`
    );

  const [lastSubmittedSummary, setLastSubmittedSummary] = useState<{
    destination?: string;
    whatsappHref?: string;
    mailtoHref?: string;
  } | null>(null);

  const handleSubmit = (e: React.FormEvent, block?: StorePageBlock) => {
    e.preventDefault();
    setPhoneError('');
    const fieldsMap = {
      ...DEFAULT_CONTACT_FORM_FIELDS,
      ...(block?.contactFields || {}),
    };

    if (fieldsMap.name.show && fieldsMap.name.required && !name.trim()) return;
    if (fieldsMap.phone.show && fieldsMap.phone.required && !phone.trim()) return;
    if (fieldsMap.email.show && fieldsMap.email.required && !email.trim()) return;
    if (fieldsMap.subject.show && fieldsMap.subject.required && !subject.trim()) return;
    if (fieldsMap.message.show && fieldsMap.message.required && !message.trim()) return;

    if (fieldsMap.phone.show && phone.trim()) {
      const cleaned = cleanBDPhoneNumber(phone);
      if (!isValidBDMobileNumber(cleaned)) {
        setPhoneError(
          getBDPhoneValidationError(cleaned) ||
            t('অনুগ্রহ করে সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (০১৩–০১৯)।', 'Please enter a valid 11-digit mobile number starting with 013 to 019.')
        );
        return;
      }
    }

    const dest = (block?.contactDestination || '').trim();
    let waLink: string | undefined;
    let mailtoLink: string | undefined;
    if (dest) {
      const msgLines = [
        name.trim() ? `নাম: ${name.trim()}` : '',
        phone.trim() ? `মোবাইল: ${phone.trim()}` : '',
        email.trim() ? `ইমেইল: ${email.trim()}` : '',
        subject.trim() ? `বিষয়: ${subject.trim()}` : '',
        message.trim() ? `মেসেজ: ${message.trim()}` : '',
      ].filter(Boolean).join('\n');
      if (dest.includes('@')) {
        mailtoLink = `mailto:${dest}?subject=${encodeURIComponent(subject.trim() || 'কাস্টমার মেসেজ')}&body=${encodeURIComponent(msgLines)}`;
      } else {
        const digits = dest.replace(/[^0-9]/g, '');
        if (digits.length >= 7) {
          const bdDigits = digits.startsWith('88') ? digits : digits.startsWith('0') ? `88${digits}` : digits;
          waLink = `https://wa.me/${bdDigits}?text=${encodeURIComponent(msgLines)}`;
        }
      }
    }

    setLastSubmittedSummary(
      dest ? { destination: dest, whatsappHref: waLink, mailtoHref: mailtoLink } : null
    );
    try {
      trackPixelContact('lead_form', subject.trim() || 'Contact Form', siteSettings);
    } catch {}
    setIsSent(true);
    setTimeout(() => {
      setName('');
      setPhone('');
      setEmail('');
      setSubject('');
      setMessage('');
      setPhoneError('');
    }, 400);
  };

  const renderDetailsCard = (block: StorePageBlock, colSpanClass: string) => {
    const resolvedAddress = (block.useStoreNative ? contact.address : block.address ?? contact.address ?? '').trim();
    const resolvedPhone = (block.useStoreNative ? contact.phone : block.phone ?? contact.phone ?? '').trim();
    const resolvedPhoneRaw = resolvedPhone.replace(/[^0-9+]/g, '');
    const resolvedSecondaryPhone = (block.useStoreNative ? contact.secondaryPhone : block.secondaryPhone ?? contact.secondaryPhone ?? '').trim();
    const resolvedEmail = (block.useStoreNative ? contact.email : block.email ?? contact.email ?? '').trim();
    const resolvedMapUrl = (block.mapUrl || '').trim();
    const resolvedNote = (block.customNote || '').trim();

    return (
      <div
        className={`${colSpanClass} bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] overflow-hidden flex flex-col justify-between`}
      >
        <div>
          <div className="aspect-[4/3] w-full overflow-hidden bg-[#FAF6F0] border-b border-[#EDE7DD]">
            <img
              src={showroomImg}
              alt={t('কেনাক্স বিডি টাঙ্গাইল শোরুম ও কাস্টমার কেয়ার', 'KenaX BD Showroom & Customer Care')}
              className="w-full h-full object-cover object-center"
            />
          </div>

          <div className="p-6 space-y-5">
            <h2 className="sf-serif text-xl font-bold text-[#1B1B1B]">
              {(block.heading || '').trim() || t('কাস্টমার কেয়ার ও শোরুম', 'Customer Care & Showroom')}
            </h2>

            <div className="space-y-4 text-xs sm:text-sm text-[#5C5A57]">
              {resolvedAddress && (
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-[#0E6B5C] shrink-0 mt-1" />
                  <div>
                    <p className="font-semibold text-[#1B1B1B]">{t('ঠিকানা', 'Address')}</p>
                    <p>{resolvedAddress}</p>
                    {resolvedMapUrl && (
                      <a
                        href={resolvedMapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[#0E6B5C] hover:underline"
                      >
                        <span>{t('ম্যাপে দেখুন', 'View on Map')}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {resolvedPhone && (
                <div className="flex items-start gap-3">
                  <Phone className="w-4 h-4 text-[#0E6B5C] shrink-0 mt-1" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[#1B1B1B]">{t('হেল্পলাইন', 'Helpline')}</p>
                    <a
                      href={`tel:${resolvedPhoneRaw}`}
                      className="block text-[#0E6B5C] font-semibold hover:underline"
                    >
                      {resolvedPhone} {contact.primaryPhoneLabel ? `(${contact.primaryPhoneLabel})` : ''}
                    </a>
                    {resolvedSecondaryPhone && (
                      <a
                        href={`tel:${resolvedSecondaryPhone.replace(/[^0-9+]/g, '')}`}
                        className="block text-[#0E6B5C] font-semibold hover:underline"
                      >
                        {resolvedSecondaryPhone}{' '}
                        {contact.secondaryPhoneLabel ? `(${contact.secondaryPhoneLabel})` : ''}
                      </a>
                    )}
                  </div>
                </div>
              )}

              {resolvedEmail && (
                <div className="flex items-start gap-3">
                  <Mail className="w-4 h-4 text-[#0E6B5C] shrink-0 mt-1" />
                  <div>
                    <p className="font-semibold text-[#1B1B1B]">{t('ইমেইল', 'Email')}</p>
                    <p>{resolvedEmail}</p>
                  </div>
                </div>
              )}

              {resolvedNote && (
                <p className="pt-2 border-t border-[#EDE7DD] text-xs sm:text-sm text-[#5C5A57] whitespace-pre-line">
                  {resolvedNote}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-[#FAF6F0] border-t border-[#EDE7DD] text-xs text-[#5C5A57]">
          <p className="font-semibold text-[#1B1B1B] mb-0.5">{t('ডেলিভারি চার্জ ও সময়', 'Delivery Coverage')}</p>
          <p>{deliveryText}</p>
        </div>
      </div>
    );
  };

  const renderFormCard = (block: StorePageBlock, colSpanClass: string) => {
    const fieldsMap = {
      ...DEFAULT_CONTACT_FORM_FIELDS,
      ...(block.contactFields || {}),
    };

    return (
      <div
        className={`${colSpanClass} bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] p-6 sm:p-8 flex flex-col justify-between`}
      >
        <div>
          <h2 className="sf-serif text-xl sm:text-2xl font-bold text-[#1B1B1B] mb-6">
            {(block.heading || '').trim() || t('আমাদের মেসেজ পাঠান', 'Send Us a Message')}
          </h2>

          {isSent ? (
            <div className="p-8 bg-[#FAF6F0] border border-[#EDE7DD] rounded-xl text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 text-[#1E7A46] mx-auto" />
              <h3 className="sf-serif text-lg font-bold text-[#1B1B1B]">
                {t('আপনার মেসেজ পাঠানো হয়েছে!', 'Message Sent Successfully!')}
              </h3>
              <p className="text-sm text-[#5C5A57]">
                {t('ধন্যবাদ। আমাদের টিম ২ ঘণ্টার মধ্যে আপনার সাথে যোগাযোগ করবে।', 'Thank you. Our team will reply within 2 hours during support hours.')}
              </p>
              {lastSubmittedSummary?.whatsappHref && (
                <div>
                  <a
                    href={lastSubmittedSummary.whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D655E]"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>{t('WhatsApp-এ পাঠান', 'Send via WhatsApp')} ({lastSubmittedSummary.destination})</span>
                  </a>
                </div>
              )}
              {lastSubmittedSummary?.mailtoHref && (
                <div>
                  <a
                    href={lastSubmittedSummary.mailtoHref}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D655E]"
                  >
                    <Mail className="w-4 h-4" />
                    <span>{t('ইমেইল অ্যাপে খুলুন', 'Open in Email App')} ({lastSubmittedSummary.destination})</span>
                  </a>
                </div>
              )}
              <button
                type="button"
                onClick={() => setIsSent(false)}
                className="mt-2 px-6 py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                {t('আরেকটি মেসেজ পাঠান', 'Send Another Message')}
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => handleSubmit(e, block)} className="space-y-4 text-sm">
              {(fieldsMap.name.show || fieldsMap.phone.show) && (
                <div className={`grid grid-cols-1 ${fieldsMap.name.show && fieldsMap.phone.show ? 'sm:grid-cols-2' : ''} gap-4`}>
                  {fieldsMap.name.show && (
                    <div>
                      <label className="font-semibold text-[#1B1B1B] text-xs block mb-1.5">
                        {t('আপনার নাম', 'Your Name')} {fieldsMap.name.required ? '*' : ''}
                      </label>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={t('যেমন: তানভির হোসেন', 'e.g. Tanvir Hossain')}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                        required={fieldsMap.name.required}
                      />
                    </div>
                  )}

                  {fieldsMap.phone.show && (
                    <div>
                      <label className="font-semibold text-[#1B1B1B] text-xs block mb-1.5">
                        {t('মোবাইল নম্বর', 'Mobile Number')} {fieldsMap.phone.required ? '*' : ''}
                      </label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={11}
                        value={phone}
                        onChange={(e) => {
                          setPhone(cleanBDPhoneNumber(e.target.value));
                          if (phoneError) setPhoneError('');
                        }}
                        placeholder="017XXXXXXXX"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                        required={fieldsMap.phone.required}
                      />
                      {phoneError && <p className="text-xs text-[#9A6708] mt-1">{phoneError}</p>}
                    </div>
                  )}
                </div>
              )}

              {(fieldsMap.email.show || fieldsMap.subject.show) && (
                <div className={`grid grid-cols-1 ${fieldsMap.email.show && fieldsMap.subject.show ? 'sm:grid-cols-2' : ''} gap-4`}>
                  {fieldsMap.email.show && (
                    <div>
                      <label className="font-semibold text-[#1B1B1B] text-xs block mb-1.5">
                        {t('ইমেইল', 'Email')} {fieldsMap.email.required ? '*' : ''}
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@gmail.com"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                        required={fieldsMap.email.required}
                      />
                    </div>
                  )}

                  {fieldsMap.subject.show && (
                    <div>
                      <label className="font-semibold text-[#1B1B1B] text-xs block mb-1.5">
                        {t('বিষয়', 'Subject')} {fieldsMap.subject.required ? '*' : ''}
                      </label>
                      <input
                        type="text"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder={t('যেমন: অর্ডার বা সাইজ সংক্রান্ত প্রশ্ন', 'e.g. Order or sizing question')}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                        required={fieldsMap.subject.required}
                      />
                    </div>
                  )}
                </div>
              )}

              {fieldsMap.message.show && (
                <div>
                  <label className="font-semibold text-[#1B1B1B] text-xs block mb-1.5">
                    {t('আপনার মেসেজ', 'Message')} {fieldsMap.message.required ? '*' : ''}
                  </label>
                  <textarea
                    rows={5}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={t('আপনার প্রশ্ন বা অনুরোধ এখানে লিখুন...', 'Write your question or inquiry here...')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                    required={fieldsMap.message.required}
                  />
                </div>
              )}

              <div className="space-y-2.5 pt-1">
                <button
                  type="submit"
                  className="w-full py-3.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{(block.buttonLabel || '').trim() || t('মেসেজ পাঠান', 'Send Message')}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  };

  // Pair adjacent contact_details + contact_form into the clean side-by-side 12-col grid
  const renderedNodes: React.ReactNode[] = [];
  for (let i = 0; i < contactBlocks.length; i++) {
    const block = contactBlocks[i];
    const next = contactBlocks[i + 1];

    if (block.type === 'contact_heading') {
      const detailsBlk = contactBlocks.find((b) => b.type === 'contact_details');
      const chipPhone = (detailsBlk?.phone ?? contact.phone ?? '').trim();
      const chipEmail = (detailsBlk?.email ?? contact.email ?? '').trim();
      const chipWaDigits = (detailsBlk?.whatsapp || '').replace(/[^0-9]/g, '');
      const chipWaHref = chipWaDigits
        ? `https://wa.me/${chipWaDigits.startsWith('88') ? chipWaDigits : `88${chipWaDigits}`}`
        : waHref;

      renderedNodes.push(
        <div key={block.id} className="space-y-6">
          <div className="text-center">
            <h1 className="sf-serif text-3xl sm:text-4xl font-bold text-[#1B1B1B]">
              {(block.heading || '').trim() || t('যোগাযোগ ও সহায়তা', 'Contact & Help Center')}
            </h1>
          </div>
          {block.showQuickChips !== false && (
            <div className="flex flex-wrap items-center justify-center gap-3">
              {chipPhone && (
                <a
                  href={`tel:${chipPhone.replace(/[^0-9+]/g, '')}`}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] text-xs sm:text-sm font-semibold transition-colors"
                >
                  <Phone className="w-4 h-4" />
                  <span>{t('কল করুন', 'Call')} • {chipPhone}</span>
                </a>
              )}
              <a
                href={chipWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] text-xs sm:text-sm font-semibold transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{t('হোয়াটসঅ্যাপ চ্যাট', 'WhatsApp Chat')}</span>
              </a>
              {chipEmail && (
                <a
                  href={`mailto:${chipEmail}`}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] text-xs sm:text-sm font-semibold transition-colors"
                >
                  <Mail className="w-4 h-4" />
                  <span>{chipEmail}</span>
                </a>
              )}
            </div>
          )}
        </div>
      );
      continue;
    }

    if (
      (block.type === 'contact_details' && next?.type === 'contact_form') ||
      (block.type === 'contact_form' && next?.type === 'contact_details')
    ) {
      renderedNodes.push(
        <div
          key={`${block.id}-${next.id}`}
          className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-stretch"
        >
          {block.type === 'contact_details' ? (
            <>
              {renderDetailsCard(block, 'md:col-span-5')}
              {renderFormCard(next, 'md:col-span-7')}
            </>
          ) : (
            <>
              {renderFormCard(block, 'md:col-span-7')}
              {renderDetailsCard(next, 'md:col-span-5')}
            </>
          )}
        </div>
      );
      i += 1;
      continue;
    }

    if (block.type === 'contact_details') {
      renderedNodes.push(<div key={block.id}>{renderDetailsCard(block, 'w-full')}</div>);
      continue;
    }

    if (block.type === 'contact_form') {
      renderedNodes.push(<div key={block.id}>{renderFormCard(block, 'w-full')}</div>);
      continue;
    }

    if (siteSettings) {
      renderedNodes.push(
        <StorefrontContentBlock
          key={block.id}
          block={block}
          siteSettings={siteSettings}
          products={products}
          categories={categories}
          wishlist={wishlist}
          onSelectCategory={(cat) => onSelectCategory?.(cat)}
          onNavigate={(view, subtab) => onNavigate?.(view, subtab)}
          onOpenProductDetail={onOpenProductDetail}
          onAddToCart={(p, q, v, img) => onAddToCart?.(p, q, v, img)}
          onBuyNow={(p, q, v, img) => onBuyNow?.(p, q, v, img)}
          onToggleWishlist={(p) => onToggleWishlist?.(p)}
        />
      );
    }
  }

  return (
    <div className="bg-[#FAF6F0] py-8 sm:py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">{renderedNodes}</div>
    </div>
  );
};
