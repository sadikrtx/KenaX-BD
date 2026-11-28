import React from 'react';
import { X, Download, FileText } from 'lucide-react';
import type { DealerDocument } from '../../../types/dealer';
import {
  formatBanglaCurrency,
  formatBanglaDate,
} from './dealerAnalyticsEngine';

interface DocumentPreviewModalProps {
  document: DealerDocument | null;
  onClose: () => void;
}

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({
  document: doc,
  onClose,
}) => {
  if (!doc) return null;

  const isPdf =
    doc.fileType?.includes('pdf') ||
    doc.fileName?.toLowerCase().endsWith('.pdf');
  const isImage =
    doc.fileType?.startsWith('image/') ||
    /\.(jpg|jpeg|png|webp|gif|svg)$/i.test(doc.fileName || '') ||
    doc.fileUrl.startsWith('data:image/');

  const handleDownload = () => {
    const link = window.document.createElement('a');
    link.href = doc.fileUrl;
    link.download = doc.fileName || 'dealer-document';
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header — Clean, no subtitle */}
        <div className="px-5 py-4 border-b border-slate-200 bg-[#FFF9EC] flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </span>
            <h3 className="font-bold text-sm sm:text-base text-slate-900 truncate">
              {doc.title || doc.fileName}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[44px] px-4 py-2 rounded-full bg-[#FFF9EC] border border-[#0F766E]/30 text-[#0F766E] hover:bg-[#0F766E]/10 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>ডাউনলোড</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 flex items-center justify-center transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Viewer */}
        <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-100 flex items-center justify-center min-h-[340px] max-h-[70vh]">
          {isImage ? (
            <img
              src={doc.fileUrl}
              alt={doc.title}
              referrerPolicy="no-referrer"
              className="max-h-[65vh] max-w-full object-contain rounded-xl shadow-sm border border-slate-200 bg-white"
            />
          ) : isPdf ? (
            <iframe
              src={doc.fileUrl}
              title={doc.title}
              className="w-full h-[65vh] rounded-xl border border-slate-200 bg-white"
            />
          ) : (
            <div className="text-center p-8 space-y-3">
              <FileText className="w-12 h-12 text-slate-400 mx-auto" />
              <div className="text-sm font-bold text-slate-800">
                ব্রাউজারে সরাসরি প্রিভিউ উপলব্ধ নয়
              </div>
              <button
                type="button"
                onClick={handleDownload}
                className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#0F766E] hover:bg-[#0d645d] text-white font-bold text-xs inline-flex items-center gap-2 cursor-pointer shadow-sm"
              >
                <Download className="w-4 h-4" />
                <span>ফাইলটি ডাউনলোড করুন</span>
              </button>
            </div>
          )}
        </div>

        {/* Metadata Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-white text-xs flex flex-wrap items-center justify-between gap-3 text-slate-600">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              ডিলার:{' '}
              <strong className="text-slate-900">
                {doc.dealerShopName || doc.dealerName}
              </strong>
            </span>
            {doc.invoiceNumber && (
              <span>
                · বিল নং:{' '}
                <strong className="text-slate-900 font-mono">
                  {doc.invoiceNumber}
                </strong>
              </span>
            )}
            {doc.invoiceTotal !== undefined && (
              <span>
                · পরিমাণ:{' '}
                <strong className="text-[#0F766E] font-mono">
                  {formatBanglaCurrency(doc.invoiceTotal)}
                </strong>
              </span>
            )}
            {doc.invoiceDate && (
              <span>
                · তারিখ:{' '}
                <strong className="text-slate-900">
                  {formatBanglaDate(doc.invoiceDate)}
                </strong>
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
