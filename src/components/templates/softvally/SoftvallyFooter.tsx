import React, { useMemo } from 'react';
import { Clock, Mail, MapPin, Phone } from 'lucide-react';
import { KenaXLogo } from '../../KenaXLogo';
import { OfficialSocialIcons } from '../../OfficialSocialIcons';
import { FooterPaymentMarks } from '../../FooterPaymentMarks';
import type { Category, Product, SiteSettings } from '../../../types';
import { getStoreContactInfo } from '../../../utils/storefrontHelpers';
import {
  filterSoftvallyProducts,
  getSoftvallyVisibleCategories,
  XADIK_CREDIT_URL,
} from './softvallyHelpers';

interface SoftvallyFooterProps {
  onNavigate: (view: string) => void;
  onSelectCategory: (cat: string) => void;
  onOpenPolicy?: (tab: string) => void;
  customLogoUrl?: string;
  siteSettings?: SiteSettings;
  products: Product[];
  categories: Category[];
}

const PAYMENT_TEXT_BADGES = ['bKash', 'Nagad', 'VISA', 'Mastercard', 'COD'] as const;

export const SoftvallyFooter: React.FC<SoftvallyFooterProps> = React.memo(({
  onNavigate,
  onSelectCategory,
  onOpenPolicy,
  customLogoUrl,
  siteSettings,
  products,
  categories,
}) => {
  const contact = getStoreContactInfo(siteSettings);
  const siteName = (siteSettings?.siteName || 'KenaX BD').trim();
  const cleanProducts = useMemo(() => filterSoftvallyProducts(products), [products]);
  const visibleCategories = useMemo(
    () => getSoftvallyVisibleCategories(categories, cleanProducts).slice(0, 6),
    [categories, cleanProducts]
  );

  const openPolicy = (tab: string) => {
    if (onOpenPolicy) onOpenPolicy(tab);
    else onNavigate(tab);
  };

  return (
    <footer
      data-storefront-footer="true"
      data-testid="softvally-footer"
      className="bg-[var(--sv-footer-bg,#20151C)] text-[#E9DBE1] pt-11 sm:pt-14 pb-24 md:pb-8 overflow-x-clip border-t border-[#3A2733]"
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* 5-Column Dark Maroon Footer */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8 lg:gap-7">
          {/* Col 1: Brand + address/hotline/email/hours */}
          <div className="space-y-3.5 sm:col-span-2 lg:col-span-1">
            <KenaXLogo
              size="sm"
              theme="dark"
              customLogoUrl={customLogoUrl || siteSettings?.customLogo}
              customDarkLogoUrl={siteSettings?.customDarkLogo}
              siteName={siteName}
            />
            {siteSettings?.footerAboutLine && (
              <p className="text-xs text-[#CBB4BF] leading-relaxed">
                {siteSettings.footerAboutLine}
              </p>
            )}
            <ul className="space-y-2 text-xs text-[#D6C2CB]">
              {contact.address && (
                <li className="flex items-start gap-2">
                  <MapPin className="w-3.5 h-3.5 text-[#EA8CB0] shrink-0 mt-0.5" />
                  <span>{contact.address}</span>
                </li>
              )}
              {contact.phone && (
                <li className="flex items-start gap-2">
                  <Phone className="w-3.5 h-3.5 text-[#EA8CB0] shrink-0 mt-0.5" />
                  <a href={`tel:${contact.phoneRaw}`} className="hover:text-white transition-colors tabular-nums">
                    {contact.phone}
                  </a>
                </li>
              )}
              {contact.email && (
                <li className="flex items-start gap-2">
                  <Mail className="w-3.5 h-3.5 text-[#EA8CB0] shrink-0 mt-0.5" />
                  <a href={`mailto:${contact.email}`} className="hover:text-white transition-colors break-all">
                    {contact.email}
                  </a>
                </li>
              )}
              <li className="flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-[#EA8CB0] shrink-0 mt-0.5" />
                <span>সকাল ১০টা – রাত ১০টা (প্রতিদিন)</span>
              </li>
            </ul>
            <div className="pt-1">
              <OfficialSocialIcons siteSettings={siteSettings} size="sm" />
            </div>
          </div>

          {/* Col 2: Information */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white tracking-wide">তথ্য</h3>
            <ul className="space-y-2 text-xs sm:text-[13px] text-[#CBB4BF]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('home')}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  হোম
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => {
                    onSelectCategory('All');
                    onNavigate('shop');
                  }}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  সব পণ্য
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('about')}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  আমাদের সম্পর্কে
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('contact')}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  যোগাযোগ
                </button>
              </li>
            </ul>
          </div>

          {/* Col 3: Shop By */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white tracking-wide">ক্যাটাগরি</h3>
            <ul className="space-y-2 text-xs sm:text-[13px] text-[#CBB4BF]">
              {visibleCategories.length > 0 ? (
                visibleCategories.map((cat) => (
                  <li key={cat.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectCategory(cat.name);
                        onNavigate('shop');
                      }}
                      className="hover:text-white transition-colors cursor-pointer text-left"
                    >
                      {cat.displayName}
                    </button>
                  </li>
                ))
              ) : (
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('shop')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    সব কালেকশন
                  </button>
                </li>
              )}
            </ul>
          </div>

          {/* Col 4: Support */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white tracking-wide">সাপোর্ট</h3>
            <ul className="space-y-2 text-xs sm:text-[13px] text-[#CBB4BF]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('track-order')}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  অর্ডার ট্র্যাক করুন
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => openPolicy('faq')}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  সাধারণ প্রশ্ন (FAQ)
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('contact')}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  হেল্পলাইন
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => openPolicy('refund')}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  এক্সচেঞ্জ ও রিটার্ন
                </button>
              </li>
            </ul>
          </div>

          {/* Col 5: Consumer Policy */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white tracking-wide">নীতিমালা</h3>
            <ul className="space-y-2 text-xs sm:text-[13px] text-[#CBB4BF]">
              <li>
                <button
                  type="button"
                  onClick={() => openPolicy('privacy')}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  প্রাইভেসি পলিসি
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => openPolicy('terms')}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  শর্তাবলী
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => openPolicy('refund')}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  রিফান্ড নীতিমালা
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => openPolicy('faq')}
                  className="hover:text-white transition-colors cursor-pointer"
                >
                  ডেলিভারি তথ্য
                </button>
              </li>
            </ul>
          </div>
        </div>

        {/* Owner-uploaded payment logo strip if present */}
        <FooterPaymentMarks siteSettings={siteSettings} theme="dark" />

        {/* Bottom bar: © left, text payment badges right */}
        <div className="pt-5 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-xs text-[#CBB4BF] text-center sm:text-left">
            {siteSettings?.copyrightText?.trim() ||
              `© ${new Date().getFullYear()} ${siteName}. All Rights Reserved.`}
          </p>

          <div
            data-testid="softvally-payment-badges"
            aria-label="পেমেন্ট মাধ্যম"
            className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5"
          >
            {PAYMENT_TEXT_BADGES.map((label) => (
              <span
                key={label}
                className="px-2.5 py-1 rounded-md bg-white/10 border border-white/15 text-[10px] sm:text-[11px] font-bold tracking-wide text-[#F3E6EC]"
              >
                {label}
              </span>
            ))}
          </div>
        </div>

        {/* Required footer credit standard — very last line, once per page, never on checkout/payment */}
        <div
          data-testid="xadik-footer-credit"
          className="pt-4 border-t border-white/10 flex items-center justify-center gap-3"
        >
          <span className="h-px flex-1 max-w-[96px] bg-white/15" aria-hidden="true" />
          <a
            href={XADIK_CREDIT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-[11px] text-[#CBB4BF] hover:text-white transition-colors"
          >
            <span>Developed by</span>
            <span className="inline-flex items-center font-extrabold tracking-[0.08em] text-xs leading-none">
              <span className="bg-gradient-to-r from-[#FF7AB6] via-[#C084FC] to-[#38BDF8] bg-clip-text text-transparent">
                X
              </span>
              <span className="text-white">ADIK</span>
            </span>
          </a>
          <span className="h-px flex-1 max-w-[96px] bg-white/15" aria-hidden="true" />
        </div>
      </div>
    </footer>
  );
});
