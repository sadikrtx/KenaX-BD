import React, { useState } from 'react';
import {
  Mail,
  Phone,
  MapPin,
  Clock,
  Send,
  CheckCircle2,
  MessageCircle,
} from 'lucide-react';
import { SiteSettings } from '../types';
import {
  cleanBDPhoneNumber,
  isValidBDMobileNumber,
  getBDPhoneValidationError,
} from '../utils/phoneUtils';
import { getStoreContactInfo } from '../utils/storefrontHelpers';
import { getUnifiedDeliverySettings } from '../utils/deliveryZoneHelper';
import { useLanguage } from '../context/LanguageContext';
import showroomImg from '../assets/images/contact_dhaka_showroom_1795335564305.jpg';

interface ContactViewProps {
  siteSettings?: SiteSettings;
}

export const ContactView: React.FC<ContactViewProps> = ({ siteSettings }) => {
  const { t } = useLanguage();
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPhoneError('');
    if (!name || !phone || !message) return;

    const cleaned = cleanBDPhoneNumber(phone);
    if (!isValidBDMobileNumber(cleaned)) {
      setPhoneError(
        getBDPhoneValidationError(cleaned) ||
          t('অনুগ্রহ করে সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (০১৩–০১৯)।', 'Please enter a valid 11-digit mobile number starting with 013 to 019.')
      );
      return;
    }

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

  return (
    <div className="bg-[#FAF6F0] py-8 sm:py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Standalone Heading (NO subtitle under title) */}
        <div className="text-center">
          <h1 className="sf-serif text-3xl sm:text-4xl font-bold text-[#1B1B1B]">
            {t('যোগাযোগ ও সহায়তা', 'Contact & Help Center')}
          </h1>
        </div>

        {/* Quick-Contact Chips (White pills with 1.5px Deep Teal outline) */}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <a
            href={`tel:${contact.phoneRaw}`}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] text-xs sm:text-sm font-semibold transition-colors"
          >
            <Phone className="w-4 h-4" />
            <span>{t('কল করুন', 'Call')} • {contact.phone}</span>
          </a>

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] text-xs sm:text-sm font-semibold transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{t('হোয়াটসঅ্যাপ চ্যাট', 'WhatsApp Chat')}</span>
          </a>

          <a
            href={`mailto:${contact.email}`}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] text-xs sm:text-sm font-semibold transition-colors"
          >
            <Mail className="w-4 h-4" />
            <span>{contact.email}</span>
          </a>
        </div>

        {/* Equal-Height Grid (items-stretch) */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-stretch">
          {/* Left Card: Showroom Photo + Support Details */}
          <div className="md:col-span-5 bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] overflow-hidden flex flex-col justify-between">
            <div>
              <div className="aspect-[4/3] w-full overflow-hidden bg-[#FAF6F0] border-b border-[#EDE7DD]">
                <img
                  src={showroomImg}
                  alt={t('কেনাক্স বিডি টাঙ্গাইল শোরুম ও কাস্টমার কেয়ার', 'KenaX BD Tangail Showroom & Customer Care')}
                  className="w-full h-full object-cover object-center"
                />
              </div>

              <div className="p-6 space-y-5">
                <h2 className="sf-serif text-xl font-bold text-[#1B1B1B]">
                  {t('কাস্টমার কেয়ার ও শোরুম', 'Customer Care & Showroom')}
                </h2>

                <div className="space-y-4 text-xs sm:text-sm text-[#5C5A57]">
                  <div className="flex items-start gap-3">
                    <MapPin className="w-4 h-4 text-[#0E6B5C] shrink-0 mt-1" />
                    <div>
                      <p className="font-semibold text-[#1B1B1B]">{t('ঠিকানা', 'Address')}</p>
                      <p>{contact.address}</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Phone className="w-4 h-4 text-[#0E6B5C] shrink-0 mt-1" />
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#1B1B1B]">{t('হেল্পলাইন', 'Helpline')}</p>
                      <a href={`tel:${contact.phoneRaw}`} className="block text-[#0E6B5C] font-semibold hover:underline">
                        {contact.phone} {contact.primaryPhoneLabel ? `(${contact.primaryPhoneLabel})` : ''}
                      </a>
                      {contact.secondaryPhone && (
                        <a
                          href={`tel:${contact.secondaryPhone.replace(/[^0-9+]/g, '')}`}
                          className="block text-[#0E6B5C] font-semibold hover:underline"
                        >
                          {contact.secondaryPhone} {contact.secondaryPhoneLabel ? `(${contact.secondaryPhoneLabel})` : ''}
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Mail className="w-4 h-4 text-[#0E6B5C] shrink-0 mt-1" />
                    <div>
                      <p className="font-semibold text-[#1B1B1B]">{t('ইমেইল', 'Email')}</p>
                      <p>{contact.email}</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Clock className="w-4 h-4 text-[#0E6B5C] shrink-0 mt-1" />
                    <div>
                      <p className="font-semibold text-[#1B1B1B]">{t('সময়সূচি', 'Support Hours')}</p>
                      <p>{hours}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-[#FAF6F0] border-t border-[#EDE7DD] text-xs text-[#5C5A57]">
              <p className="font-semibold text-[#1B1B1B] mb-0.5">{t('ডেলিভারি চার্জ ও সময়', 'Delivery Coverage')}</p>
              <p>{deliveryText}</p>
            </div>
          </div>

          {/* Right Card: Contact Form (equal height) */}
          <div className="md:col-span-7 bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <h2 className="sf-serif text-xl sm:text-2xl font-bold text-[#1B1B1B] mb-6">
                {t('আমাদের মেসেজ পাঠান', 'Send Us a Message')}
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
                  <button
                    type="button"
                    onClick={() => setIsSent(false)}
                    className="mt-2 px-6 py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {t('আরেকটি মেসেজ পাঠান', 'Send Another Message')}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4 text-sm">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="font-semibold text-[#1B1B1B] text-xs block mb-1.5">
                        {t('আপনার নাম', 'Your Name')} *
                      </label>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={t('যেমন: তানভির হোসেন', 'e.g. Tanvir Hossain')}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                        required
                      />
                    </div>

                    <div>
                      <label className="font-semibold text-[#1B1B1B] text-xs block mb-1.5">
                        {t('মোবাইল নম্বর', 'Mobile Number')} *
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
                        required
                      />
                      {phoneError && <p className="text-xs text-[#9A6708] mt-1">{phoneError}</p>}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="font-semibold text-[#1B1B1B] text-xs block mb-1.5">
                        {t('ইমেইল', 'Email')}
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@gmail.com"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                      />
                    </div>

                    <div>
                      <label className="font-semibold text-[#1B1B1B] text-xs block mb-1.5">
                        {t('বিষয়', 'Subject')}
                      </label>
                      <input
                        type="text"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder={t('যেমন: অর্ডার বা সাইজ সংক্রান্ত প্রশ্ন', 'e.g. Order or sizing question')}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="font-semibold text-[#1B1B1B] text-xs block mb-1.5">
                      {t('আপনার মেসেজ', 'Message')} *
                    </label>
                    <textarea
                      rows={5}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder={t('আপনার প্রশ্ন বা অনুরোধ এখানে লিখুন...', 'Write your question or inquiry here...')}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                      required
                    />
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <button
                      type="submit"
                      className="w-full py-3.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      <span>{t('মেসেজ পাঠান', 'Send Message')}</span>
                    </button>

                    <p className="text-center text-xs text-[#5C5A57]">
                      {t(
                        'প্রতিদিন সকাল ৯টা – রাত ১০টার মধ্যে ২ ঘণ্টায় উত্তর দিই।',
                        'We reply within 2 hours, 9 AM–10 PM, every day.'
                      )}
                    </p>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
