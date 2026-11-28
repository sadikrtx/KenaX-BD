import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Upload,
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
  Image as ImageIcon,
  Star,
  CheckCircle2,
  FolderTree,
} from 'lucide-react';
import type { CategoryDisplayStyle } from '../../../types';
import {
  NodeFormPayload,
  ResolvedTreeNode,
  flattenTreeNodes,
  getTierLabel,
  hasDuplicateSiblingName,
  hasDuplicateSlugInTree,
  slugifyCategoryName,
} from '../../../utils/categoryTaxonomy';
import { CURATED_CATEGORY_ICONS, CategoryVisualPreview } from './CategoryIconBadge';
import { compressImage } from '../../../lib/firebase';

export interface CategoryModalContext {
  mode: 'create-main' | 'create-child' | 'edit';
  parentNode: ResolvedTreeNode | null;
  targetNode: ResolvedTreeNode | null;
  level: number;
}

interface CategoryNodeModalProps {
  context: CategoryModalContext;
  tree: ResolvedTreeNode[];
  globalDisplayStyle: CategoryDisplayStyle;
  isBn: boolean;
  onClose: () => void;
  onSave: (payload: NodeFormPayload) => void;
}

const getGlobalStyleLabel = (style: CategoryDisplayStyle, isBn: boolean): string => {
  if (style === 'circle') return isBn ? 'সার্কেল' : 'Circle';
  if (style === 'icon') return isBn ? 'আইকন' : 'Icon';
  return isBn ? 'বক্স' : 'Box';
};

export const CategoryNodeModal: React.FC<CategoryNodeModalProps> = ({
  context,
  tree,
  globalDisplayStyle,
  isBn,
  onClose,
  onSave,
}) => {
  const isEdit = context.mode === 'edit' && Boolean(context.targetNode);
  const existing = context.targetNode;

  const initialParentId =
    context.mode === 'create-child'
      ? context.parentNode?.id ?? null
      : isEdit
      ? existing?.parentId ?? null
      : null;

  const [name, setName] = useState(existing?.name || '');
  const [banglaName, setBanglaName] = useState(existing?.banglaName || '');
  const [slug, setSlug] = useState(existing?.slug || '');
  const [slugEditedManually, setSlugEditedManually] = useState(isEdit);
  const [selectedParentId, setSelectedParentId] = useState<string | null>(initialParentId);
  const [icon, setIcon] = useState(
    existing?.icon || (context.level === 1 ? 'FolderTree' : context.level === 2 ? 'Layers' : 'Tag')
  );
  const [featuredImage, setFeaturedImage] = useState(existing?.featuredImage || '');
  const [hidden, setHidden] = useState(Boolean(existing?.hidden));
  const [isFeatured, setIsFeatured] = useState(Boolean(existing?.isFeatured));
  const [priority, setPriority] = useState<number>(
    typeof existing?.priority === 'number' ? existing.priority : tree.length
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!slugEditedManually) {
      setSlug(name.trim() ? slugifyCategoryName(name) : '');
    }
  }, [name, slugEditedManually]);

  // Valid parent choices (exclude self and own descendants to prevent cycles)
  const parentOptions = useMemo(
    () => flattenTreeNodes(tree, isEdit && existing ? existing.id : undefined),
    [tree, isEdit, existing]
  );

  const resolvedSelectedParent = useMemo(
    () =>
      selectedParentId ? parentOptions.find((n) => n.id === selectedParentId) || null : null,
    [parentOptions, selectedParentId]
  );

  const effectiveLevel = resolvedSelectedParent ? resolvedSelectedParent.level + 1 : 1;

  const isDuplicateName = hasDuplicateSiblingName(
    tree,
    selectedParentId,
    name,
    isEdit ? existing?.id : undefined
  );

  const effectiveSlug = slug.trim() || (name.trim() ? slugifyCategoryName(name) : '');
  const isDuplicateSlug = Boolean(
    effectiveSlug &&
      hasDuplicateSlugInTree(tree, effectiveSlug, isEdit ? existing?.id : undefined)
  );

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const compressed = await compressImage(file, 480, 480, 0.85);
      if (compressed) {
        setFeaturedImage(compressed);
      } else {
        throw new Error('Empty image output');
      }
    } catch (err) {
      console.error('Category image upload failed:', err);
      setUploadError(
        isBn
          ? 'ছবি আপলোড করা যায়নি। পুনরায় চেষ্টা করুন বা ছবি URL দিন।'
          : 'Image upload failed. Try again or paste an image URL.'
      );
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isDuplicateSlug) return;
    onSave({
      name: name.trim(),
      banglaName: banglaName.trim() || undefined,
      slug: effectiveSlug || slugifyCategoryName(name),
      icon: icon || 'FolderTree',
      featuredImage: featuredImage.trim() || undefined,
      displayStyle: globalDisplayStyle,
      hidden,
      isFeatured,
      priority: effectiveLevel === 1 ? Math.max(0, Math.floor(Number(priority) || 0)) : undefined,
      parentId: selectedParentId,
    });
  };

  const titleText = isEdit
    ? isBn
      ? 'ক্যাটাগরি এডিট'
      : 'Edit Category'
    : selectedParentId
    ? isBn
      ? `${getTierLabel(effectiveLevel, true)} যোগ`
      : `Add ${getTierLabel(effectiveLevel, false)}`
    : isBn
    ? 'নতুন ক্যাটাগরি'
    : 'New Category';

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-end bg-slate-950/45 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={titleText}
    >
      {/* Desktop: clean right side panel (460px). Mobile: full-screen sheet (100dvh). */}
      <div
        className="w-full h-[100dvh] md:h-full md:w-[460px] md:max-w-[92vw] bg-white dark:bg-[#1C1A17] md:border-l border-[#E6DFD1] dark:border-[#2E2A24] md:rounded-l-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Panel Header */}
        <div className="flex items-center justify-between gap-3 px-4 md:px-5 py-3.5 border-b border-[#EFE9DC] dark:border-[#2A2620] bg-[#FAF6EC] dark:bg-[#23201B] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <CategoryVisualPreview
              image={featuredImage}
              icon={icon}
              name={name || 'Category'}
              displayStyle={globalDisplayStyle}
              size="sm"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {titleText}
                </h3>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4]">
                  {getTierLabel(effectiveLevel, isBn)}
                </span>
              </div>
              {resolvedSelectedParent && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {resolvedSelectedParent.pathNames.join(' › ')}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-10 h-10 rounded-xl border border-[#E5DEC9] dark:border-[#342F28] bg-white dark:bg-[#1C1A17] text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 flex flex-col min-h-0 overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto px-4 md:px-5 py-4 space-y-4">
            {/* Name + Bangla Name */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isBn ? 'নাম *' : 'Name *'}
                </label>
                <input
                  ref={nameInputRef}
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isBn ? 'যেমন: Smart Watch' : 'e.g. Smart Watch'}
                  className="w-full min-h-[48px] md:min-h-[42px] px-3.5 py-2.5 rounded-xl border border-[#DDD5C4] dark:border-[#3A352D] bg-[#FFFDF8] dark:bg-[#23201B] text-base md:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/35 focus:border-[#0F766E]"
                />
                {isDuplicateName && (
                  <div className="mt-1.5 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FEF8EC] dark:bg-[#2E2212] border border-[#F1D59E] dark:border-[#5F451C] text-xs font-medium text-[#92400E] dark:text-[#FBBF24]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isBn
                        ? 'একই প্যারেন্টের অধীনে এই নাম ইতিমধ্যে আছে।'
                        : 'A sibling with this name already exists.'}
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {isBn ? 'বাংলা নাম' : 'Bangla Name'}
                </label>
                <input
                  type="text"
                  value={banglaName}
                  onChange={(e) => setBanglaName(e.target.value)}
                  placeholder={isBn ? 'যেমন: স্মার্ট ওয়াচ' : 'e.g. স্মার্ট ওয়াচ'}
                  className="w-full min-h-[48px] md:min-h-[42px] px-3.5 py-2.5 rounded-xl border border-[#DDD5C4] dark:border-[#3A352D] bg-[#FFFDF8] dark:bg-[#23201B] text-base md:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/35 focus:border-[#0F766E]"
                />
              </div>
            </div>

            {/* Slug + Live Tree-Wide Uniqueness Check */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isBn ? 'স্লাগ (URL)' : 'Slug (URL)'}
                </label>
                {effectiveSlug && !isDuplicateSlug && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] dark:text-[#5EEAD4]">
                    <CheckCircle2 className="w-3 h-3" />
                    {isBn ? 'ইউনিক' : 'Unique'}
                  </span>
                )}
              </div>
              <input
                type="text"
                value={slug}
                onChange={(e) => {
                  setSlugEditedManually(true);
                  setSlug(e.target.value);
                }}
                placeholder="smart-watch"
                className={`w-full min-h-[48px] md:min-h-[42px] px-3.5 py-2.5 rounded-xl border bg-[#FFFDF8] dark:bg-[#23201B] text-base md:text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 ${
                  isDuplicateSlug
                    ? 'border-[#BE123C] focus:ring-[#BE123C]/30'
                    : 'border-[#DDD5C4] dark:border-[#3A352D] focus:ring-[#0F766E]/35 focus:border-[#0F766E]'
                }`}
              />
              {isDuplicateSlug && (
                <div className="mt-1.5 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FDF2F2] dark:bg-[#2F1619] border border-[#F5C2C7] dark:border-[#5C232A] text-xs font-medium text-[#BE123C] dark:text-[#FDA4AF]">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isBn ? 'এই স্লাগ ইতিমধ্যে ব্যবহৃত হয়েছে।' : 'This slug is already in use.'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSlugEditedManually(true);
                      setSlug(`${effectiveSlug}-${Math.floor(10 + Math.random() * 89)}`);
                    }}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-[#1C1A17] text-[#BE123C] dark:text-[#FDA4AF] font-bold text-[11px] shrink-0 cursor-pointer"
                  >
                    {isBn ? 'অটো ফিক্স' : 'Auto-fix'}
                  </button>
                </div>
              )}
            </div>

            {/* Parent Selector + Priority (Order) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className={effectiveLevel === 1 ? 'sm:col-span-2' : 'sm:col-span-3'}>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  <FolderTree className="w-3.5 h-3.5 text-[#0F766E]" />
                  <span>{isBn ? 'প্যারেন্ট ক্যাটাগরি' : 'Parent Category'}</span>
                </label>
                <select
                  value={selectedParentId ?? '__ROOT__'}
                  onChange={(e) =>
                    setSelectedParentId(e.target.value === '__ROOT__' ? null : e.target.value)
                  }
                  className="w-full min-h-[48px] md:min-h-[42px] px-3 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#3A352D] bg-[#FFFDF8] dark:bg-[#23201B] text-base md:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/35"
                >
                  <option value="__ROOT__">
                    {isBn ? 'প্রধান ক্যাটাগরি (১ম স্তর)' : 'Main Category (Level 1)'}
                  </option>
                  {parentOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {`${'— '.repeat(Math.max(0, opt.level - 1))}${opt.pathNames.join(' › ')}`}
                    </option>
                  ))}
                </select>
              </div>

              {effectiveLevel === 1 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {isBn ? 'ক্রম' : 'Order'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={priority}
                    onChange={(e) => setPriority(Number(e.target.value))}
                    className="w-full min-h-[48px] md:min-h-[42px] px-3 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#3A352D] bg-[#FFFDF8] dark:bg-[#23201B] text-base md:text-sm tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/35"
                  />
                </div>
              )}
            </div>

            {/* Live Global-Style Preview + Image Upload + Icon Picker (NO per-category display-style field) */}
            <div className="rounded-2xl border border-[#E6DFD1] dark:border-[#2E2A24] bg-[#FAF6EC]/60 dark:bg-[#221F1A] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <CategoryVisualPreview
                    image={featuredImage}
                    icon={icon}
                    name={name || 'Preview'}
                    displayStyle={globalDisplayStyle}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {name.trim() || (isBn ? 'লাইভ প্রিভিউ' : 'Live Preview')}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isBn
                        ? `গ্লোবাল স্টাইল: ${getGlobalStyleLabel(globalDisplayStyle, true)}`
                        : `Global style: ${getGlobalStyleLabel(globalDisplayStyle, false)}`}
                    </div>
                  </div>
                </div>

                {featuredImage && (
                  <button
                    type="button"
                    onClick={() => setFeaturedImage('')}
                    className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-[#BE123C] hover:bg-[#FDF2F2] dark:hover:bg-[#311620] cursor-pointer shrink-0"
                  >
                    {isBn ? 'ছবি মুছুন' : 'Remove'}
                  </button>
                )}
              </div>

              {/* Image Upload + URL */}
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  value={featuredImage}
                  onChange={(e) => setFeaturedImage(e.target.value)}
                  placeholder={isBn ? 'ছবির URL...' : 'Image URL...'}
                  className="flex-1 min-w-0 min-h-[46px] md:min-h-[40px] px-3 py-2 rounded-xl border border-[#DDD5C4] dark:border-[#3A352D] bg-white dark:bg-[#1C1A17] text-base md:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/35"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadImage}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[46px] md:min-h-[40px] px-3.5 rounded-xl border border-[#0F766E]/35 bg-white dark:bg-[#1C1A17] text-[#0F766E] dark:text-[#5EEAD4] hover:bg-[#E6F4F1] dark:hover:bg-[#132B27] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {uploading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : featuredImage ? (
                    <ImageIcon className="w-4 h-4" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>{isBn ? 'আপলোড' : 'Upload'}</span>
                </button>
              </div>

              {uploadError && (
                <div className="text-xs font-medium text-[#BE123C] dark:text-[#FDA4AF]">
                  {uploadError}
                </div>
              )}

              {/* Curated Icon Picker */}
              <div>
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-2">
                  {isBn ? 'আইকন নির্বাচন' : 'Pick Icon'}
                </div>
                <div className="grid grid-cols-6 sm:grid-cols-6 gap-1.5 max-h-44 overflow-y-auto p-1.5 rounded-xl bg-white dark:bg-[#1C1A17] border border-[#E6DFD1] dark:border-[#2E2A24]">
                  {CURATED_CATEGORY_ICONS.map(({ name: iconKey, labelBn, labelEn, Icon }) => {
                    const active = icon.toLowerCase() === iconKey.toLowerCase();
                    return (
                      <button
                        key={iconKey}
                        type="button"
                        onClick={() => setIcon(iconKey)}
                        title={isBn ? labelBn : labelEn}
                        aria-label={isBn ? labelBn : labelEn}
                        className={`min-h-[44px] md:min-h-[40px] rounded-xl flex flex-col items-center justify-center gap-0.5 border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                            : 'bg-[#FFFDF8] dark:bg-[#23201B] text-slate-600 dark:text-slate-300 border-transparent hover:border-[#0F766E]/40 hover:text-[#0F766E]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Visibility + Homepage Feature Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setHidden((prev) => !prev)}
                aria-pressed={!hidden}
                className={`min-h-[52px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  hidden
                    ? 'bg-slate-50 dark:bg-[#23201B] border-[#DDD5C4] dark:border-[#342F28] text-slate-600 dark:text-slate-300'
                    : 'bg-[#E6F4F1] dark:bg-[#132B27] border-[#B9E2DA] dark:border-[#1E4B44] text-[#0F766E] dark:text-[#5EEAD4]'
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-bold">
                  {hidden ? <EyeOff className="w-4 h-4 shrink-0" /> : <Eye className="w-4 h-4 shrink-0" />}
                  <span>{hidden ? (isBn ? 'লুকানো' : 'Hidden') : isBn ? 'দৃশ্যমান' : 'Visible'}</span>
                </span>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                    hidden ? 'bg-slate-300 dark:bg-slate-600 justify-start' : 'bg-[#0F766E] justify-end'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setIsFeatured((prev) => !prev)}
                aria-pressed={isFeatured}
                className={`min-h-[52px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  isFeatured
                    ? 'bg-[#FEF5DF] dark:bg-[#2F2411] border-[#F4D996] dark:border-[#5D451B] text-[#A16207] dark:text-[#FBBF24]'
                    : 'bg-slate-50 dark:bg-[#23201B] border-[#DDD5C4] dark:border-[#342F28] text-slate-600 dark:text-slate-300'
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-bold">
                  <Star
                    className={`w-4 h-4 shrink-0 ${isFeatured ? 'fill-[#F2A007] text-[#F2A007]' : ''}`}
                  />
                  <span>{isBn ? 'হোমপেজ ফিচার' : 'Homepage'}</span>
                </span>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                    isFeatured
                      ? 'bg-[#F2A007] justify-end'
                      : 'bg-slate-300 dark:bg-slate-600 justify-start'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                </span>
              </button>
            </div>
          </div>

          {/* Sticky Bottom Save / Cancel Bar (both Mobile full-screen sheet & Desktop side panel) */}
          <div className="px-4 md:px-5 py-3.5 border-t border-[#EFE9DC] dark:border-[#2A2620] bg-[#FAF6EC] dark:bg-[#23201B] flex items-center gap-2.5 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 md:flex-none min-h-[46px] md:min-h-[42px] px-5 rounded-xl border border-[#DDD5C4] dark:border-[#38322A] bg-white dark:bg-[#1C1A17] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#FFF9EC] dark:hover:bg-[#2A2620] transition-colors cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={!name.trim() || isDuplicateSlug || uploading}
              className="flex-[2] md:flex-1 min-h-[46px] md:min-h-[42px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#115E59] active:scale-[0.99] text-white text-sm font-bold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isBn ? 'সেভ' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
