import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  MessageSquare,
  Plus,
  Reply,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Star,
  Trash2,
  User as UserIcon,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import type { ActivityLog, CustomerRecord, Order, Product, Review, StaffUser, UserRole } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { getDriveDirectImageUrl, handleImageErrorFallback } from '../../lib/googleDriveService';
import { ReviewsAnalytics } from './reviews/ReviewsAnalytics';
import {
  buildReviewsCsv,
  computePendingAgeDays,
  computeReviewAnalytics,
  detectSuspiciousReviewSignals,
  formatBnNumber,
  formatReviewDateTime,
  formatShortDate,
  getReliableReviewerKey,
  getReviewStatusMeta,
  normalizeReviewStatus,
  resolveReviewModerationHistory,
  resolveReviewReferences,
  type ReviewFilterKey,
  type ReviewSortKey,
  type ReviewStatus,
} from './reviews/reviewUtils';
import { useHistoryModal } from '../../utils/navigationHistory';

export interface AdminReviewsProps {
  reviews: Review[];
  products?: Product[];
  orders?: Order[];
  customers?: CustomerRecord[];
  activityLogs?: ActivityLog[];
  onApproveReview: (reviewId: string) => void | Promise<void>;
  onHideReview: (reviewId: string, hideReason?: string) => void | Promise<void>;
  onRejectReview?: (reviewId: string) => void | Promise<void>;
  onBulkModerateReviews?: (
    reviewIds: string[],
    targetStatus: 'approved' | 'hidden',
    hideReason?: string
  ) => void | Promise<void>;
  onDeleteReview: (reviewId: string) => void | Promise<void>;
  onUpdateReview: (updatedReview: Review) => void | Promise<void>;
  onAddDemoReview?: (newReview: Review) => void | Promise<void>;
  onOpenOrder?: (orderId: string) => void;
  onOpenCustomer?: (customerKey: string) => void;
  onOpenProduct?: (product: Product) => void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
}

const ITEMS_PER_PAGE = 20;

export const AdminReviews: React.FC<AdminReviewsProps> = ({
  reviews,
  products = [],
  orders = [],
  customers = [],
  activityLogs = [],
  onApproveReview,
  onHideReview,
  onRejectReview,
  onBulkModerateReviews,
  onDeleteReview,
  onUpdateReview,
  onAddDemoReview,
  onOpenOrder,
  onOpenCustomer,
  onOpenProduct,
  currentStaff,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const actorName = currentStaff?.name || 'Admin';

  // Filters, search, sort & pagination
  const [activeFilter, setActiveFilter] = useState<ReviewFilterKey>('all');
  const [productFilter, setProductFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<ReviewSortKey>('newest');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  // Bulk selection (R1)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkConfirmModal, setBulkConfirmModal] = useState<{
    action: 'approved' | 'hidden';
    ids: string[];
  } | null>(null);
  const [bulkHideReason, setBulkHideReason] = useState('');
  const [isApplyingBulk, setIsApplyingBulk] = useState(false);

  // Single-card Hide Reason modal (R11)
  const [hideModalReviewId, setHideModalReviewId] = useState<string | null>(null);
  const [hideReasonInput, setHideReasonInput] = useState('');
  const [isSubmittingHide, setIsSubmittingHide] = useState(false);

  // Single-card Delete confirmation modal (Fix 6)
  const [deleteTargetReview, setDeleteTargetReview] = useState<Review | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Inline Seller Reply composer (R3)
  const [replyingReviewId, setReplyingReviewId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [isSavingReply, setIsSavingReply] = useState(false);

  // Expandable "Reviewer's other reviews" drawer per card (R14)
  const [expandedOtherReviewsIds, setExpandedOtherReviewsIds] = useState<Record<string, boolean>>({});

  // Photo Lightbox Zoom
  const [zoomPhotoUrl, setZoomPhotoUrl] = useState<string | null>(null);

  // Edit Review Modal
  const [editingReview, setEditingReview] = useState<Review | null>(null);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editProductId, setEditProductId] = useState('');
  const [editRating, setEditRating] = useState(5);
  const [editStatus, setEditStatus] = useState<ReviewStatus>('approved');
  const [editComment, setEditComment] = useState('');
  const [editPhotos, setEditPhotos] = useState<string[]>([]);
  const [editPhotoUrlInput, setEditPhotoUrlInput] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const editFileInputRef = useRef<HTMLInputElement>(null);

  // Add Manual Review Modal (Part 6)
  const [isAddReviewOpen, setIsAddReviewOpen] = useState(false);
  const [addProductId, setAddProductId] = useState('');
  const [addCustomerName, setAddCustomerName] = useState('');
  const [addRating, setAddRating] = useState(5);
  const [addComment, setAddComment] = useState('');
  const [addDate, setAddDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [isAddingReview, setIsAddingReview] = useState(false);

  // Register overlays with LIFO history stack so Back closes top modal only
  useHistoryModal(
    Boolean(bulkConfirmModal),
    () => {
      if (!isApplyingBulk) setBulkConfirmModal(null);
    },
    'admin-reviews-bulk-confirm'
  );
  useHistoryModal(
    Boolean(hideModalReviewId),
    () => {
      if (!isSubmittingHide) setHideModalReviewId(null);
    },
    'admin-reviews-hide-modal'
  );
  useHistoryModal(
    Boolean(deleteTargetReview),
    () => {
      if (!isDeleting) setDeleteTargetReview(null);
    },
    'admin-reviews-delete-confirm'
  );
  useHistoryModal(
    Boolean(zoomPhotoUrl),
    () => setZoomPhotoUrl(null),
    'admin-reviews-photo-zoom'
  );
  useHistoryModal(
    Boolean(editingReview),
    () => {
      if (!isSavingEdit) setEditingReview(null);
    },
    'admin-reviews-edit'
  );
  useHistoryModal(
    isAddReviewOpen,
    () => {
      if (!isAddingReview) setIsAddReviewOpen(false);
    },
    'admin-reviews-add'
  );

  // Subtle transient feedback banner
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  useEffect(() => {
    if (!feedbackBanner) return;
    const tId = window.setTimeout(() => setFeedbackBanner(null), 4000);
    return () => window.clearTimeout(tId);
  }, [feedbackBanner]);

  // Analytics summary (Fix 1, C1, C2, C3, R13)
  const analytics = useMemo(
    () => computeReviewAnalytics(reviews, products, orders, isBn),
    [reviews, products, orders, isBn]
  );

  // Per-review enriched metadata lookup
  const enrichedMap = useMemo(() => {
    const map = new Map<
      string,
      {
        status: ReviewStatus;
        refs: ReturnType<typeof resolveReviewReferences>;
        suspicious: ReturnType<typeof detectSuspiciousReviewSignals>;
        pendingDays: number | null;
        modHistory: ReturnType<typeof resolveReviewModerationHistory>;
        reviewerKey: string | null;
        resolvedProduct: Product | null;
      }
    >();

    const nowMs = Date.now();
    for (const r of reviews) {
      const status = normalizeReviewStatus(r.status);
      const refs = resolveReviewReferences(r, orders, customers);
      const suspicious = detectSuspiciousReviewSignals(r.comment);
      const pendingDays = status === 'pending' ? computePendingAgeDays(r.createdAt, nowMs) : null;
      const modHistory = resolveReviewModerationHistory(r, activityLogs);
      const reviewerKey = getReliableReviewerKey(r, orders, customers);
      const resolvedProduct =
        products.find((p) => p.id === r.productId) ||
        products.find(
          (p) => r.productName && p.name.trim().toLowerCase() === r.productName.trim().toLowerCase()
        ) ||
        null;

      map.set(r.id, {
        status,
        refs,
        suspicious,
        pendingDays,
        modHistory,
        reviewerKey,
        resolvedProduct,
      });
    }
    return map;
  }, [reviews, orders, customers, activityLogs, products]);

  // R14: Reliable reviewer index (only reviews that carry a reliable customerId/customerKey/orderId)
  const reviewsByReliableKey = useMemo(() => {
    const buckets = new Map<string, Review[]>();
    for (const r of reviews) {
      const key = enrichedMap.get(r.id)?.reviewerKey;
      if (!key) continue;
      const arr = buckets.get(key) || [];
      arr.push(r);
      buckets.set(key, arr);
    }
    return buckets;
  }, [reviews, enrichedMap]);

  // Derived product dropdown options (products that actually have reviews + selected product from chart)
  const productFilterOptions = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const r of reviews) {
      const meta = enrichedMap.get(r.id);
      const pid = meta?.resolvedProduct?.id || r.productId || r.productName || 'unknown';
      const pName = meta?.resolvedProduct?.name || r.productName || r.productId || (isBn ? 'অজানা পণ্য' : 'Unknown');
      const existing = counts.get(pid);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(pid, { id: pid, name: pName, count: 1 });
      }
    }
    if (productFilter !== 'all' && !counts.has(productFilter)) {
      const catProd = products.find((p) => p.id === productFilter);
      if (catProd) {
        counts.set(catProd.id, { id: catProd.id, name: catProd.name, count: 0 });
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [reviews, enrichedMap, productFilter, products, isBn]);

  // Filter counts for chips
  const filterCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let hidden = 0;
    let rejected = 0;
    let withPhotos = 0;
    let lowRating = 0;
    let unreplied = 0;
    let featured = 0;

    for (const r of reviews) {
      const status = normalizeReviewStatus(r.status);
      if (status === 'pending') pending += 1;
      else if (status === 'approved') approved += 1;
      else if (status === 'hidden') hidden += 1;
      else if (status === 'rejected') rejected += 1;

      const hasPhotos = Array.isArray(r.photos) && r.photos.some((p) => typeof p === 'string' && p.trim() !== '');
      if (hasPhotos) withPhotos += 1;
      if ((Number(r.rating) || 0) <= 2) lowRating += 1;
      if (status === 'approved' && !(r.sellerReply && r.sellerReply.trim())) unreplied += 1;
      if (r.isFeatured) featured += 1;
    }

    return {
      all: reviews.length,
      pending,
      approved,
      hidden,
      rejected,
      with_photos: withPhotos,
      low_rating: lowRating,
      unreplied,
      featured,
    };
  }, [reviews]);

  // Filtered + sorted reviews
  const filteredReviews = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = reviews.filter((r) => {
      const meta = enrichedMap.get(r.id);
      const status = meta?.status || normalizeReviewStatus(r.status);

      if (activeFilter === 'pending' && status !== 'pending') return false;
      if (activeFilter === 'approved' && status !== 'approved') return false;
      if (activeFilter === 'hidden' && status !== 'hidden') return false;
      if (activeFilter === 'rejected' && status !== 'rejected') return false;
      if (activeFilter === 'with_photos') {
        const hasPhotos = Array.isArray(r.photos) && r.photos.some((p) => typeof p === 'string' && p.trim() !== '');
        if (!hasPhotos) return false;
      }
      if (activeFilter === 'low_rating' && (Number(r.rating) || 0) > 2) return false;
      if (activeFilter === 'unreplied' && (status !== 'approved' || Boolean(r.sellerReply?.trim()))) return false;
      if (activeFilter === 'featured' && !r.isFeatured) return false;

      if (productFilter !== 'all') {
        const pid = meta?.resolvedProduct?.id || r.productId || r.productName || 'unknown';
        if (pid !== productFilter) return false;
      }

      if (q) {
        const haystack = [
          r.productName || '',
          meta?.resolvedProduct?.name || '',
          r.customerName || '',
          r.userName || '',
          r.comment || '',
          r.orderId || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    filtered.sort((a, b) => {
      const tA = new Date(a.createdAt || 0).getTime() || 0;
      const tB = new Date(b.createdAt || 0).getTime() || 0;
      const rA = Number(a.rating) || 0;
      const rB = Number(b.rating) || 0;

      if (sortBy === 'oldest') return tA - tB;
      if (sortBy === 'highest_rating') return rB - rA || tB - tA;
      if (sortBy === 'lowest_rating') return rA - rB || tB - tA;
      if (sortBy === 'oldest_pending') {
        const pA = normalizeReviewStatus(a.status) === 'pending' ? 0 : 1;
        const pB = normalizeReviewStatus(b.status) === 'pending' ? 0 : 1;
        if (pA !== pB) return pA - pB;
        if (pA === 0) return tA - tB; // oldest pending first
        return tB - tA;
      }
      return tB - tA; // newest
    });

    return filtered;
  }, [reviews, enrichedMap, activeFilter, productFilter, searchQuery, sortBy]);

  // Reset page when filter inputs change
  useEffect(() => {
    setCurrentPage(1);
    setSelectedIds([]);
  }, [activeFilter, productFilter, searchQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredReviews.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedReviews = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredReviews.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredReviews, safePage]);

  const allInViewSelected =
    paginatedReviews.length > 0 && paginatedReviews.every((r) => selectedIds.includes(r.id));

  const toggleSelectAllInView = () => {
    if (allInViewSelected) {
      const pageSet = new Set(paginatedReviews.map((r) => r.id));
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      const merged = new Set(selectedIds);
      paginatedReviews.forEach((r) => merged.add(r.id));
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // R6: Export filtered CSV (zero reviewer PII)
  const handleExportCsv = () => {
    const csvContent = buildReviewsCsv(filteredReviews, isBn);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kenax-reviews-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setFeedbackBanner(
      isBn
        ? `${formatBnNumber(filteredReviews.length)}টি রিভিউয়ের CSV ডাউনলোড হয়েছে`
        : `Exported ${filteredReviews.length} reviews to CSV`
    );
  };

  // Bulk confirm execution (R1)
  const handleConfirmBulkAction = async () => {
    if (!bulkConfirmModal || bulkConfirmModal.ids.length === 0) return;
    setIsApplyingBulk(true);
    try {
      const { action, ids } = bulkConfirmModal;
      const reasonTrimmed = bulkHideReason.trim();
      if (onBulkModerateReviews) {
        await onBulkModerateReviews(ids, action, action === 'hidden' ? reasonTrimmed : undefined);
      } else {
        for (const id of ids) {
          if (action === 'approved') await onApproveReview(id);
          else await onHideReview(id, reasonTrimmed || undefined);
        }
      }
      setFeedbackBanner(
        action === 'approved'
          ? isBn
            ? `${formatBnNumber(ids.length)}টি রিভিউ অনুমোদন করা হয়েছে`
            : `Approved ${ids.length} reviews`
          : isBn
          ? `${formatBnNumber(ids.length)}টি রিভিউ লুকানো হয়েছে`
          : `Hidden ${ids.length} reviews`
      );
      setSelectedIds([]);
      setBulkConfirmModal(null);
      setBulkHideReason('');
    } finally {
      setIsApplyingBulk(false);
    }
  };

  // Single Hide submit (R11)
  const handleConfirmHide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hideModalReviewId) return;
    setIsSubmittingHide(true);
    try {
      await onHideReview(hideModalReviewId, hideReasonInput.trim() || undefined);
      setHideModalReviewId(null);
      setHideReasonInput('');
      setFeedbackBanner(isBn ? 'রিভিউটি লুকানো হয়েছে' : 'Review hidden');
    } finally {
      setIsSubmittingHide(false);
    }
  };

  // Single Delete confirm (Fix 6)
  const handleConfirmDelete = async () => {
    if (!deleteTargetReview) return;
    setIsDeleting(true);
    try {
      await onDeleteReview(deleteTargetReview.id);
      setSelectedIds((prev) => prev.filter((id) => id !== deleteTargetReview.id));
      setDeleteTargetReview(null);
      setFeedbackBanner(isBn ? 'রিভিউটি স্থায়ীভাবে মুছে ফেলা হয়েছে' : 'Review permanently deleted');
    } finally {
      setIsDeleting(false);
    }
  };

  // Seller Reply save (R3)
  const handleSaveSellerReply = async (review: Review) => {
    const trimmed = replyDraft.trim();
    if (!trimmed) return;
    setIsSavingReply(true);
    try {
      await onUpdateReview({
        ...review,
        sellerReply: trimmed,
        sellerReplyAt: new Date().toISOString(),
        sellerReplyBy: actorName,
      });
      setReplyingReviewId(null);
      setReplyDraft('');
      setFeedbackBanner(isBn ? 'বিক্রেতার উত্তর সংরক্ষণ করা হয়েছে' : 'Seller reply saved');
    } finally {
      setIsSavingReply(false);
    }
  };

  // Featured toggle (R12)
  const handleToggleFeatured = async (review: Review) => {
    const nextFeatured = !review.isFeatured;
    await onUpdateReview({
      ...review,
      isFeatured: nextFeatured,
    });
    setFeedbackBanner(
      nextFeatured
        ? isBn
          ? 'রিভিউটি ফিচার্ড হিসেবে চিহ্নিত হয়েছে'
          : 'Review marked as featured'
        : isBn
        ? 'ফিচার্ড চিহ্ন সরানো হয়েছে'
        : 'Removed featured mark'
    );
  };

  // Open Edit Modal
  const openEditModal = (review: Review) => {
    setEditingReview(review);
    setEditCustomerName(review.customerName || review.userName || '');
    setEditProductId(review.productId || '');
    setEditRating(Math.max(1, Math.min(5, Math.round(Number(review.rating) || 5))));
    setEditStatus(normalizeReviewStatus(review.status));
    setEditComment(review.comment || '');
    setEditPhotos(Array.isArray(review.photos) ? review.photos.filter(Boolean) : []);
    setEditPhotoUrlInput('');
  };

  const handleEditImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image')) {
        setEditPhotos((prev) => [...prev, reader.result as string]);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReview || !editComment.trim()) return;
    setIsSavingEdit(true);
    try {
      const chosenProduct = products.find((p) => p.id === editProductId);
      const updated: Review = {
        ...editingReview,
        customerName: editCustomerName.trim() || editingReview.customerName,
        userName: editCustomerName.trim() || editingReview.userName,
        productId: editProductId || editingReview.productId,
        productName: chosenProduct?.name || editingReview.productName,
        rating: editRating,
        status: editStatus,
        comment: editComment.trim(),
        photos: editPhotos.filter((p) => typeof p === 'string' && p.trim() !== ''),
        moderatedBy: actorName,
        moderatedByRole: currentStaff?.role || 'staff',
        moderatedAt: new Date().toISOString(),
        moderatedAction: 'edited',
      };
      await onUpdateReview(updated);
      setEditingReview(null);
      setFeedbackBanner(isBn ? 'রিভিউ আপডেট হয়েছে' : 'Review updated');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const openAddReviewModal = () => {
    setAddProductId(products[0]?.id || '');
    setAddCustomerName('');
    setAddRating(5);
    setAddComment('');
    setAddDate(new Date().toISOString().slice(0, 10));
    setIsAddReviewOpen(true);
  };

  const handleCreateAdminReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddDemoReview) return;
    const cleanName = addCustomerName.trim();
    const cleanComment = addComment.trim();
    const targetPid = addProductId || products[0]?.id || '';
    if (!cleanName || !cleanComment || !targetPid) return;

    setIsAddingReview(true);
    try {
      const chosenProduct = products.find((p) => p.id === targetPid);
      let createdIso = new Date().toISOString();
      if (addDate) {
        const parsed = new Date(`${addDate}T12:00:00`);
        if (!Number.isNaN(parsed.getTime())) {
          createdIso = parsed.toISOString();
        }
      }

      const newReview: Review = {
        id: `rev_admin_${Date.now()}`,
        productId: targetPid,
        productName: chosenProduct?.banglaName || chosenProduct?.name || targetPid,
        customerName: cleanName,
        userName: cleanName,
        rating: Math.max(1, Math.min(5, Math.round(addRating))),
        comment: cleanComment,
        photos: [],
        verifiedPurchase: false,
        status: 'approved',
        createdAt: createdIso,
        isDemo: true,
        isAdminAdded: true,
        source: 'admin_manual',
      };

      await onAddDemoReview(newReview);
      setIsAddReviewOpen(false);
      setFeedbackBanner(isBn ? 'রিভিউ যোগ করা হয়েছে' : 'Review added');
    } finally {
      setIsAddingReview(false);
    }
  };

  const resetAllFilters = () => {
    setActiveFilter('all');
    setProductFilter('all');
    setSearchQuery('');
    setSortBy('newest');
  };

  const filterChipDefs: Array<{ key: ReviewFilterKey; label: string; count: number }> = [
    { key: 'all', label: isBn ? 'সকল' : 'All', count: filterCounts.all },
    { key: 'pending', label: isBn ? 'পেন্ডিং' : 'Pending', count: filterCounts.pending },
    { key: 'approved', label: isBn ? 'অনুমোদিত' : 'Approved', count: filterCounts.approved },
    { key: 'hidden', label: isBn ? 'হাইড' : 'Hidden', count: filterCounts.hidden },
    { key: 'rejected', label: isBn ? 'বাতিল' : 'Rejected', count: filterCounts.rejected },
    { key: 'with_photos', label: isBn ? 'ছবিসহ' : 'With Photos', count: filterCounts.with_photos },
    { key: 'low_rating', label: isBn ? 'কম রেটিং' : 'Low Rating', count: filterCounts.low_rating },
    { key: 'unreplied', label: isBn ? 'উত্তর হয়নি' : 'Unreplied', count: filterCounts.unreplied },
    { key: 'featured', label: isBn ? 'ফিচার্ড' : 'Featured', count: filterCounts.featured },
  ];

  // Calm Bangla empty state copy per filter (Fix 10)
  const getEmptyStateCopy = (): { title: string; showReset: boolean } => {
    if (reviews.length === 0 && !searchQuery.trim() && activeFilter === 'all' && productFilter === 'all') {
      return {
        title: isBn ? 'এখনো কোনো কাস্টমার রিভিউ জমা পড়েনি' : 'No customer reviews have been submitted yet',
        showReset: false,
      };
    }
    if (searchQuery.trim()) {
      return {
        title: isBn
          ? `"${searchQuery.trim()}" অনুসন্ধানের সাথে কোনো রিভিউ মেলেনি`
          : `No reviews match "${searchQuery.trim()}"`,
        showReset: true,
      };
    }
    if (activeFilter === 'pending') {
      return {
        title: isBn ? 'মডারেশনের অপেক্ষায় কোনো রিভিউ নেই' : 'No reviews waiting for moderation',
        showReset: false,
      };
    }
    if (activeFilter === 'approved') {
      return {
        title: isBn ? 'কোনো অনুমোদিত রিভিউ নেই' : 'No approved reviews found',
        showReset: false,
      };
    }
    if (activeFilter === 'hidden') {
      return {
        title: isBn ? 'লুকানো অবস্থায় কোনো রিভিউ নেই' : 'No hidden reviews',
        showReset: false,
      };
    }
    if (activeFilter === 'rejected') {
      return {
        title: isBn ? 'বাতিলকৃত কোনো রিভিউ নেই' : 'No rejected reviews',
        showReset: false,
      };
    }
    if (activeFilter === 'low_rating') {
      return {
        title: isBn ? '১★ বা ২★ রেটিংয়ের কোনো রিভিউ নেই' : 'No low-rating (1★ or 2★) reviews',
        showReset: false,
      };
    }
    if (activeFilter === 'unreplied') {
      return {
        title: isBn ? 'উত্তর বাকি আছে এমন কোনো অনুমোদিত রিভিউ নেই' : 'All approved reviews have been replied to',
        showReset: false,
      };
    }
    if (activeFilter === 'featured') {
      return {
        title: isBn ? 'এখনো কোনো রিভিউ ফিচার্ড করা হয়নি' : 'No featured reviews yet',
        showReset: false,
      };
    }
    return {
      title: isBn ? 'নির্বাচিত ফিল্টারে কোনো রিভিউ পাওয়া যায়নি' : 'No reviews match the selected filters',
      showReset: true,
    };
  };

  const emptyState = getEmptyStateCopy();

  return (
    <div className="bg-[#FFF9EC] rounded-2xl p-3 sm:p-5 space-y-4 min-w-0 max-w-full overflow-x-hidden">
      {/* Header & Breadcrumb (Fix 7, E — ZERO subtitles) */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <nav className="text-xs font-medium text-slate-500 mb-1 flex items-center gap-1.5">
            <span>{isBn ? 'অ্যাডমিন' : 'Admin'}</span>
            <span>/</span>
            <span className="text-[#0F766E] font-semibold">
              {isBn ? 'রিভিউ মডারেশন' : 'Reviews Moderation'}
            </span>
          </nav>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            {isBn ? 'রিভিউ মডারেশন' : 'Reviews Moderation'}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {onAddDemoReview && (
            <button
              type="button"
              onClick={openAddReviewModal}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5F58] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
              <span>{isBn ? 'রিভিউ যোগ করুন' : 'Add Review'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredReviews.length === 0}
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border border-[#0F766E]/30 bg-white hover:bg-[#0F766E]/5 disabled:opacity-50 disabled:cursor-not-allowed text-[#0F766E] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{isBn ? 'CSV এক্সপোর্ট' : 'Export CSV'}</span>
          </button>
        </div>
      </header>

      {/* Subtle Feedback Toast */}
      {feedbackBanner && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-xl bg-white border border-[#0F766E]/30 text-slate-800 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 shadow-xs"
        >
          <span className="flex items-center gap-2">
            <BadgeCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span>{feedbackBanner}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
            aria-label={isBn ? 'বন্ধ করুন' : 'Dismiss'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Analytics Panel (Fix 1, C1, C2, C3, R13 — ZERO subtitles) */}
      <ReviewsAnalytics
        analytics={analytics}
        activeStatusFilter={activeFilter}
        onSelectStatusFilter={(st) => setActiveFilter(st)}
        onSelectProductFilter={(pid) => setProductFilter((prev) => (prev === pid ? 'all' : pid))}
        onOpenProduct={onOpenProduct}
        isBn={isBn}
      />

      {/* Filter Bar + Search + Product Dropdown + Sort (Fix 5, 8, 9, R2, R3, R9, R12) */}
      <section className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 space-y-3.5 shadow-xs">
        {/* Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {filterChipDefs.map((chip) => {
            const isActive = activeFilter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setActiveFilter(chip.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span>{chip.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[11px] font-bold tabular-nums ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {formatBnNumber(chip.count)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search + Result Count + Product Filter + Sort */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isBn
                  ? 'রিভিউ, পণ্য, অর্ডার বা কাস্টমার দিয়ে খুঁজুন...'
                  : 'Search comment, product, order, or customer...'
              }
              className="w-full h-10 pl-9 pr-9 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label={isBn ? 'অনুসন্ধান মুছুন' : 'Clear search'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="md:col-span-3">
            <select
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
              aria-label={isBn ? 'পণ্য অনুযায়ী ফিল্টার' : 'Filter by product'}
            >
              <option value="all">
                {isBn
                  ? `সব পণ্য (${formatBnNumber(reviews.length)})`
                  : `All Products (${reviews.length})`}
              </option>
              {productFilterOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name} ({isBn ? formatBnNumber(opt.count) : opt.count})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ReviewSortKey)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
              aria-label={isBn ? 'ক্রম সাজান' : 'Sort reviews'}
            >
              <option value="newest">{isBn ? 'নতুন আগে' : 'Newest First'}</option>
              <option value="oldest">{isBn ? 'পুরনো আগে' : 'Oldest First'}</option>
              <option value="oldest_pending">
                {isBn ? 'সবচেয়ে পুরনো পেন্ডিং আগে' : 'Oldest Pending First'}
              </option>
              <option value="highest_rating">{isBn ? 'সর্বোচ্চ রেটিং' : 'Highest Rating'}</option>
              <option value="lowest_rating">{isBn ? 'সর্বনিম্ন রেটিং' : 'Lowest Rating'}</option>
            </select>
          </div>

          {/* Search & filter match feedback (Fix 8) */}
          <div className="md:col-span-1 text-left md:text-right">
            <span className="inline-block text-xs font-bold text-slate-700 tabular-nums whitespace-nowrap">
              {isBn
                ? `${formatBnNumber(filteredReviews.length)}টি পাওয়া গেছে`
                : `${filteredReviews.length} found`}
            </span>
          </div>
        </div>

        {/* R1: Select-all-in-view & Bulk Actions Toolbar (NO bulk delete) */}
        {paginatedReviews.length > 0 && (
          <div className="pt-2.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allInViewSelected}
                onChange={toggleSelectAllInView}
                className="w-4 h-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
              />
              <span>
                {isBn
                  ? `এই পৃষ্ঠার সব নির্বাচন করুন (${formatBnNumber(paginatedReviews.length)}টি)`
                  : `Select all in view (${paginatedReviews.length})`}
              </span>
            </label>

            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-[#0F766E] tabular-nums">
                  {isBn
                    ? `${formatBnNumber(selectedIds.length)}টি নির্বাচিত`
                    : `${selectedIds.length} selected`}
                </span>
                <button
                  type="button"
                  onClick={() => setBulkConfirmModal({ action: 'approved', ids: selectedIds })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5F58] text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isBn ? 'নির্বাচিত অনুমোদন করুন' : 'Approve Selected'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkHideReason('');
                    setBulkConfirmModal({ action: 'hidden', ids: selectedIds });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>{isBn ? 'নির্বাচিত লুকান' : 'Hide Selected'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Clear'}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Reviews Feed / Empty State */}
      {filteredReviews.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 px-6 py-14 text-center space-y-3 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF9EC] border border-slate-200 text-[#0F766E] mx-auto flex items-center justify-center">
            <MessageSquare className="w-6 h-6" />
          </div>
          <p className="text-sm sm:text-base font-bold text-slate-800">{emptyState.title}</p>
          {emptyState.showReset && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F766E] cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isBn ? 'সব ফিল্টার রিসেট করুন' : 'Reset All Filters'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {paginatedReviews.map((review) => {
            const meta = enrichedMap.get(review.id);
            const status = meta?.status || normalizeReviewStatus(review.status);
            const statusMeta = getReviewStatusMeta(status, isBn);
            const isSelected = selectedIds.includes(review.id);
            const validPhotos = (review.photos || []).filter(
              (p) => typeof p === 'string' && p.trim() !== ''
            );
            const reviewerDisplayName = review.customerName || review.userName || (isBn ? 'কাস্টমার' : 'Customer');
            const isLowRating = (Number(review.rating) || 0) <= 2;

            // R14: same reviewer's other reviews when a reliable key exists
            const otherReviewsBySame =
              meta?.reviewerKey && reviewsByReliableKey.has(meta.reviewerKey)
                ? (reviewsByReliableKey.get(meta.reviewerKey) || []).filter((other) => other.id !== review.id)
                : [];
            const isOthersExpanded = Boolean(expandedOtherReviewsIds[review.id]);

            return (
              <article
                key={review.id}
                className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-3.5 transition-colors shadow-xs ${
                  isSelected ? 'border-[#0F766E] ring-2 ring-[#0F766E]/15' : 'border-slate-200'
                }`}
              >
                {/* Card Top Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectOne(review.id)}
                      aria-label={isBn ? 'রিভিউ নির্বাচন করুন' : 'Select review'}
                      className="mt-1 w-4 h-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E] shrink-0 cursor-pointer"
                    />
                    <div className="w-9 h-9 rounded-full bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center font-bold text-sm shrink-0">
                      {reviewerDisplayName.charAt(0).toUpperCase()}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900 break-words">
                          {reviewerDisplayName}
                        </span>

                        {/* Fix 4: SINGLE status badge per card */}
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>

                        {/* Fix 3 & Part 6 Honesty: Never mark admin-added reviews as Verified Buyer */}
                        {Boolean(review.isAdminAdded || review.source === 'admin_manual') ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                            {isBn ? 'অ্যাডমিন যোগ করেছেন' : 'Added by Admin'}
                          </span>
                        ) : meta?.refs.hasOrderLink ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            <BadgeCheck className="w-3 h-3 shrink-0" />
                            <span>{isBn ? 'ভেরিফাইড ক্রেতা' : 'Verified Buyer'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                            {isBn ? 'অর্ডার যাচাই হয়নি' : 'Order Unverified'}
                          </span>
                        )}

                        {/* R2: Low-Rating Alert */}
                        {isLowRating && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>{isBn ? 'কম রেটিং' : 'Low Rating'}</span>
                          </span>
                        )}

                        {/* R4: Suspicious Content Marker */}
                        {meta?.suspicious.isSuspicious && (
                          <span
                            title={meta.suspicious.reasons.join(', ')}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200"
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>{isBn ? 'সন্দেহজনক' : 'Suspicious'}</span>
                          </span>
                        )}

                        {/* R12: Featured Chip (Marigold Accent) */}
                        {review.isFeatured && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#F2A007]/15 text-[#926104] border border-[#F2A007]/40">
                            <Sparkles className="w-3 h-3 text-[#F2A007] shrink-0" />
                            <span>{isBn ? 'ফিচার্ড' : 'Featured'}</span>
                          </span>
                        )}

                        {/* R9: Pending Age Marker */}
                        {status === 'pending' && meta?.pendingDays !== null && meta?.pendingDays !== undefined && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 tabular-nums">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>
                              {isBn
                                ? `${formatBnNumber(meta.pendingDays)} দিন ধরে অপেক্ষায়`
                                : `Waiting ${meta.pendingDays}d`}
                            </span>
                          </span>
                        )}
                      </div>

                      {/* Product, Linked Order & Customer Links (Fix 3, R5) */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1 min-w-0">
                          <span className="text-slate-500">{isBn ? 'পণ্য:' : 'Product:'}</span>
                          {meta?.resolvedProduct && onOpenProduct ? (
                            <button
                              type="button"
                              onClick={() => onOpenProduct(meta.resolvedProduct!)}
                              className="font-semibold text-[#0F766E] hover:underline truncate cursor-pointer"
                            >
                              {meta.resolvedProduct.name}
                            </button>
                          ) : (
                            <span className="font-semibold text-slate-800">
                              {review.productName || review.productId}
                            </span>
                          )}
                        </span>

                        {meta?.refs.orderId && (
                          <span className="inline-flex items-center gap-1">
                            <span className="text-slate-500">{isBn ? 'অর্ডার:' : 'Order:'}</span>
                            {onOpenOrder && meta.refs.matchedOrder ? (
                              <button
                                type="button"
                                onClick={() => onOpenOrder(meta.refs.matchedOrder!.id)}
                                className="font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <span>#{meta.refs.matchedOrder.orderNumber || meta.refs.matchedOrder.id}</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            ) : (
                              <span className="font-semibold text-slate-700">#{meta.refs.orderId}</span>
                            )}
                          </span>
                        )}

                        {meta?.refs.customerKey && onOpenCustomer && (
                          <button
                            type="button"
                            onClick={() => onOpenCustomer(meta.refs.customerKey!)}
                            className="inline-flex items-center gap-1 font-semibold text-[#0F766E] hover:underline cursor-pointer"
                          >
                            <UserIcon className="w-3 h-3" />
                            <span>{isBn ? 'কাস্টমার প্রোফাইল' : 'Customer Profile'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right column: Full Date + Time (Fix 2) & Rating Stars */}
                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1.5 pl-6 sm:pl-0 shrink-0">
                    <div className="flex items-center gap-0.5" aria-label={`${review.rating} out of 5`}>
                      {[1, 2, 3, 4, 5].map((starIdx) => (
                        <Star
                          key={starIdx}
                          className={`w-4 h-4 ${
                            starIdx <= Math.round(Number(review.rating) || 0)
                              ? 'text-[#F2A007] fill-[#F2A007]'
                              : 'text-slate-200'
                          }`}
                        />
                      ))}
                      <span className="ml-1 text-xs font-bold text-slate-700 tabular-nums">
                        {formatBnNumber(review.rating)}/{formatBnNumber(5)}
                      </span>
                    </div>
                    <time className="text-[11px] font-medium text-slate-500 tabular-nums">
                      {formatReviewDateTime(review.createdAt, isBn)}
                    </time>
                  </div>
                </div>

                {/* Review Text */}
                <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap break-words bg-[#FFF9EC]/60 border border-slate-100 rounded-xl px-3.5 py-2.5">
                  {review.comment}
                </p>

                {/* Hide Reason Display when hidden (R11) */}
                {status === 'hidden' && review.hideReason && (
                  <div className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                    <span className="font-bold text-slate-900">
                      {isBn ? 'লুকানোর কারণ:' : 'Hide reason:'}{' '}
                    </span>
                    <span className="break-words">{review.hideReason}</span>
                  </div>
                )}

                {/* Attached Photos / Videos with Zoom (R8) */}
                {validPhotos.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {validPhotos.map((pUrl, idx) => {
                      const isVideo =
                        pUrl.toLowerCase().includes('.mp4') ||
                        pUrl.toLowerCase().includes('.webm') ||
                        pUrl.toLowerCase().includes('video');
                      if (isVideo) {
                        return (
                          <div
                            key={idx}
                            className="w-28 h-20 rounded-xl border border-slate-200 overflow-hidden bg-slate-900"
                          >
                            <video src={pUrl} controls className="w-full h-full object-cover" />
                          </div>
                        );
                      }
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setZoomPhotoUrl(pUrl)}
                          className="group relative w-16 h-16 sm:w-20 sm:h-20 rounded-xl border border-slate-200 overflow-hidden bg-slate-50 cursor-pointer"
                          title={isBn ? 'বড় করে দেখুন' : 'Zoom photo'}
                        >
                          <img
                            src={getDriveDirectImageUrl(pUrl)}
                            alt={isBn ? 'রিভিউ ছবি' : 'Review attachment'}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            onError={(e) => handleImageErrorFallback(e, pUrl)}
                          />
                          <span className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/20 flex items-center justify-center transition-colors">
                            <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Seller Reply Display & Inline Composer (R3) */}
                {review.sellerReply && replyingReviewId !== review.id && (
                  <div className="rounded-xl bg-[#0F766E]/5 border border-[#0F766E]/20 px-3.5 py-2.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#0F766E] inline-flex items-center gap-1.5">
                        <Reply className="w-3.5 h-3.5" />
                        <span>{isBn ? 'বিক্রেতার উত্তর' : 'Seller Reply'}</span>
                      </span>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        {review.sellerReplyAt && (
                          <span>{formatReviewDateTime(review.sellerReplyAt, isBn)}</span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setReplyingReviewId(review.id);
                            setReplyDraft(review.sellerReply || '');
                          }}
                          className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                        >
                          {isBn ? 'সম্পাদনা' : 'Edit'}
                        </button>
                      </div>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-800 whitespace-pre-wrap break-words">
                      {review.sellerReply}
                    </p>
                  </div>
                )}

                {replyingReviewId === review.id && (
                  <div className="rounded-xl border border-[#0F766E]/30 bg-white p-3 space-y-2">
                    <label className="block text-xs font-bold text-slate-800">
                      {isBn ? 'বিক্রেতার উত্তর লিখুন' : 'Write Seller Reply'}
                    </label>
                    <textarea
                      rows={2}
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      placeholder={isBn ? 'কাস্টমারের রিভিউয়ের উত্তর লিখুন...' : 'Write your official store reply...'}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingReviewId(null);
                          setReplyDraft('');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        {isBn ? 'বাতিল' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        disabled={isSavingReply || !replyDraft.trim()}
                        onClick={() => handleSaveSellerReply(review)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5F58] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{isSavingReply ? (isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...') : (isBn ? 'উত্তর সেভ করুন' : 'Save Reply')}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* R10: Recorded Moderation History (actor + timestamp, never fabricated) */}
                {meta?.modHistory && (
                  <p className="text-[11px] text-slate-500 font-medium">
                    {meta.modHistory.actionLabel}: <span className="text-slate-700 font-semibold">{meta.modHistory.actorName}</span> ·{' '}
                    {formatShortDate(meta.modHistory.timestamp, isBn)}
                  </p>
                )}

                {/* R14: Reviewer's Other Reviews (only when reliable key exists and >= 1 other review exists) */}
                {otherReviewsBySame.length > 0 && (
                  <div className="border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedOtherReviewsIds((prev) => ({ ...prev, [review.id]: !prev[review.id] }))
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                    >
                      <span>
                        {isBn
                          ? `এই ক্রেতার আরও ${formatBnNumber(otherReviewsBySame.length)}টি রিভিউ`
                          : `${otherReviewsBySame.length} other review(s) by this buyer`}
                      </span>
                      {isOthersExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>

                    {isOthersExpanded && (
                      <div className="mt-2 space-y-1.5 pl-3 border-l-2 border-[#0F766E]/30">
                        {otherReviewsBySame.map((other) => {
                          const oMeta = getReviewStatusMeta(normalizeReviewStatus(other.status), isBn);
                          return (
                            <div
                              key={other.id}
                              className="p-2 rounded-lg bg-slate-50 border border-slate-100 text-xs space-y-1"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-slate-800">
                                  {other.productName || other.productId}
                                </span>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-slate-700 tabular-nums">
                                    {formatBnNumber(other.rating)} <span className="text-[#F2A007]">★</span>
                                  </span>
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${oMeta.badgeClass}`}>
                                    {oMeta.label}
                                  </span>
                                  <span className="text-[11px] text-slate-500">
                                    {formatShortDate(other.createdAt, isBn)}
                                  </span>
                                </div>
                              </div>
                              <p className="text-slate-600 line-clamp-2">{other.comment}</p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Card Footer Actions */}
                <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => onApproveReview(review.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5F58] text-white text-xs font-semibold cursor-pointer transition-colors"
                      >
                        {status === 'hidden' ? <Eye className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                        <span>
                          {status === 'hidden'
                            ? isBn
                              ? 'প্রকাশ করুন'
                              : 'Publish'
                            : isBn
                            ? 'অনুমোদন করুন'
                            : 'Approve'}
                        </span>
                      </button>
                    )}

                    {status !== 'hidden' && (
                      <button
                        type="button"
                        onClick={() => {
                          setHideModalReviewId(review.id);
                          setHideReasonInput(review.hideReason || '');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>{isBn ? 'লুকান' : 'Hide'}</span>
                      </button>
                    )}

                    {status !== 'rejected' && onRejectReview && (
                      <button
                        type="button"
                        onClick={() => onRejectReview(review.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer transition-colors"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{isBn ? 'বাতিল করুন' : 'Reject'}</span>
                      </button>
                    )}

                    {!review.sellerReply && replyingReviewId !== review.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingReviewId(review.id);
                          setReplyDraft('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0F766E]/30 bg-white hover:bg-[#0F766E]/5 text-[#0F766E] text-xs font-semibold cursor-pointer transition-colors"
                      >
                        <Reply className="w-3.5 h-3.5" />
                        <span>{isBn ? 'উত্তর লিখুন' : 'Reply'}</span>
                      </button>
                    )}

                    {status === 'approved' && (
                      <button
                        type="button"
                        onClick={() => handleToggleFeatured(review)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                          review.isFeatured
                            ? 'border-[#F2A007] bg-[#F2A007]/15 text-[#926104]'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <Sparkles className={`w-3.5 h-3.5 ${review.isFeatured ? 'text-[#F2A007]' : 'text-slate-400'}`} />
                        <span>
                          {review.isFeatured
                            ? isBn
                              ? 'ফিচার্ড সরান'
                              : 'Unfeature'
                            : isBn
                            ? 'ফিচার্ড করুন'
                            : 'Feature'}
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(review)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{isBn ? 'সম্পাদনা' : 'Edit'}</span>
                    </button>

                    {/* Fix 6: Visible text label ("মুছুন") + Bangla confirmation dialog */}
                    <button
                      type="button"
                      onClick={() => setDeleteTargetReview(review)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isBn ? 'মুছুন' : 'Delete'}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination (Fix 9) */}
      {totalPages > 1 && (
        <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium text-slate-600 tabular-nums">
            {isBn
              ? `পৃষ্ঠা ${formatBnNumber(safePage)} / ${formatBnNumber(totalPages)}`
              : `Page ${safePage} of ${totalPages}`}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>{isBn ? 'আগের' : 'Prev'}</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <span>{isBn ? 'পরের' : 'Next'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Fix 6: Single Delete Bangla Confirmation Dialog */}
      {deleteTargetReview && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <h2 className="text-base font-bold text-slate-900">
                  {isBn ? 'রিভিউ মুছে ফেলুন' : 'Delete Review'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  {isBn
                    ? `আপনি কি নিশ্চিত যে "${deleteTargetReview.productName || deleteTargetReview.productId}" পণ্যের এই রিভিউটি স্থায়ীভাবে মুছে ফেলতে চান?`
                    : `Are you sure you want to permanently delete this review for "${deleteTargetReview.productName || deleteTargetReview.productId}"?`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTargetReview(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700 cursor-pointer"
              >
                {isBn ? 'না, ফিরে যান' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold cursor-pointer"
              >
                {isDeleting ? (isBn ? 'মুছছে...' : 'Deleting...') : (isBn ? 'হ্যাঁ, মুছুন' : 'Yes, Delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* R11: Optional Hide Reason Modal */}
      {hideModalReviewId && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmHide}
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                {isBn ? 'রিভিউ লুকান' : 'Hide Review'}
              </h2>
              <button
                type="button"
                onClick={() => setHideModalReviewId(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                {isBn ? 'লুকানোর কারণ (ঐচ্ছিক)' : 'Reason for hiding (optional)'}
              </label>
              <input
                type="text"
                value={hideReasonInput}
                onChange={(e) => setHideReasonInput(e.target.value)}
                maxLength={240}
                placeholder={isBn ? 'যেমন: অপ্রাসঙ্গিক লেখা বা স্প্যাম' : 'e.g., Off-topic or spam'}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setHideModalReviewId(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSubmittingHide}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs sm:text-sm font-semibold cursor-pointer"
              >
                {isSubmittingHide ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...') : (isBn ? 'রিভিউ লুকান' : 'Hide Review')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* R1: Bulk Moderation Confirmation Modal (NO bulk delete) */}
      {bulkConfirmModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 shadow-xl">
            <h2 className="text-base font-bold text-slate-900">
              {bulkConfirmModal.action === 'approved'
                ? isBn
                  ? `${formatBnNumber(bulkConfirmModal.ids.length)}টি রিভিউ অনুমোদন করবেন?`
                  : `Approve ${bulkConfirmModal.ids.length} selected reviews?`
                : isBn
                ? `${formatBnNumber(bulkConfirmModal.ids.length)}টি রিভিউ লুকাবেন?`
                : `Hide ${bulkConfirmModal.ids.length} selected reviews?`}
            </h2>

            {bulkConfirmModal.action === 'hidden' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  {isBn ? 'লুকানোর কারণ (ঐচ্ছিক)' : 'Hide reason (optional)'}
                </label>
                <input
                  type="text"
                  value={bulkHideReason}
                  onChange={(e) => setBulkHideReason(e.target.value)}
                  placeholder={isBn ? 'সকল নির্বাচিত রিভিউতে প্রযোজ্য কারণ' : 'Reason applied to selected reviews'}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isApplyingBulk}
                onClick={() => setBulkConfirmModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isApplyingBulk}
                onClick={handleConfirmBulkAction}
                className={`px-4 py-2 rounded-xl text-white text-xs sm:text-sm font-semibold cursor-pointer ${
                  bulkConfirmModal.action === 'approved'
                    ? 'bg-[#0F766E] hover:bg-[#0D5F58]'
                    : 'bg-slate-800 hover:bg-slate-900'
                }`}
              >
                {isApplyingBulk
                  ? isBn
                    ? 'প্রক্রিয়া চলছে...'
                    : 'Applying...'
                  : bulkConfirmModal.action === 'approved'
                  ? isBn
                    ? 'অনুমোদন করুন'
                    : 'Confirm Approve'
                  : isBn
                  ? 'লুকান'
                  : 'Confirm Hide'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Review Modal (Clean Form — Media Explorer removed per R8) */}
      {editingReview && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEditModal}
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-5 space-y-4 shadow-xl my-auto"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">
                {isBn ? 'রিভিউ সম্পাদনা' : 'Edit Review'}
              </h2>
              <button
                type="button"
                onClick={() => setEditingReview(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  {isBn ? 'কাস্টমারের নাম' : 'Customer Name'}
                </label>
                <input
                  type="text"
                  value={editCustomerName}
                  onChange={(e) => setEditCustomerName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  {isBn ? 'পণ্য' : 'Product'}
                </label>
                <select
                  value={editProductId}
                  onChange={(e) => setEditProductId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                  {!products.some((p) => p.id === editProductId) && editProductId && (
                    <option value={editProductId}>{editingReview.productName || editProductId}</option>
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  {isBn ? 'রেটিং' : 'Rating'}
                </label>
                <div className="h-10 px-3 rounded-xl border border-slate-200 flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((starVal) => (
                    <button
                      key={starVal}
                      type="button"
                      onClick={() => setEditRating(starVal)}
                      className="p-0.5 cursor-pointer"
                    >
                      <Star
                        className={`w-5 h-5 ${
                          starVal <= editRating ? 'text-[#F2A007] fill-[#F2A007]' : 'text-slate-200'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  {isBn ? 'স্ট্যাটাস' : 'Status'}
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as ReviewStatus)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                >
                  <option value="approved">{isBn ? 'অনুমোদিত' : 'Approved'}</option>
                  <option value="pending">{isBn ? 'পেন্ডিং' : 'Pending'}</option>
                  <option value="hidden">{isBn ? 'হাইড' : 'Hidden'}</option>
                  <option value="rejected">{isBn ? 'বাতিল' : 'Rejected'}</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                {isBn ? 'রিভিউ লেখা' : 'Review Comment'}
              </label>
              <textarea
                rows={3}
                value={editComment}
                onChange={(e) => setEditComment(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  {isBn ? 'ছবি / মিডিয়া' : 'Photos / Media'}
                </label>
                <button
                  type="button"
                  onClick={() => editFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{isBn ? 'ফাইল যোগ করুন' : 'Upload File'}</span>
                </button>
                <input
                  ref={editFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleEditImageFileSelect}
                  className="hidden"
                />
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={editPhotoUrlInput}
                  onChange={(e) => setEditPhotoUrlInput(e.target.value)}
                  placeholder={isBn ? 'ইমেজ URL পেস্ট করুন...' : 'Paste image URL...'}
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (editPhotoUrlInput.trim()) {
                      setEditPhotos((prev) => [...prev, editPhotoUrlInput.trim()]);
                      setEditPhotoUrlInput('');
                    }
                  }}
                  className="px-3 h-9 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBn ? 'যোগ' : 'Add'}</span>
                </button>
              </div>

              {editPhotos.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {editPhotos.map((pUrl, idx) => (
                    <div
                      key={idx}
                      className="relative w-14 h-14 rounded-lg border border-slate-200 overflow-hidden bg-slate-50"
                    >
                      <img
                        src={getDriveDirectImageUrl(pUrl)}
                        alt=""
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                      <button
                        type="button"
                        onClick={() => setEditPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                        aria-label={isBn ? 'ছবি সরান' : 'Remove photo'}
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingReview(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5F58] text-white text-xs sm:text-sm font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSavingEdit ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...') : (isBn ? 'সেভ করুন' : 'Save Changes')}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Review Modal (Bottom sheet on mobile, Popup on desktop) */}
      {isAddReviewOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateAdminReview}
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 w-full sm:max-w-lg p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">
                {isBn ? 'নতুন রিভিউ যোগ করুন' : 'Add Review'}
              </h2>
              <button
                type="button"
                onClick={() => setIsAddReviewOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isBn ? 'পণ্য *' : 'Product *'}
                </label>
                <select
                  required
                  value={addProductId}
                  onChange={(e) => setAddProductId(e.target.value)}
                  className="w-full h-11 sm:h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                >
                  {products.length === 0 ? (
                    <option value="">{isBn ? 'কোনো পণ্য নেই' : 'No products'}</option>
                  ) : (
                    products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.banglaName ? `${p.banglaName} (${p.name})` : p.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isBn ? 'কাস্টমারের নাম *' : 'Customer Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={addCustomerName}
                    onChange={(e) => setAddCustomerName(e.target.value)}
                    placeholder={isBn ? 'যেমন: মোঃ তানভীর আহমেদ' : 'Customer name'}
                    className="w-full h-11 sm:h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isBn ? 'তারিখ' : 'Date'}
                  </label>
                  <input
                    type="date"
                    value={addDate}
                    onChange={(e) => setAddDate(e.target.value)}
                    className="w-full h-11 sm:h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isBn ? 'রেটিং' : 'Rating'}
                </label>
                <div className="min-h-[44px] sm:min-h-[40px] px-3 rounded-xl border border-slate-200 flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((starVal) => (
                    <button
                      key={starVal}
                      type="button"
                      onClick={() => setAddRating(starVal)}
                      className="p-1.5 cursor-pointer"
                      aria-label={`${starVal} stars`}
                    >
                      <Star
                        className={`w-6 h-6 ${
                          starVal <= addRating ? 'text-[#F2A007] fill-[#F2A007]' : 'text-slate-200'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-auto text-xs font-bold text-slate-600 tabular-nums">
                    {formatBnNumber(addRating)}/৫
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isBn ? 'রিভিউ লেখা *' : 'Comment *'}
                </label>
                <textarea
                  rows={3}
                  required
                  value={addComment}
                  onChange={(e) => setAddComment(e.target.value)}
                  placeholder={isBn ? 'কাস্টমারের অভিজ্ঞতা লিখুন...' : 'Write review comment...'}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsAddReviewOpen(false)}
                className="min-h-[44px] sm:min-h-[38px] px-4 rounded-xl border border-slate-200 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isAddingReview || !addProductId || !addCustomerName.trim() || !addComment.trim()}
                className="min-h-[44px] sm:min-h-[38px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D5F58] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                <span>{isAddingReview ? (isBn ? 'যোগ হচ্ছে...' : 'Saving...') : (isBn ? 'রিভিউ যোগ করুন' : 'Save Review')}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Photo Lightbox Zoom Modal */}
      {zoomPhotoUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/80 flex items-center justify-center p-4"
          onClick={() => setZoomPhotoUrl(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="relative max-w-3xl max-h-[85vh] rounded-2xl overflow-hidden bg-white p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomPhotoUrl(null)}
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-slate-900/75 text-white flex items-center justify-center hover:bg-slate-900 cursor-pointer z-10"
              aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={getDriveDirectImageUrl(zoomPhotoUrl)}
              alt={isBn ? 'রিভিউ ছবি' : 'Review photo'}
              className="max-w-full max-h-[80vh] object-contain rounded-xl"
              referrerPolicy="no-referrer"
              onError={(e) => handleImageErrorFallback(e, zoomPhotoUrl)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
