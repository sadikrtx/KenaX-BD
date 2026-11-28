import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  FileText,
  Plus,
  Trash2,
  Edit3,
  Copy,
  Eye,
  Save,
  CheckCircle2,
  AlertTriangle,
  Search,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Star,
  Table,
  Link2,
  Undo2,
  Redo2,
  Maximize2,
  Minimize2,
  AlertCircle,
  Info,
  Lightbulb,
  Monitor,
  Smartphone,
  ExternalLink,
  Highlighter,
  Palette,
  ClipboardPaste,
  Clock,
  Globe,
  X,
  Heading2,
  Heading3,
  Pilcrow,
  ZoomIn,
  ZoomOut,
  Image as ImageIcon,
  Video,
  Rows3,
  Columns3,
  PaintBucket,
  Upload,
  Minus,
  Check,
} from 'lucide-react';
import type { SiteSettings, StorePolicy } from '../../types/index.ts';
import { DEFAULT_STORE_POLICIES } from '../../data/defaultPolicies.ts';
import {
  POLICY_STARTER_TEMPLATES,
  POLICY_TABLE_BG_SWATCHES,
  checkDuplicatePolicyName,
  buildPolicySlugFromName,
  sanitizePolicyHtml,
  sanitizePolicyMediaUrl,
  normalizePolicyVideoUrl,
  ensurePolicyRichHtml,
  normalizePastedPolicyContent,
  runPolicyPrePublishChecks,
  preparePolicyStorefrontHtml,
  normalizeStorePolicyRecord,
  type PolicyStarterTemplate,
} from '../../utils/policyRichTextEngine.ts';
import { getStoreContactInfo } from '../../utils/storefrontHelpers.ts';

interface AdminPoliciesSettingsProps {
  settings: SiteSettings;
  onUpdateSettings: (newSettings: SiteSettings) => Promise<void> | void;
  onRecordAudit?: (
    action: string,
    category: 'settings' | 'security' | 'order' | 'product' | 'staff',
    targetId?: string,
    details?: string
  ) => void;
  currentStaffName?: string;
}

const TEXT_COLOR_SWATCHES = [
  { label: 'ডিফল্ট (কালচে)', hex: '#1e293b' },
  { label: 'ডিপ টিল', hex: '#0f766e' },
  { label: 'লাল (সতর্কতা)', hex: '#b91c1c' },
  { label: 'ম্যারিগোল্ড', hex: '#d97706' },
  { label: 'সবুজ', hex: '#15803d' },
  { label: 'নীল', hex: '#1d4ed8' },
];

const HIGHLIGHT_SWATCHES = [
  { label: 'হলুদ মার্কার', hex: '#fef08a' },
  { label: 'ম্যারিগোল্ড মার্কার', hex: '#fde68a' },
  { label: 'হালকা টিল', hex: '#ccfbf1' },
  { label: 'হালকা লাল', hex: '#fecdd3' },
  { label: 'হালকা সবুজ', hex: '#dcfce7' },
];

function formatBanglaDateTime(isoString?: string): string {
  if (!isoString) return 'হালনাগাদ তারিখ নেই';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return d.toLocaleDateString('bn-BD', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return isoString;
  }
}

function formatBanglaTimeOnly(isoString?: string): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('bn-BD', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const AdminPoliciesSettings: React.FC<AdminPoliciesSettingsProps> = ({
  settings,
  onUpdateSettings,
  onRecordAudit,
  currentStaffName = 'অ্যাডমিন',
}) => {
  const normalizedInitialPolicies = useMemo(() => {
    const raw =
      Array.isArray(settings.storePolicies) && settings.storePolicies.length > 0
        ? settings.storePolicies
        : DEFAULT_STORE_POLICIES;
    return raw
      .map((p, idx) => normalizeStorePolicyRecord(p, idx))
      .sort((a, b) => a.order - b.order);
  }, [settings.storePolicies]);

  const [policies, setPolicies] = useState<StorePolicy[]>(normalizedInitialPolicies);
  const [viewMode, setViewMode] = useState<'list' | 'editor'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  // Starter selector sheet when clicking "+ নতুন পলিসি"
  const [showStarterPicker, setShowStarterPicker] = useState(false);

  // Delete confirmation dialog state (no window.confirm)
  const [policyToDelete, setPolicyToDelete] = useState<StorePolicy | null>(null);

  // Unsaved changes guard when leaving editor
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

  // Z4 Publish Preview modal state (Desktop / 360px Mobile)
  const [previewTargetPolicy, setPreviewTargetPolicy] = useState<StorePolicy | null>(null);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');

  // Toast feedback
  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Editor state
  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [editorTitle, setEditorTitle] = useState('');
  const [editorSlug, setEditorSlug] = useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [editorStatus, setEditorStatus] = useState<'published' | 'draft'>('draft');
  const [editorShowInFooter, setEditorShowInFooter] = useState(true);
  const [editorInternalNote, setEditorInternalNote] = useState('');
  const [editorHtml, setEditorHtml] = useState('');
  const [isEditorDirty, setIsEditorDirty] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pasteAsPlainTextMode, setPasteAsPlainTextMode] = useState(false);
  const [lastAutosavedAt, setLastAutosavedAt] = useState<string | null>(null);

  // Toolbar popovers
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [showHighlightMenu, setShowHighlightMenu] = useState(false);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkTextInput, setLinkTextInput] = useState('');
  const [showImagePopover, setShowImagePopover] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [imageAltInput, setImageAltInput] = useState('');
  const [showVideoPopover, setShowVideoPopover] = useState(false);
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [showTableHeaderColorMenu, setShowTableHeaderColorMenu] = useState(false);
  const [showTableColColorMenu, setShowTableColColorMenu] = useState(false);
  const [copiedSlugId, setCopiedSlugId] = useState<string | null>(null);

  // Undo/Redo history stack for deterministic custom block insertions
  const [historyStack, setHistoryStack] = useState<string[]>([]);
  const [historyPointer, setHistoryPointer] = useState<number>(-1);

  const editorRef = useRef<HTMLDivElement | null>(null);
  const activeTableColIndexRef = useRef<number>(0);

  useEffect(() => {
    setPolicies(normalizedInitialPolicies);
  }, [normalizedInitialPolicies]);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ type, text });
    setTimeout(() => {
      setToastMessage((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  /**
   * Persist updated policies array to SiteSettings + legacy top-level policy fields
   */
  const persistPoliciesToSettings = async (
    updatedList: StorePolicy[],
    auditSummary: string
  ) => {
    setIsSaving(true);
    try {
      const ordered = updatedList.map((p, idx) => ({
        ...normalizeStorePolicyRecord(p, idx),
        order: idx + 1,
      }));

      const returnPol = ordered.find((p) => p.slug === 'return' || p.id === 'pol-return');
      const exchangePol = ordered.find((p) => p.slug === 'exchange' || p.id === 'pol-exchange');
      const privacyPol = ordered.find((p) => p.slug === 'privacy' || p.id === 'pol-privacy');
      const termsPol = ordered.find((p) => p.slug === 'terms' || p.id === 'pol-terms');
      const refundPol = ordered.find((p) => p.slug === 'refund' || p.id === 'pol-refund');

      const nextSettings: SiteSettings = {
        ...settings,
        storePolicies: ordered,
        returnPolicy: returnPol ? returnPol.content : settings.returnPolicy,
        exchangePolicy: exchangePol ? exchangePol.content : settings.exchangePolicy,
        privacyPolicy: privacyPol ? privacyPol.content : settings.privacyPolicy,
        termsOfService: termsPol ? termsPol.content : settings.termsOfService,
        refundPolicy: refundPol ? refundPol.content : settings.refundPolicy,
      };

      setPolicies(ordered);
      await onUpdateSettings(nextSettings);
      onRecordAudit?.('Policies Updated', 'settings', 'store-policies', auditSummary);
    } finally {
      setIsSaving(false);
    }
  };

  // Duplicate name check in real-time inside the editor
  const duplicateNameCheck = useMemo(() => {
    return checkDuplicatePolicyName(editorTitle, policies, editingPolicyId);
  }, [editorTitle, policies, editingPolicyId]);

  // Z2 Pre-publish checks in real-time inside the editor
  const prePublishCheck = useMemo(() => {
    return runPolicyPrePublishChecks(editorHtml);
  }, [editorHtml]);

  // Autosave draft to localStorage while editing so work is never lost
  useEffect(() => {
    if (viewMode !== 'editor' || !isEditorDirty || !editingPolicyId) return;
    const timer = setTimeout(() => {
      try {
        const draftPayload = {
          id: editingPolicyId,
          title: editorTitle,
          slug: editorSlug,
          status: editorStatus,
          showInFooter: editorShowInFooter,
          internalNote: editorInternalNote,
          content: editorHtml,
          savedAt: new Date().toISOString(),
        };
        localStorage.setItem(`kenax_policy_draft_${editingPolicyId}`, JSON.stringify(draftPayload));
        setLastAutosavedAt(draftPayload.savedAt);
      } catch {
        // Ignore storage quota errors
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, [
    viewMode,
    isEditorDirty,
    editingPolicyId,
    editorTitle,
    editorSlug,
    editorStatus,
    editorShowInFooter,
    editorInternalNote,
    editorHtml,
  ]);

  const pushHistorySnapshot = (nextHtml: string) => {
    setHistoryStack((prev) => {
      const sliced = prev.slice(0, historyPointer + 1);
      const updated = [...sliced, nextHtml].slice(-40);
      setHistoryPointer(updated.length - 1);
      return updated;
    });
  };

  const syncDomToEditorHtml = (html: string, recordHistory = true) => {
    if (editorRef.current && editorRef.current.innerHTML !== html) {
      editorRef.current.innerHTML = html;
    }
    setEditorHtml(html);
    if (recordHistory) {
      pushHistorySnapshot(html);
    }
  };

  // Populate contenteditable DOM when opening the editor
  useEffect(() => {
    if (viewMode === 'editor' && editorRef.current) {
      if (editorRef.current.innerHTML !== editorHtml) {
        editorRef.current.innerHTML = editorHtml;
      }
    }
  }, [viewMode]);

  const openEditorForExistingPolicy = (policy: StorePolicy) => {
    const richHtml = ensurePolicyRichHtml(policy.content || '');
    setEditingPolicyId(policy.id);
    setIsCreatingNew(false);
    setEditorTitle(policy.title || policy.titleBn || '');
    setEditorSlug(policy.slug || buildPolicySlugFromName(policy.title));
    setSlugManuallyEdited(true);
    setEditorStatus(policy.status === 'draft' || !policy.active ? 'draft' : 'published');
    setEditorShowInFooter(policy.showInFooter !== false);
    setEditorInternalNote(policy.internalNote || '');
    setEditorHtml(richHtml);
    setHistoryStack([richHtml]);
    setHistoryPointer(0);
    setIsEditorDirty(false);
    setLastAutosavedAt(null);
    setIsFullscreen(false);
    setViewMode('editor');
    setTimeout(() => {
      if (editorRef.current) {
        editorRef.current.innerHTML = richHtml;
      }
    }, 0);
  };

  const openEditorWithStarter = (starter: PolicyStarterTemplate) => {
    const newId = `pol-${Date.now()}`;
    let candidateTitle = starter.defaultTitle || '';
    // If starter title already exists, leave it so the owner sees or customises it, or append if custom
    const candidateSlug =
      starter.defaultSlug || buildPolicySlugFromName(candidateTitle, policies.length + 1);
    const initialHtml = starter.skeletonHtml;

    setEditingPolicyId(newId);
    setIsCreatingNew(true);
    setEditorTitle(candidateTitle);
    setEditorSlug(candidateSlug);
    setSlugManuallyEdited(false);
    setEditorStatus('draft');
    setEditorShowInFooter(true);
    setEditorInternalNote('');
    setEditorHtml(initialHtml);
    setHistoryStack([initialHtml]);
    setHistoryPointer(0);
    setIsEditorDirty(true);
    setLastAutosavedAt(null);
    setShowStarterPicker(false);
    setIsFullscreen(false);
    setViewMode('editor');
    setTimeout(() => {
      if (editorRef.current) {
        editorRef.current.innerHTML = initialHtml;
      }
    }, 0);
  };

  const handleDuplicatePolicy = async (policy: StorePolicy) => {
    let copyIndex = 1;
    let candidateTitle = `${policy.title} (কপি)`;
    while (checkDuplicatePolicyName(candidateTitle, policies).isDuplicate) {
      copyIndex++;
      candidateTitle = `${policy.title} (কপি ${copyIndex})`;
    }
    const nowIso = new Date().toISOString();
    const duplicated: StorePolicy = {
      ...policy,
      id: `pol-${Date.now()}`,
      title: candidateTitle,
      titleBn: candidateTitle,
      slug: `${policy.slug}-copy-${Date.now().toString().slice(-4)}`,
      status: 'draft',
      active: false,
      lastEditedBy: currentStaffName,
      updatedAt: nowIso,
      order: policies.length + 1,
    };

    const nextList = [...policies, duplicated];
    await persistPoliciesToSettings(nextList, `Duplicated policy "${policy.title}" as draft`);
    showToast(`"${duplicated.title}" খসড়া হিসেবে কপি করা হয়েছে`);
  };

  const handleConfirmDeletePolicy = async () => {
    if (!policyToDelete) return;
    const target = policyToDelete;
    setPolicyToDelete(null);
    const nextList = policies.filter((p) => p.id !== target.id);
    await persistPoliciesToSettings(nextList, `Deleted policy "${target.title}"`);
    showToast(`"${target.title}" মুছে ফেলা হয়েছে`);
  };

  const handleToggleFooterVisibility = async (policyId: string) => {
    const nextList = policies.map((p) => {
      if (p.id !== policyId) return p;
      const nextShow = p.showInFooter === false ? true : false;
      return {
        ...p,
        showInFooter: nextShow,
        lastEditedBy: currentStaffName,
        updatedAt: new Date().toISOString(),
      };
    });
    await persistPoliciesToSettings(nextList, `Toggled footer visibility for policy ${policyId}`);
  };

  const handleTogglePublishStatus = async (policy: StorePolicy) => {
    const currentlyPublished = policy.status !== 'draft' && policy.active !== false;
    if (!currentlyPublished) {
      const checkResult = runPolicyPrePublishChecks(policy.content || '');
      if (!checkResult.canPublish) {
        showToast('খালি পলিসি চালু করা যাবে না — আগে লেখা যোগ করুন', 'error');
        return;
      }
    }
    const nextStatus: 'published' | 'draft' = currentlyPublished ? 'draft' : 'published';
    const nextList = policies.map((p) =>
      p.id === policy.id
        ? {
            ...p,
            status: nextStatus,
            active: nextStatus === 'published',
            lastEditedBy: currentStaffName,
            updatedAt: new Date().toISOString(),
          }
        : p
    );
    await persistPoliciesToSettings(
      nextList,
      `Set policy "${policy.title}" status to ${nextStatus}`
    );
    showToast(nextStatus === 'published' ? `"${policy.title}" চালু হয়েছে` : `"${policy.title}" বন্ধ রাখা হয়েছে`);
  };

  const handleCopyPolicyLink = (policy: StorePolicy) => {
    try {
      const url = `${window.location.origin}/policy/${encodeURIComponent(policy.slug)}`;
      navigator.clipboard?.writeText(url);
      setCopiedSlugId(policy.id);
      window.setTimeout(() => setCopiedSlugId((prev) => (prev === policy.id ? null : prev)), 2000);
    } catch {}
  };

  const handleMovePolicyOrder = async (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= policies.length) return;
    const reordered = [...policies];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);
    await persistPoliciesToSettings(reordered, 'Reordered policies for storefront footer');
  };

  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;
    const reordered = [...policies];
    const [moved] = reordered.splice(draggedIndex, 1);
    reordered.splice(index, 0, moved);
    setDraggedIndex(index);
    setPolicies(reordered.map((p, idx) => ({ ...p, order: idx + 1 })));
  };

  const handleDragEnd = async () => {
    if (draggedIndex === null) return;
    setDraggedIndex(null);
    await persistPoliciesToSettings(policies, 'Reordered policies via drag-and-drop');
    showToast('ফুটারের পলিসি ক্রম সেভ হয়েছে');
  };

  /**
   * Save Policy from Full-Page Editor (either as Draft or Published)
   */
  const handleSaveFromEditor = async (targetStatus: 'published' | 'draft') => {
    const cleanTitle = editorTitle.trim();
    if (!cleanTitle) {
      showToast('অনুগ্রহ করে পলিসির নাম লিখুন', 'error');
      return;
    }

    // DUPLICATE-NAME RULE: blocks saving until name differs
    const dupCheck = checkDuplicatePolicyName(cleanTitle, policies, editingPolicyId);
    if (dupCheck.isDuplicate) {
      showToast(dupCheck.messageBn, 'error');
      return;
    }

    const currentDomHtml = editorRef.current ? editorRef.current.innerHTML : editorHtml;
    const sanitizedHtml = sanitizePolicyHtml(currentDomHtml);

    // Z2 PRE-PUBLISH CHECK: empty body blocks publishing (warnings only advise)
    if (targetStatus === 'published') {
      const checkResult = runPolicyPrePublishChecks(sanitizedHtml);
      if (!checkResult.canPublish) {
        showToast(
          checkResult.issues.find((i) => i.blocking)?.titleBn ||
            'পলিসির মূল লেখা খালি রয়েছে — প্রকাশ করা যাবে না',
          'error'
        );
        return;
      }
    }

    const cleanSlug =
      editorSlug.trim().toLowerCase().replace(/[^a-z0-9\u0980-\u09FF-]/g, '-') ||
      buildPolicySlugFromName(cleanTitle, policies.length + 1);

    const nowIso = new Date().toISOString();
    const savedPolicy: StorePolicy = {
      id: editingPolicyId || `pol-${Date.now()}`,
      slug: cleanSlug,
      title: cleanTitle,
      titleBn: cleanTitle,
      content: sanitizedHtml,
      status: targetStatus,
      active: targetStatus === 'published',
      showInFooter: editorShowInFooter,
      internalNote: editorInternalNote.trim(),
      lastEditedBy: currentStaffName,
      updatedAt: nowIso,
      order: isCreatingNew
        ? policies.length + 1
        : policies.find((p) => p.id === editingPolicyId)?.order || policies.length + 1,
    };

    const nextList = isCreatingNew
      ? [...policies, savedPolicy]
      : policies.map((p) => (p.id === savedPolicy.id ? { ...p, ...savedPolicy } : p));

    await persistPoliciesToSettings(
      nextList,
      `${isCreatingNew ? 'Created' : 'Updated'} policy "${cleanTitle}" (${targetStatus})`
    );

    if (editingPolicyId) {
      try {
        localStorage.removeItem(`kenax_policy_draft_${editingPolicyId}`);
      } catch {}
    }

    setEditorStatus(targetStatus);
    setEditorHtml(sanitizedHtml);
    setIsCreatingNew(false);
    setIsEditorDirty(false);
    setLastAutosavedAt(nowIso);
    showToast(
      targetStatus === 'published'
        ? `"${cleanTitle}" প্রকাশিত ও সেভ হয়েছে`
        : `"${cleanTitle}" খসড়া হিসেবে সেভ হয়েছে`
    );
  };

  /**
   * Rich-Text Editor Commands
   */
  const handleEditorInput = () => {
    if (!editorRef.current) return;
    const html = editorRef.current.innerHTML;
    setEditorHtml(html);
    setIsEditorDirty(true);
  };

  const insertHtmlAtCursor = (snippetHtml: string) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const temp = document.createElement('div');
      temp.innerHTML = snippetHtml;
      const frag = document.createDocumentFragment();
      let lastNode: Node | null = null;
      while (temp.firstChild) {
        lastNode = frag.appendChild(temp.firstChild);
      }
      range.insertNode(frag);
      if (lastNode) {
        const newRange = range.cloneRange();
        newRange.setStartAfter(lastNode);
        newRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newRange);
      }
    } else {
      editorRef.current.innerHTML += snippetHtml;
    }
    const sanitized = sanitizePolicyHtml(editorRef.current.innerHTML);
    syncDomToEditorHtml(sanitized, true);
    setIsEditorDirty(true);
  };

  const execFormatCommand = (command: string, value?: string) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    try {
      document.execCommand(command, false, value);
    } catch {
      // Fallback handled below
    }
    const nextHtml = sanitizePolicyHtml(editorRef.current.innerHTML);
    setEditorHtml(nextHtml);
    pushHistorySnapshot(nextHtml);
    setIsEditorDirty(true);
  };

  const handleApplyHeading = (tag: 'H2' | 'H3' | 'P') => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    try {
      document.execCommand('formatBlock', false, tag);
    } catch {
      insertHtmlAtCursor(`<${tag.toLowerCase()}>শিরোনাম লিখুন</${tag.toLowerCase()}>`);
      return;
    }
    const nextHtml = sanitizePolicyHtml(editorRef.current.innerHTML);
    setEditorHtml(nextHtml);
    pushHistorySnapshot(nextHtml);
    setIsEditorDirty(true);
  };

  const handleAdjustTextSize = (sizeKey: 'sm' | 'base' | 'lg' | 'xl') => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const sel = window.getSelection();
    const selectedText = sel && sel.toString().trim() ? sel.toString() : 'লেখা';
    insertHtmlAtCursor(
      `<span class="policy-text-${sizeKey}" data-text-size="${sizeKey}">${selectedText}</span>`
    );
  };

  const handleApplyTextColor = (hex: string) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const sel = window.getSelection();
    const selectedText = sel && sel.toString().trim() ? sel.toString() : 'রঙিন লেখা';
    insertHtmlAtCursor(
      `<span data-text-color="${hex}" style="color: ${hex}">${selectedText}</span>`
    );
    setShowColorMenu(false);
  };

  const handleApplyHighlight = (hex: string) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const sel = window.getSelection();
    const selectedText = sel && sel.toString().trim() ? sel.toString() : 'হাইলাইট করা লেখা';
    insertHtmlAtCursor(
      `<mark data-highlight="${hex}" style="background-color: ${hex}">${selectedText}</mark>`
    );
    setShowHighlightMenu(false);
  };

  const handleInsertStarList = () => {
    const sel = window.getSelection();
    const selectedText = sel && sel.toString().trim();
    const items = selectedText
      ? selectedText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
      : ['প্রথম গুরুত্বপূর্ণ পয়েন্ট', 'দ্বিতীয় গুরুত্বপূর্ণ পয়েন্ট'];
    const listHtml = `<ul class="policy-star-list" data-list-type="star">${items
      .map((item) => `<li>${item}</li>`)
      .join('')}</ul><p><br></p>`;
    insertHtmlAtCursor(listHtml);
  };

  const handleInsertCalloutBox = (type: 'alert' | 'info' | 'tip') => {
    const defaultLabels = {
      alert: '<strong>লাল সতর্কতা:</strong> গুরুত্বপূর্ণ সতর্কবার্তা এখানে লিখুন।',
      info: '<strong>তথ্য:</strong> গ্রাহকের জন্য প্রয়োজনীয় তথ্য এখানে লিখুন।',
      tip: '<strong>টিপস:</strong> দ্রুত সেবা পেতে আনবক্সিং ভিডিও সংরক্ষণ করুন।',
    };
    const boxHtml = `<div class="policy-callout policy-callout-${type}" data-callout="${type}"><p>${defaultLabels[type]}</p></div><p><br></p>`;
    insertHtmlAtCursor(boxHtml);
  };

  const handleInsertTable = () => {
    const tableHtml = `
      <table>
        <thead>
          <tr>
            <th><br></th>
            <th><br></th>
            <th><br></th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><br></td>
            <td><br></td>
            <td><br></td>
          </tr>
          <tr>
            <td><br></td>
            <td><br></td>
            <td><br></td>
          </tr>
        </tbody>
      </table>
      <p><br></p>
    `;
    insertHtmlAtCursor(tableHtml);
  };

  const updateActiveTableSelectionMeta = () => {
    if (!editorRef.current) return;
    const sel = window.getSelection();
    if (!sel || !sel.anchorNode) return;
    let node: Node | null = sel.anchorNode;
    while (node && node !== editorRef.current) {
      if (node.nodeName === 'TD' || node.nodeName === 'TH') {
        const cell = node as HTMLTableCellElement;
        if (typeof cell.cellIndex === 'number' && cell.cellIndex >= 0) {
          activeTableColIndexRef.current = cell.cellIndex;
        }
        return;
      }
      node = node.parentNode;
    }
  };

  const findActiveOrLastTable = (): HTMLTableElement | null => {
    if (!editorRef.current) return null;
    const sel = window.getSelection();
    if (sel && sel.anchorNode) {
      let node: Node | null = sel.anchorNode;
      while (node && node !== editorRef.current) {
        if (node.nodeName === 'TABLE') {
          return node as HTMLTableElement;
        }
        node = node.parentNode;
      }
    }
    const tables = editorRef.current.querySelectorAll('table');
    return tables.length > 0 ? (tables[tables.length - 1] as HTMLTableElement) : null;
  };

  const handleTableAddRow = () => {
    const table = findActiveOrLastTable();
    if (!table) {
      handleInsertTable();
      return;
    }
    const tbody = table.querySelector('tbody') || table;
    const firstRow = table.querySelector('tr');
    const colCount = firstRow ? firstRow.children.length : 3;
    const tr = document.createElement('tr');
    for (let i = 0; i < colCount; i++) {
      const td = document.createElement('td');
      td.innerHTML = '<br>';
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
    const nextHtml = sanitizePolicyHtml(editorRef.current!.innerHTML);
    syncDomToEditorHtml(nextHtml, true);
    setIsEditorDirty(true);
  };

  const handleTableRemoveRow = () => {
    const table = findActiveOrLastTable();
    if (!table) return;
    const bodyRows = table.querySelectorAll('tbody tr');
    if (bodyRows.length > 1) {
      bodyRows[bodyRows.length - 1].remove();
    } else {
      const allRows = table.querySelectorAll('tr');
      if (allRows.length > 1) {
        allRows[allRows.length - 1].remove();
      }
    }
    const nextHtml = sanitizePolicyHtml(editorRef.current!.innerHTML);
    syncDomToEditorHtml(nextHtml, true);
    setIsEditorDirty(true);
  };

  const handleTableAddColumn = () => {
    const table = findActiveOrLastTable();
    if (!table) {
      handleInsertTable();
      return;
    }
    const rows = table.querySelectorAll('tr');
    rows.forEach((row, idx) => {
      const isHeader = row.parentElement?.nodeName === 'THEAD' || idx === 0;
      const cell = document.createElement(isHeader ? 'th' : 'td');
      cell.innerHTML = '<br>';
      row.appendChild(cell);
    });
    const nextHtml = sanitizePolicyHtml(editorRef.current!.innerHTML);
    syncDomToEditorHtml(nextHtml, true);
    setIsEditorDirty(true);
  };

  const handleTableRemoveColumn = () => {
    const table = findActiveOrLastTable();
    if (!table) return;
    const rows = table.querySelectorAll('tr');
    rows.forEach((row) => {
      if (row.children.length > 1) {
        row.removeChild(row.children[row.children.length - 1]);
      }
    });
    const nextHtml = sanitizePolicyHtml(editorRef.current!.innerHTML);
    syncDomToEditorHtml(nextHtml, true);
    setIsEditorDirty(true);
  };

  const handleTableDelete = () => {
    const table = findActiveOrLastTable();
    if (!table) return;
    table.remove();
    const nextHtml = sanitizePolicyHtml(editorRef.current!.innerHTML);
    syncDomToEditorHtml(nextHtml, true);
    setIsEditorDirty(true);
  };

  const handleApplyTableHeaderBg = (hex: string | null, textHex: string) => {
    const table = findActiveOrLastTable();
    setShowTableHeaderColorMenu(false);
    if (!table) {
      showToast('আগে একটি টেবিল যুক্ত করুন', 'error');
      return;
    }
    const headerCells = table.querySelectorAll('thead tr th, thead tr td');
    const targetCells =
      headerCells.length > 0
        ? Array.from(headerCells)
        : Array.from(table.querySelectorAll('tr:first-child th, tr:first-child td'));

    targetCells.forEach((cell) => {
      const el = cell as HTMLElement;
      if (!hex) {
        el.style.removeProperty('background-color');
        el.style.removeProperty('color');
        el.removeAttribute('data-header-bg');
      } else {
        el.style.backgroundColor = hex;
        el.style.color = textHex;
        el.setAttribute('data-header-bg', hex);
      }
    });

    const nextHtml = sanitizePolicyHtml(editorRef.current!.innerHTML);
    syncDomToEditorHtml(nextHtml, true);
    setIsEditorDirty(true);
  };

  const handleApplyTableColumnBg = (hex: string | null, textHex: string) => {
    const table = findActiveOrLastTable();
    setShowTableColColorMenu(false);
    if (!table) {
      showToast('আগে একটি টেবিল যুক্ত করুন', 'error');
      return;
    }
    const colIndex = Math.max(0, activeTableColIndexRef.current || 0);
    const bodyRows = Array.from(table.querySelectorAll('tbody tr'));
    const targetRows =
      bodyRows.length > 0 ? bodyRows : Array.from(table.querySelectorAll('tr'));

    targetRows.forEach((row) => {
      const cell = row.children[colIndex] as HTMLElement | undefined;
      if (!cell) return;
      if (!hex) {
        cell.style.removeProperty('background-color');
        cell.style.removeProperty('color');
        cell.removeAttribute('data-col-bg');
      } else {
        cell.style.backgroundColor = hex;
        cell.style.color = textHex;
        cell.setAttribute('data-col-bg', hex);
      }
    });

    const nextHtml = sanitizePolicyHtml(editorRef.current!.innerHTML);
    syncDomToEditorHtml(nextHtml, true);
    setIsEditorDirty(true);
  };

  const handleInsertLink = () => {
    const url = linkUrlInput.trim();
    if (!url) return;
    const label = linkTextInput.trim() || url;
    insertHtmlAtCursor(
      `<a href="${url.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer">${label}</a>`
    );
    setLinkUrlInput('');
    setLinkTextInput('');
    setShowLinkInput(false);
  };

  const handleInsertImageUrl = () => {
    const safeUrl = sanitizePolicyMediaUrl(imageUrlInput, 'image');
    if (!safeUrl) {
      showToast('সঠিক ছবির লিঙ্ক দিন (https://...)', 'error');
      return;
    }
    const alt = imageAltInput.trim().replace(/"/g, '&quot;') || 'পলিসির ছবি';
    insertHtmlAtCursor(
      `<figure class="policy-figure"><img class="policy-image" src="${safeUrl.replace(
        /"/g,
        '&quot;'
      )}" alt="${alt}" loading="lazy" /></figure><p><br></p>`
    );
    setImageUrlInput('');
    setImageAltInput('');
    setShowImagePopover(false);
  };

  const handleUploadImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('সঠিক ছবি ফাইল নির্বাচন করুন', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) return;
      const img = new window.Image();
      img.onload = () => {
        const maxW = 1200;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', 0.82);
        const safeSrc = sanitizePolicyMediaUrl(compressed, 'image');
        if (!safeSrc) return;
        const alt = imageAltInput.trim().replace(/"/g, '&quot;') || file.name.replace(/"/g, '');
        insertHtmlAtCursor(
          `<figure class="policy-figure"><img class="policy-image" src="${safeSrc}" alt="${alt}" loading="lazy" /></figure><p><br></p>`
        );
        setImageUrlInput('');
        setImageAltInput('');
        setShowImagePopover(false);
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleInsertVideoUrl = () => {
    const normalized = normalizePolicyVideoUrl(videoUrlInput);
    if (!normalized) {
      showToast('সঠিক YouTube, Vimeo অথবা MP4 ভিডিও লিঙ্ক দিন', 'error');
      return;
    }
    if (normalized.kind === 'iframe') {
      insertHtmlAtCursor(
        `<div class="policy-video-wrapper"><iframe src="${normalized.embedUrl.replace(
          /"/g,
          '&quot;'
        )}" title="ভিডিও" loading="lazy" allowfullscreen></iframe></div><p><br></p>`
      );
    } else {
      insertHtmlAtCursor(
        `<video class="policy-video" controls playsinline preload="metadata" src="${normalized.embedUrl.replace(
          /"/g,
          '&quot;'
        )}"></video><p><br></p>`
      );
    }
    setVideoUrlInput('');
    setShowVideoPopover(false);
  };

  const handleUploadVideoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['video/mp4', 'video/webm', 'video/ogg'].includes(file.type)) {
      showToast('শুধু MP4, WebM বা OGG ভিডিও আপলোড করা যাবে', 'error');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      showToast('৪ মেগাবাইটের বেশি ভিডিও হলে লিঙ্ক হিসেবে দিন', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const safeSrc = sanitizePolicyMediaUrl(dataUrl, 'video');
      if (!safeSrc) return;
      insertHtmlAtCursor(
        `<video class="policy-video" controls playsinline preload="metadata" src="${safeSrc}"></video><p><br></p>`
      );
      setVideoUrlInput('');
      setShowVideoPopover(false);
    };
    reader.readAsDataURL(file);
  };

  const handleUndo = () => {
    if (historyPointer > 0) {
      const nextPtr = historyPointer - 1;
      const snapshot = historyStack[nextPtr];
      setHistoryPointer(nextPtr);
      syncDomToEditorHtml(snapshot, false);
      setIsEditorDirty(true);
    } else {
      execFormatCommand('undo');
    }
  };

  const handleRedo = () => {
    if (historyPointer < historyStack.length - 1) {
      const nextPtr = historyPointer + 1;
      const snapshot = historyStack[nextPtr];
      setHistoryPointer(nextPtr);
      syncDomToEditorHtml(snapshot, false);
      setIsEditorDirty(true);
    } else {
      execFormatCommand('redo');
    }
  };

  /**
   * PASTE FIDELITY HANDLER (ChatGPT / Web / MS Word + "শুধু লেখা হিসেবে বসান")
   */
  const handleEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const clipboardHtml = e.clipboardData.getData('text/html');
    const clipboardText = e.clipboardData.getData('text/plain');

    const normalizedHtml = normalizePastedPolicyContent({
      clipboardHtml,
      clipboardText,
      pasteAsPlainText: pasteAsPlainTextMode,
    });

    if (normalizedHtml) {
      insertHtmlAtCursor(normalizedHtml);
    }
  };

  const handleAttemptLeaveEditor = () => {
    if (isEditorDirty) {
      setShowLeaveConfirm(true);
    } else {
      setIsFullscreen(false);
      setViewMode('list');
    }
  };

  const filteredPolicies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return policies;
    return policies.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        (p.titleBn || '').toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.internalNote || '').toLowerCase().includes(q)
    );
  }, [policies, searchQuery]);

  const storeContact = useMemo(() => getStoreContactInfo(settings), [settings]);

  // ============================================================================
  // RENDER VIEW 2: FULL-PAGE RICH-TEXT EDITOR (NOT A POPUP)
  // ============================================================================
  if (viewMode === 'editor') {
    const currentEditingPolicyObject: StorePolicy = {
      id: editingPolicyId || 'pol-preview',
      slug: editorSlug || 'policy',
      title: editorTitle || 'নতুন পলিসি',
      titleBn: editorTitle || 'নতুন পলিসি',
      content: editorHtml,
      active: editorStatus === 'published',
      status: editorStatus,
      showInFooter: editorShowInFooter,
      internalNote: editorInternalNote,
      lastEditedBy: currentStaffName,
      order: 1,
      updatedAt: new Date().toISOString(),
    };

    return (
      <div
        className={`${
          isFullscreen
            ? 'fixed inset-0 z-50 overflow-y-auto bg-[#FFF9EC] p-4 sm:p-6'
            : 'space-y-6 pb-16'
        }`}
      >
        {/* Toast notification */}
        {toastMessage && (
          <div
            className={`fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-bold ${
              toastMessage.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-[#0F766E] border-teal-800 text-white'
            }`}
          >
            {toastMessage.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{toastMessage.text}</span>
          </div>
        )}

        {/* Top Action Bar */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleAttemptLeaveEditor}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-sm font-bold transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>তালিকায় ফিরুন</span>
            </button>

            <div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900">
                {isCreatingNew ? 'নতুন পলিসি তৈরি' : `${editorTitle || 'পলিসি'} সম্পাদনা`}
              </h1>
              {lastAutosavedAt && (
                <p className="text-xs font-medium text-[#0F766E] flex items-center gap-1 mt-0.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>খসড়া অটো-সেভ হয়েছে · {formatBanglaTimeOnly(lastAutosavedAt)}</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Z4 Publish Preview (Desktop / Mobile) */}
            <button
              type="button"
              onClick={() => {
                const domHtml = editorRef.current ? editorRef.current.innerHTML : editorHtml;
                setPreviewTargetPolicy({
                  ...currentEditingPolicyObject,
                  content: sanitizePolicyHtml(domHtml),
                });
                setPreviewViewport('desktop');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-bold transition-colors"
            >
              <Eye className="w-4 h-4 text-[#0F766E]" />
              <span>প্রিভিউ (ডেস্কটপ / মোবাইল)</span>
            </button>

            {/* Save as Draft */}
            <button
              type="button"
              disabled={isSaving || duplicateNameCheck.isDuplicate}
              onClick={() => handleSaveFromEditor('draft')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#F2A007] bg-[#FFF9EC] hover:bg-amber-100/70 text-amber-900 text-sm font-bold transition-colors disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>খসড়া সেভ</span>
            </button>

            {/* Publish / Save Published */}
            <button
              type="button"
              disabled={
                isSaving ||
                duplicateNameCheck.isDuplicate ||
                !prePublishCheck.canPublish
              }
              onClick={() => handleSaveFromEditor('published')}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-teal-800 text-white text-sm font-bold shadow-sm transition-colors disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>প্রকাশ ও সেভ করুন</span>
            </button>
          </div>
        </div>

        {/* Policy Metadata Card: Title, Slug, Status, Footer Switch, Z1 Internal Note */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Policy Name + Immediate Duplicate-Name Warning */}
            <div>
              <label className="block text-sm font-bold text-slate-800 mb-1.5">
                পলিসির নাম <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={editorTitle}
                onChange={(e) => {
                  const val = e.target.value;
                  setEditorTitle(val);
                  setIsEditorDirty(true);
                  if (!slugManuallyEdited) {
                    setEditorSlug(buildPolicySlugFromName(val, policies.length + 1));
                  }
                }}
                placeholder="যেমন: Return Policy বা রিটার্ন পলিসি"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-semibold text-slate-900 focus:outline-none ${
                  duplicateNameCheck.isDuplicate
                    ? 'border-red-500 bg-red-50/40 focus:border-red-600'
                    : 'border-slate-200 bg-white focus:border-[#0F766E]'
                }`}
              />
              {duplicateNameCheck.isDuplicate && (
                <p
                  data-testid="duplicate-policy-name-warning"
                  className="mt-1.5 text-xs font-bold text-red-600 flex items-center gap-1.5"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{duplicateNameCheck.messageBn}</span>
                </p>
              )}
            </div>

            {/* Editable URL Slug */}
            <div>
              <label className="block text-sm font-bold text-slate-800 mb-1.5">
                পলিসি লিঙ্ক স্লাগ
              </label>
              <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 overflow-hidden focus-within:border-[#0F766E] focus-within:bg-white">
                <span className="px-3 py-2.5 text-xs font-mono text-slate-500 border-r border-slate-200 select-none">
                  /policy/
                </span>
                <input
                  type="text"
                  value={editorSlug}
                  onChange={(e) => {
                    setSlugManuallyEdited(true);
                    setEditorSlug(
                      e.target.value
                        .toLowerCase()
                        .replace(/\s+/g, '-')
                        .replace(/[^a-z0-9\u0980-\u09FF-]/g, '')
                    );
                    setIsEditorDirty(true);
                  }}
                  placeholder="return-policy"
                  className="w-full px-3 py-2.5 text-sm font-mono font-semibold text-slate-900 bg-transparent focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
            {/* Status Selector */}
            <div>
              <label className="block text-sm font-bold text-slate-800 mb-1.5">
                অবস্থা
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setEditorStatus('published');
                    setIsEditorDirty(true);
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold transition-colors ${
                    editorStatus === 'published'
                      ? 'bg-[#0F766E] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  প্রকাশিত
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditorStatus('draft');
                    setIsEditorDirty(true);
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold transition-colors ${
                    editorStatus === 'draft'
                      ? 'bg-[#F2A007] text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  খসড়া
                </button>
              </div>
            </div>

            {/* Footer Visibility Toggle */}
            <div>
              <label className="block text-sm font-bold text-slate-800 mb-1.5">
                স্টোরফ্রন্ট ফুটারে প্রদর্শন
              </label>
              <button
                type="button"
                onClick={() => {
                  setEditorShowInFooter((v) => !v);
                  setIsEditorDirty(true);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-sm font-bold transition-colors ${
                  editorShowInFooter
                    ? 'border-teal-200 bg-teal-50/70 text-[#0F766E]'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
                }`}
              >
                <span>ফুটারে দেখান</span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs ${
                    editorShowInFooter
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {editorShowInFooter ? 'চালু' : 'বন্ধ'}
                </span>
              </button>
            </div>

            {/* Z1. INTERNAL NOTE PER POLICY (Admin-only, never shown on storefront) */}
            <div>
              <label className="block text-sm font-bold text-slate-800 mb-1.5">
                অভ্যন্তরীণ নোট (শুধু অ্যাডমিনের জন্য)
              </label>
              <input
                type="text"
                value={editorInternalNote}
                onChange={(e) => {
                  setEditorInternalNote(e.target.value);
                  setIsEditorDirty(true);
                }}
                placeholder="কেন এই পলিসি / কার জন্য"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#FFF9EC]/60 text-sm text-slate-800 focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>
        </div>

        {/* Z2. PRE-PUBLISH CHECKS PANEL (in Bangla) */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-sm font-bold text-slate-900">
              প্রকাশ-পূর্ব যাচাই তালিকা
            </span>
            {prePublishCheck.canPublish && !prePublishCheck.hasWarnings ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 text-[#0F766E] text-xs font-bold border border-teal-200">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>প্রকাশের জন্য সম্পূর্ণ প্রস্তুত</span>
              </span>
            ) : !prePublishCheck.canPublish ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-50 text-red-700 text-xs font-bold border border-red-200">
                <AlertCircle className="w-3.5 h-3.5" />
                <span>খালি বডি প্রকাশ করা যাবে না</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFF9EC] text-amber-900 text-xs font-bold border border-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 text-[#F2A007]" />
                <span>সতর্কবার্তা রয়েছে (প্রকাশ করা যাবে)</span>
              </span>
            )}
          </div>

          {prePublishCheck.issues.length === 0 ? (
            <p className="text-xs font-medium text-slate-600">
              বডি, শিরোনাম, লিঙ্ক ও প্লেসহোল্ডার যাচাই সফল হয়েছে — কোনো সমস্যা পাওয়া যায়নি।
            </p>
          ) : (
            <div className="space-y-2">
              {prePublishCheck.issues.map((issue, idx) => (
                <div
                  key={`${issue.code}-${idx}`}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs ${
                    issue.blocking
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : 'bg-[#FFF9EC] border-amber-200 text-amber-950'
                  }`}
                >
                  {issue.blocking ? (
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-bold">{issue.titleBn}</p>
                    <p className="mt-0.5 opacity-90">{issue.detailBn}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* RICH-TEXT EDITOR CARD (Responsive Icon-Only Toolbar at 360px/768px/Desktop + Paste Fidelity) */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {/* Toolbar — icon-only with Bangla tooltips */}
          <div className="bg-slate-50 border-b border-slate-200 p-2.5 sm:p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Headings (H2 / H3 / P) */}
              <button
                type="button"
                onClick={() => handleApplyHeading('H2')}
                title="বড় শিরোনাম (H2)"
                aria-label="বড় শিরোনাম (H2)"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <Heading2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleApplyHeading('H3')}
                title="ছোট শিরোনাম (H3)"
                aria-label="ছোট শিরোনাম (H3)"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <Heading3 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleApplyHeading('P')}
                title="অনুচ্ছেদ"
                aria-label="অনুচ্ছেদ"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                <Pilcrow className="w-4 h-4" />
              </button>

              <span className="h-5 w-px bg-slate-200 mx-0.5" />

              {/* Bold, Italic, Underline */}
              <button
                type="button"
                onClick={() => execFormatCommand('bold')}
                title="বোল্ড"
                aria-label="বোল্ড"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <Bold className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => execFormatCommand('italic')}
                title="ইটালিক"
                aria-label="ইটালিক"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <Italic className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => execFormatCommand('underline')}
                title="আন্ডারলাইন"
                aria-label="আন্ডারলাইন"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <Underline className="w-4 h-4" />
              </button>

              {/* Text Size Up / Down */}
              <button
                type="button"
                onClick={() => handleAdjustTextSize('lg')}
                title="লেখার আকার বড়"
                aria-label="লেখার আকার বড়"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleAdjustTextSize('sm')}
                title="লেখার আকার ছোট"
                aria-label="লেখার আকার ছোট"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>

              {/* Text Colour Picker */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowColorMenu((v) => !v);
                    setShowHighlightMenu(false);
                    setShowTableHeaderColorMenu(false);
                    setShowTableColColorMenu(false);
                  }}
                  title="লেখার রঙ"
                  aria-label="লেখার রঙ"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[#0F766E] cursor-pointer"
                >
                  <Palette className="w-4 h-4" />
                </button>
                {showColorMenu && (
                  <div className="absolute left-0 top-full mt-1 z-30 w-44 bg-white rounded-xl border border-slate-200 shadow-lg p-2 space-y-1">
                    {TEXT_COLOR_SWATCHES.map((swatch) => (
                      <button
                        key={swatch.hex}
                        type="button"
                        onClick={() => handleApplyTextColor(swatch.hex)}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-xs font-semibold text-slate-800 text-left"
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                          style={{ backgroundColor: swatch.hex }}
                        />
                        <span>{swatch.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Highlight (Marker) Colour Picker */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowHighlightMenu((v) => !v);
                    setShowColorMenu(false);
                    setShowTableHeaderColorMenu(false);
                    setShowTableColColorMenu(false);
                  }}
                  title="হাইলাইট মার্কার"
                  aria-label="হাইলাইট মার্কার"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[#F2A007] cursor-pointer"
                >
                  <Highlighter className="w-4 h-4" />
                </button>
                {showHighlightMenu && (
                  <div className="absolute left-0 top-full mt-1 z-30 w-44 bg-white rounded-xl border border-slate-200 shadow-lg p-2 space-y-1">
                    {HIGHLIGHT_SWATCHES.map((swatch) => (
                      <button
                        key={swatch.hex}
                        type="button"
                        onClick={() => handleApplyHighlight(swatch.hex)}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-xs font-semibold text-slate-800 text-left"
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-md border border-slate-300 shrink-0"
                          style={{ backgroundColor: swatch.hex }}
                        />
                        <span>{swatch.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <span className="h-5 w-px bg-slate-200 mx-0.5" />

              {/* Bullet list, Numbered list, ★ Star-mark list */}
              <button
                type="button"
                onClick={() => execFormatCommand('insertUnorderedList')}
                title="বুলেট তালিকা"
                aria-label="বুলেট তালিকা"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => execFormatCommand('insertOrderedList')}
                title="নম্বর তালিকা"
                aria-label="নম্বর তালিকা"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <ListOrdered className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleInsertStarList}
                title="স্টার তালিকা"
                aria-label="স্টার তালিকা"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-amber-300 bg-[#FFF9EC] hover:bg-amber-100 text-amber-950 cursor-pointer"
              >
                <Star className="w-4 h-4 text-[#F2A007] fill-[#F2A007]" />
              </button>

              <span className="h-5 w-px bg-slate-200 mx-0.5" />

              {/* Link, Image & Video Insert */}
              <button
                type="button"
                onClick={() => {
                  setShowLinkInput((v) => !v);
                  setShowImagePopover(false);
                  setShowVideoPopover(false);
                }}
                title="লিঙ্ক যুক্ত করুন"
                aria-label="লিঙ্ক যুক্ত করুন"
                className={`inline-flex items-center justify-center w-9 h-9 rounded-lg border cursor-pointer ${
                  showLinkInput
                    ? 'border-[#0F766E] bg-[#0F766E] text-white'
                    : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-800'
                }`}
              >
                <Link2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowImagePopover((v) => !v);
                  setShowLinkInput(false);
                  setShowVideoPopover(false);
                }}
                title="ছবি যুক্ত করুন"
                aria-label="ছবি যুক্ত করুন"
                className={`inline-flex items-center justify-center w-9 h-9 rounded-lg border cursor-pointer ${
                  showImagePopover
                    ? 'border-[#0F766E] bg-[#0F766E] text-white'
                    : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-800'
                }`}
              >
                <ImageIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowVideoPopover((v) => !v);
                  setShowLinkInput(false);
                  setShowImagePopover(false);
                }}
                title="ভিডিও যুক্ত করুন"
                aria-label="ভিডিও যুক্ত করুন"
                className={`inline-flex items-center justify-center w-9 h-9 rounded-lg border cursor-pointer ${
                  showVideoPopover
                    ? 'border-[#0F766E] bg-[#0F766E] text-white'
                    : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-800'
                }`}
              >
                <Video className="w-4 h-4" />
              </button>

              <span className="h-5 w-px bg-slate-200 mx-0.5" />

              {/* Undo / Redo / Fullscreen / Plain-Paste */}
              <button
                type="button"
                onClick={handleUndo}
                title="আনডু"
                aria-label="আনডু"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                title="রিডু"
                aria-label="রিডু"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <Redo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPasteAsPlainTextMode((v) => !v)}
                title="শুধু লেখা হিসেবে বসান"
                aria-label="শুধু লেখা হিসেবে বসান"
                aria-pressed={pasteAsPlainTextMode}
                className={`inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-colors cursor-pointer ${
                  pasteAsPlainTextMode
                    ? 'border-[#0F766E] bg-[#0F766E] text-white'
                    : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
                }`}
              >
                <ClipboardPaste className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen((v) => !v)}
                title="ফুলস্ক্রিন"
                aria-label="ফুলস্ক্রিন"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Second Row: Callouts + Empty Table + Row/Col + Header/Column Background Color */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-200/80">
              {/* Callout Boxes */}
              <button
                type="button"
                onClick={() => handleInsertCalloutBox('alert')}
                title="লাল সতর্কতা বক্স"
                aria-label="লাল সতর্কতা বক্স"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer"
              >
                <AlertCircle className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleInsertCalloutBox('info')}
                title="তথ্য বক্স"
                aria-label="তথ্য বক্স"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-[#0F766E] cursor-pointer"
              >
                <Info className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleInsertCalloutBox('tip')}
                title="টিপস বক্স"
                aria-label="টিপস বক্স"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-amber-300 bg-[#FFF9EC] hover:bg-amber-100 text-[#F2A007] cursor-pointer"
              >
                <Lightbulb className="w-4 h-4" />
              </button>

              <span className="h-5 w-px bg-slate-200 mx-0.5" />

              {/* Table Insert & Edit Controls (Icon-only with Bangla tooltips) */}
              <button
                type="button"
                onClick={handleInsertTable}
                title="টেবিল যুক্ত করুন"
                aria-label="টেবিল যুক্ত করুন"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[#0F766E] cursor-pointer"
              >
                <Table className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleTableAddRow}
                title="নতুন সারি যোগ (+ সারি)"
                aria-label="নতুন সারি যোগ"
                className="inline-flex items-center justify-center gap-0.5 w-10 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <Rows3 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleTableRemoveRow}
                title="সারি মুছুন (- সারি)"
                aria-label="সারি মুছুন"
                className="inline-flex items-center justify-center gap-0.5 w-10 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                <Minus className="w-3 h-3" />
                <Rows3 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleTableAddColumn}
                title="নতুন কলাম যোগ (+ কলাম)"
                aria-label="নতুন কলাম যোগ"
                className="inline-flex items-center justify-center gap-0.5 w-10 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <Columns3 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleTableRemoveColumn}
                title="কলাম মুছুন (- কলাম)"
                aria-label="কলাম মুছুন"
                className="inline-flex items-center justify-center gap-0.5 w-10 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                <Minus className="w-3 h-3" />
                <Columns3 className="w-3.5 h-3.5" />
              </button>

              {/* Table Header-Row Background Color */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    updateActiveTableSelectionMeta();
                    setShowTableHeaderColorMenu((v) => !v);
                    setShowTableColColorMenu(false);
                    setShowColorMenu(false);
                    setShowHighlightMenu(false);
                  }}
                  title="টেবিলের হেডার সারির রঙ"
                  aria-label="টেবিলের হেডার সারির রঙ"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[#0F766E] cursor-pointer"
                >
                  <PaintBucket className="w-4 h-4" />
                </button>
                {showTableHeaderColorMenu && (
                  <div className="absolute left-0 top-full mt-1 z-30 w-48 bg-white rounded-xl border border-slate-200 shadow-lg p-2 space-y-1">
                    {POLICY_TABLE_BG_SWATCHES.map((sw) => (
                      <button
                        key={sw.label}
                        type="button"
                        onClick={() => handleApplyTableHeaderBg(sw.hex, sw.textHex)}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-xs font-semibold text-slate-800 text-left"
                      >
                        <span
                          className="w-3.5 h-3.5 rounded border border-slate-300 shrink-0"
                          style={{ backgroundColor: sw.hex || '#ffffff' }}
                        />
                        <span>{sw.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Table Column Background Color */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    updateActiveTableSelectionMeta();
                    setShowTableColColorMenu((v) => !v);
                    setShowTableHeaderColorMenu(false);
                    setShowColorMenu(false);
                    setShowHighlightMenu(false);
                  }}
                  title="টেবিলের কলামের রঙ"
                  aria-label="টেবিলের কলামের রঙ"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[#F2A007] cursor-pointer"
                >
                  <Columns3 className="w-4 h-4" />
                </button>
                {showTableColColorMenu && (
                  <div className="absolute left-0 top-full mt-1 z-30 w-48 bg-white rounded-xl border border-slate-200 shadow-lg p-2 space-y-1">
                    {POLICY_TABLE_BG_SWATCHES.map((sw) => (
                      <button
                        key={sw.label}
                        type="button"
                        onClick={() => handleApplyTableColumnBg(sw.hex, sw.textHex)}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-xs font-semibold text-slate-800 text-left"
                      >
                        <span
                          className="w-3.5 h-3.5 rounded border border-slate-300 shrink-0"
                          style={{ backgroundColor: sw.hex || '#ffffff' }}
                        />
                        <span>{sw.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleTableDelete}
                title="টেবিল মুছুন"
                aria-label="টেবিল মুছুন"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-600 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            {/* Inline Link Inserter Drawer */}
            {showLinkInput && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                <input
                  type="text"
                  value={linkTextInput}
                  onChange={(e) => setLinkTextInput(e.target.value)}
                  placeholder="লিঙ্কের লেখা (যেমন: অর্ডার ট্র্যাক করুন)"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800"
                />
                <input
                  type="url"
                  value={linkUrlInput}
                  onChange={(e) => setLinkUrlInput(e.target.value)}
                  placeholder="https://kenaxbd.com/..."
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-800 flex-1 min-w-[200px]"
                />
                <button
                  type="button"
                  onClick={handleInsertLink}
                  className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-bold"
                >
                  যুক্ত করুন
                </button>
                <button
                  type="button"
                  onClick={() => setShowLinkInput(false)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-semibold"
                >
                  বাতিল
                </button>
              </div>
            )}

            {/* Inline Image Inserter Drawer (Upload compressed or URL) */}
            {showImagePopover && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0F766E]/30 bg-teal-50 hover:bg-teal-100 text-[#0F766E] text-xs font-bold cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>ছবি আপলোড</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadImageFile}
                    className="hidden"
                  />
                </label>
                <input
                  type="url"
                  value={imageUrlInput}
                  onChange={(e) => setImageUrlInput(e.target.value)}
                  placeholder="অথবা ছবির লিঙ্ক (https://...)"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-800 flex-1 min-w-[180px]"
                />
                <input
                  type="text"
                  value={imageAltInput}
                  onChange={(e) => setImageAltInput(e.target.value)}
                  placeholder="ছবির বিবরণ (ঐচ্ছিক)"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 w-40"
                />
                <button
                  type="button"
                  onClick={handleInsertImageUrl}
                  className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-bold"
                >
                  বসান
                </button>
                <button
                  type="button"
                  onClick={() => setShowImagePopover(false)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-semibold"
                >
                  বাতিল
                </button>
              </div>
            )}

            {/* Inline Video Inserter Drawer (YouTube / Vimeo / MP4 URL or upload) */}
            {showVideoPopover && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0F766E]/30 bg-teal-50 hover:bg-teal-100 text-[#0F766E] text-xs font-bold cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>ভিডিও আপলোড</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/ogg"
                    onChange={handleUploadVideoFile}
                    className="hidden"
                  />
                </label>
                <input
                  type="url"
                  value={videoUrlInput}
                  onChange={(e) => setVideoUrlInput(e.target.value)}
                  placeholder="YouTube, Vimeo বা MP4 ভিডিও লিঙ্ক দিন"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-800 flex-1 min-w-[220px]"
                />
                <button
                  type="button"
                  onClick={handleInsertVideoUrl}
                  className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-bold"
                >
                  বসান
                </button>
                <button
                  type="button"
                  onClick={() => setShowVideoPopover(false)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-semibold"
                >
                  বাতিল
                </button>
              </div>
            )}
          </div>

          {/* Rich-Text ContentEditable Writing Area */}
          <div className="p-4 sm:p-8 bg-white">
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              onInput={handleEditorInput}
              onPaste={handleEditorPaste}
              onClick={updateActiveTableSelectionMeta}
              onKeyUp={updateActiveTableSelectionMeta}
              data-testid="policy-richtext-editor"
              className="kenax-policy-prose min-h-[420px] max-w-3xl mx-auto p-4 sm:p-6 rounded-xl border border-slate-200/80 bg-white focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
            />
          </div>
        </div>

        {/* Unsaved Changes Confirmation Dialog */}
        {showLeaveConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center gap-3 text-amber-900">
                <AlertTriangle className="w-6 h-6 text-[#F2A007] shrink-0" />
                <h3 className="text-base font-bold text-slate-900">
                  অসংরক্ষিত পরিবর্তন রয়েছে
                </h3>
              </div>
              <p className="text-sm text-slate-600">
                আপনি কি সেভ না করেই এডিটর থেকে বের হতে চান? বের হলে সর্বশেষ অসংরক্ষিত পরিবর্তনগুলো বাতিল হবে।
              </p>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLeaveConfirm(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-bold"
                >
                  এডিটরে থাকুন
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowLeaveConfirm(false);
                    setIsEditorDirty(false);
                    setIsFullscreen(false);
                    setViewMode('list');
                  }}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold"
                >
                  সেভ ছাড়াই বের হোন
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Z4 Publish Preview Modal (Desktop / 360px Mobile) */}
        {previewTargetPolicy && (
          <PolicyPublishPreviewModal
            policy={previewTargetPolicy}
            viewport={previewViewport}
            onChangeViewport={setPreviewViewport}
            storeContact={storeContact}
            onClose={() => setPreviewTargetPolicy(null)}
          />
        )}
      </div>
    );
  }

  // ============================================================================
  // RENDER VIEW 1: POLICY LIST (CARDS, DRAG REORDER, Z1 NOTE, Z3 EDIT HISTORY)
  // ============================================================================
  return (
    <div className="space-y-6 pb-16">
      {/* Toast notification */}
      {toastMessage && (
        <div
          className={`fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-bold ${
            toastMessage.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-[#0F766E] border-teal-800 text-white'
          }`}
        >
          {toastMessage.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Top Header Bar (No subtitle per rule) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            পলিসি ও আইনি পাতা
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          {/* Search bar when list grows */}
          {policies.length >= 4 && (
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="পলিসি খুঁজুন..."
                className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-medium text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          )}

          {/* "+ নতুন পলিসি" one clear button */}
          <button
            type="button"
            onClick={() => setShowStarterPicker((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-teal-800 text-white text-sm font-bold shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>+ নতুন পলিসি</span>
          </button>
        </div>
      </div>

      {/* Starter Template Picker Sheet */}
      {showStarterPicker && (
        <div className="bg-[#FFF9EC] rounded-2xl border border-amber-200/90 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              নতুন পলিসির কাঠামো নির্বাচন করুন
            </h2>
            <button
              type="button"
              onClick={() => setShowStarterPicker(false)}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-amber-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {POLICY_STARTER_TEMPLATES.map((starter) => (
              <button
                key={starter.key}
                type="button"
                onClick={() => openEditorWithStarter(starter)}
                className="flex flex-col items-start p-4 rounded-xl bg-white border border-slate-200 hover:border-[#0F766E] hover:shadow-sm text-left transition-all"
              >
                <span className="text-sm font-bold text-slate-900">
                  {starter.labelBn}
                </span>
                <span className="mt-1 text-xs font-mono text-[#0F766E]">
                  {starter.defaultSlug ? `/policy/${starter.defaultSlug}` : 'নিজের মতো নাম ও স্লাগ'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Clean Policy Cards List (Drag to reorder = Storefront Footer order) */}
      <div className="space-y-3">
        {filteredPolicies.map((policy, index) => {
          const isPublished = policy.status !== 'draft' && policy.active !== false;
          const showInFooter = policy.showInFooter !== false;

          return (
            <div
              key={policy.id}
              draggable={!searchQuery}
              onDragStart={() => handleDragStart(index)}
              onDragOver={(e) => handleDragOver(e, index)}
              onDragEnd={handleDragEnd}
              className={`bg-white rounded-2xl border transition-all p-4 sm:p-5 ${
                draggedIndex === index
                  ? 'border-[#0F766E] ring-2 ring-[#0F766E]/20 opacity-90'
                  : 'border-slate-200 hover:border-slate-300 shadow-xs'
              }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
                {/* Left: Drag Handle + Order + Name + Short Link */}
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center gap-1 shrink-0">
                    <span
                      title="ড্র্যাগ করে ফুটারের ক্রম পরিবর্তন করুন"
                      className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-600 p-1"
                    >
                      <GripVertical className="w-4 h-4" />
                    </span>
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => handleMovePolicyOrder(index, 'up')}
                        title="উপরে নিন"
                        aria-label="উপরে নিন"
                        className="p-0.5 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={index === filteredPolicies.length - 1}
                        onClick={() => handleMovePolicyOrder(index, 'down')}
                        title="নিচে নিন"
                        aria-label="নিচে নিন"
                        className="p-0.5 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold shrink-0">
                      {index + 1}
                    </span>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                      {policy.title}
                    </h3>

                    <div className="inline-flex items-center gap-1 text-xs font-mono text-slate-600 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200">
                      <span>/policy/{policy.slug}</span>
                      <button
                        type="button"
                        onClick={() => handleCopyPolicyLink(policy)}
                        title="লিঙ্ক কপি করুন"
                        aria-label="লিঙ্ক কপি করুন"
                        className="text-slate-400 hover:text-[#0F766E] ml-0.5"
                      >
                        {copiedSlugId === policy.id ? (
                          <Check className="w-3.5 h-3.5 text-[#0F766E]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Right: Publish toggle + Footer switch + Edit / Preview / Copy / Delete */}
                <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                  <div className="flex items-center gap-2">
                    {/* চালু / বন্ধ Switch */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isPublished}
                      onClick={() => handleTogglePublishStatus(policy)}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors min-h-[38px] cursor-pointer ${
                        isPublished
                          ? 'border-[#0F766E]/35 bg-teal-50 text-[#0F766E]'
                          : 'border-slate-200 bg-slate-100 text-slate-600'
                      }`}
                    >
                      <span
                        className={`w-7 h-4 rounded-full relative transition-colors ${
                          isPublished ? 'bg-[#0F766E]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${
                            isPublished ? 'left-3.5' : 'left-0.5'
                          }`}
                        />
                      </span>
                      <span>{isPublished ? 'চালু' : 'বন্ধ'}</span>
                    </button>

                    {/* Footer visibility switch */}
                    <button
                      type="button"
                      onClick={() => handleToggleFooterVisibility(policy.id)}
                      title="ফুটারে প্রদর্শন"
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors min-h-[38px] cursor-pointer ${
                        showInFooter && isPublished
                          ? 'border-teal-200 bg-teal-50/70 text-[#0F766E]'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>ফুটার</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditorForExistingPolicy(policy)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0F766E] hover:bg-teal-800 text-white text-xs font-bold transition-colors min-h-[38px] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>সম্পাদনা করুন</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTargetPolicy(policy);
                        setPreviewViewport('desktop');
                      }}
                      className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#0F766E] transition-colors cursor-pointer"
                      title="প্রিভিউ"
                      aria-label="প্রিভিউ"
                    >
                      <Eye className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDuplicatePolicy(policy)}
                      className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer"
                      title="কপি করুন"
                      aria-label="কপি করুন"
                    >
                      <Copy className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setPolicyToDelete(policy)}
                      className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 transition-colors cursor-pointer"
                      title="মুছুন"
                      aria-label="মুছুন"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Delete Confirmation Dialog */}
      {policyToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-600">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-bold text-slate-900">
                পলিসি মুছে ফেলার নিশ্চিতকরণ
              </h3>
            </div>
            <p className="text-sm text-slate-600">
              আপনি কি নিশ্চিতভাবে <strong>"{policyToDelete.title}"</strong> পলিসিটি মুছে ফেলতে চান? মুছে ফেললে এটি স্টোরফ্রন্ট ও ফুটার থেকে সরে যাবে।
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPolicyToDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-bold"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeletePolicy}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold"
              >
                হ্যাঁ, মুছে ফেলুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Z4 Publish Preview Modal (ডেস্কটপ / মোবাইল) */}
      {previewTargetPolicy && (
        <PolicyPublishPreviewModal
          policy={previewTargetPolicy}
          viewport={previewViewport}
          onChangeViewport={setPreviewViewport}
          storeContact={storeContact}
          onClose={() => setPreviewTargetPolicy(null)}
        />
      )}
    </div>
  );
};

/**
 * Z4. PUBLISH PREVIEW MODAL — ডেস্কটপ / মোবাইল (360px) views of the storefront reading page
 */
interface PolicyPublishPreviewModalProps {
  policy: StorePolicy;
  viewport: 'desktop' | 'mobile';
  onChangeViewport: (v: 'desktop' | 'mobile') => void;
  storeContact: { phone: string; email: string; address: string };
  onClose: () => void;
}

const PolicyPublishPreviewModal: React.FC<PolicyPublishPreviewModalProps> = ({
  policy,
  viewport,
  onChangeViewport,
  storeContact,
  onClose,
}) => {
  const { html, toc } = useMemo(
    () => preparePolicyStorefrontHtml(policy.content || ''),
    [policy.content]
  );

  const shareablePath = `/policy/${policy.slug}`;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/70 backdrop-blur-xs">
      {/* Preview Top Bar */}
      <div className="bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-slate-900">
            স্টোরফ্রন্ট প্রিভিউ: {policy.title}
          </span>
          <span className="text-xs font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
            {shareablePath}
          </span>
        </div>

        {/* Desktop / Mobile Toggle */}
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => onChangeViewport('desktop')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                viewport === 'desktop'
                  ? 'bg-[#0F766E] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>ডেস্কটপ</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeViewport('mobile')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                viewport === 'mobile'
                  ? 'bg-[#0F766E] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>মোবাইল (360px)</span>
            </button>
          </div>

          <a
            href={`/?view=policy&policy=${encodeURIComponent(policy.slug)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-[#0F766E]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>স্টোরফ্রন্ট পাতা খুলুন</span>
          </a>

          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
          >
            বন্ধ করুন
          </button>
        </div>
      </div>

      {/* Preview Canvas */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex justify-center">
        <div
          className={`bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden transition-all ${
            viewport === 'mobile' ? 'w-[360px] max-w-full' : 'w-full max-w-4xl'
          }`}
        >
          <div className="p-5 sm:p-8 space-y-6">
            <div className="border-b border-slate-200 pb-4">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                {policy.title}
              </h1>
            </div>

            {toc.length > 0 && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4">
                <p className="text-xs font-bold text-slate-800 mb-2">সূচিপত্র</p>
                <ul className="space-y-1 text-xs text-[#0F766E] font-semibold">
                  {toc.map((item) => (
                    <li
                      key={item.id}
                      className={item.level === 3 ? 'pl-4' : ''}
                    >
                      • {item.text}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div
              className="kenax-policy-prose"
              dangerouslySetInnerHTML={{ __html: html }}
            />

            {/* §4 Store Profile Live Contact Block */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-1.5">
              <p className="text-xs font-bold text-slate-900">
                যোগাযোগ (স্টোর প্রোফাইল থেকে সরাসরি)
              </p>
              <p className="text-xs text-slate-600">
                ফোন: <strong>{storeContact.phone}</strong> · ইমেইল:{' '}
                <strong>{storeContact.email}</strong>
              </p>
              <p className="text-xs text-slate-600">
                ঠিকানা: <strong>{storeContact.address}</strong>
              </p>
            </div>

            <p className="text-xs text-slate-400 pt-2 text-right">
              সর্বশেষ হালনাগাদ: {formatBanglaDateTime(policy.updatedAt)}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
