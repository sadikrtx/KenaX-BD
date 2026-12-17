import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Table as TableIcon,
  Link2,
  RemoveFormatting,
  Palette,
  Minus,
  Plus,
  Check,
  X,
  ImagePlus,
  Video,
  Upload,
  Loader2,
} from 'lucide-react';
import {
  compressImage,
  getSynchronouslyResolvedMedia,
  getSynchronouslyResolvedVideoMedia,
  resolveOriginalImageMedia,
  resolveProductVideoMedia,
  saveOriginalImageMedia,
  saveProductVideoMedia,
} from '../../../lib/firebase';
import {
  countWordsAndChars,
  extractCanonicalYouTubeEmbedUrl,
  sanitizeLinkUrl,
  sanitizeMediaImageUrl,
  sanitizeRichHtml,
  sanitizeVideoUrl,
} from '../../../utils/richTextSanitizer';

interface RichTextEditorProps {
  id?: string;
  label: string;
  value: string;
  onChange: (sanitizedHtml: string) => void;
  placeholder?: string;
  minHeight?: number;
  isBn: boolean;
  error?: string;
  showWordCharCount?: boolean;
  recommendedCharRange?: [number, number];
  allowMediaInsert?: boolean;
}

const FONT_SIZE_STEPS = [12, 14, 16, 18, 20, 24, 28];
const MAX_DESC_VIDEO_BYTES = 25 * 1024 * 1024; // 25MB

const TEXT_COLOR_SWATCHES = [
  { hex: '#0f172a', label: 'Slate' },
  { hex: '#334155', label: 'Body' },
  { hex: '#0f766e', label: 'Teal' },
  { hex: '#b45309', label: 'Marigold' },
  { hex: '#b91c1c', label: 'Crimson' },
  { hex: '#15803d', label: 'Forest' },
  { hex: '#1d4ed8', label: 'Cobalt' },
  { hex: '#6d28d9', label: 'Plum' },
];

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  id,
  label,
  value,
  onChange,
  placeholder,
  minHeight = 180,
  isBn,
  error,
  showWordCharCount = false,
  recommendedCharRange,
  allowMediaInsert = false,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  // Start as null so the very first mount ALWAYS hydrates `el.innerHTML` from `value`
  const lastEmittedRef = useRef<string | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const descImageInputRef = useRef<HTMLInputElement | null>(null);
  const descVideoInputRef = useRef<HTMLInputElement | null>(null);

  const [activeBlock, setActiveBlock] = useState<'p' | 'h2' | 'h3'>('p');
  const [fontSizeIdx, setFontSizeIdx] = useState<number>(1);
  const [isColorOpen, setIsColorOpen] = useState(false);
  const [customColor, setCustomColor] = useState('#0f766e');

  // Insert Table popover state (visual grid + numeric fallback)
  const [isTableOpen, setIsTableOpen] = useState(false);
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(2);
  const [tableHoverRows, setTableHoverRows] = useState(0);
  const [tableHoverCols, setTableHoverCols] = useState(0);
  const [tableHasHeader, setTableHasHeader] = useState(true);

  // Active in-table cell state for tap-friendly table controls
  const activeTableCellRef = useRef<HTMLTableCellElement | null>(null);
  const [activeTableMeta, setActiveTableMeta] = useState<{
    rows: number;
    cols: number;
    hasHeader: boolean;
  } | null>(null);

  // Insert Link popover state
  const [isLinkOpen, setIsLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkText, setLinkText] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  // Insert Description Image popover state
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);
  const [descImageUrl, setDescImageUrl] = useState('');
  const [descImageAlt, setDescImageAlt] = useState('');
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [descImageError, setDescImageError] = useState<string | null>(null);

  // Insert Description Video popover state
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);
  const [descVideoUrl, setDescVideoUrl] = useState('');
  const [isProcessingVideo, setIsProcessingVideo] = useState(false);
  const [descVideoError, setDescVideoError] = useState<string | null>(null);

  const hydrateMediaNodesInEditor = () => {
    const el = editorRef.current;
    if (!el) return;

    const imgs = Array.from(el.querySelectorAll('img'));
    imgs.forEach((img) => {
      const ref = img.getAttribute('data-media-ref') || img.getAttribute('src') || '';
      if (!ref.startsWith('media://')) return;
      if (img.getAttribute('src')?.startsWith('data:image')) return;
      const sync = getSynchronouslyResolvedMedia(ref);
      if (sync && !sync.startsWith('media://')) {
        img.setAttribute('data-media-ref', ref);
        img.src = sync;
        return;
      }
      resolveOriginalImageMedia(ref).then((resolved) => {
        if (resolved && !resolved.startsWith('media://')) {
          img.setAttribute('data-media-ref', ref);
          img.src = resolved;
        }
      });
    });

    const videos = Array.from(el.querySelectorAll('video'));
    videos.forEach((vid) => {
      const ref = vid.getAttribute('data-media-ref') || vid.getAttribute('src') || '';
      if (!ref.startsWith('media://productVideoMedia/')) return;
      if (vid.getAttribute('src')?.startsWith('data:video')) return;
      const sync = getSynchronouslyResolvedVideoMedia(ref);
      if (sync && !sync.startsWith('media://')) {
        vid.setAttribute('data-media-ref', ref);
        vid.src = sync;
        return;
      }
      resolveProductVideoMedia(ref).then((resolved) => {
        if (resolved) {
          vid.setAttribute('data-media-ref', ref);
          vid.src = resolved;
        }
      });
    });
  };

  // Sync external value changes (initial mount, edit load, draft restore, product switch)
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const nextVal = value || '';
    const isInitialHydration = lastEmittedRef.current === null;
    const domEmptyWhileValueExists =
      nextVal.trim().length > 0 && el.innerHTML.trim().length === 0;
    if (
      isInitialHydration ||
      domEmptyWhileValueExists ||
      (nextVal !== lastEmittedRef.current && el.innerHTML !== nextVal)
    ) {
      el.innerHTML = nextVal;
      lastEmittedRef.current = nextVal;
      hydrateMediaNodesInEditor();
    }
  }, [value]);

  const closeAllPopovers = () => {
    setIsColorOpen(false);
    setIsTableOpen(false);
    setIsLinkOpen(false);
    setIsImageModalOpen(false);
    setIsVideoModalOpen(false);
  };

  const saveSelection = () => {
    if (typeof window === 'undefined') return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current && editorRef.current.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  };

  const restoreSelection = () => {
    if (typeof window === 'undefined') return;
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel) return;
    if (savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const emitSanitized = () => {
    const el = editorRef.current;
    if (!el) return;
    // Never emit empty before initial hydration has run on an existing non-empty value
    if (lastEmittedRef.current === null && (value || '').trim().length > 0 && el.innerHTML.trim().length === 0) {
      el.innerHTML = value || '';
      lastEmittedRef.current = value || '';
      hydrateMediaNodesInEditor();
      return;
    }
    const clean = sanitizeRichHtml(el.innerHTML);
    // Avoid falsely marking the form dirty/touched on no-op blur or click
    if (lastEmittedRef.current !== null && clean === lastEmittedRef.current) {
      return;
    }
    lastEmittedRef.current = clean;
    onChange(clean);
  };

  const insertHtmlAtCursor = (html: string) => {
    restoreSelection();
    const el = editorRef.current;
    if (!el) return;

    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    if (sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const temp = document.createElement('div');
      temp.innerHTML = html;
      const frag = document.createDocumentFragment();
      let lastInserted: Node | null = null;
      while (temp.firstChild) {
        lastInserted = temp.firstChild;
        frag.appendChild(temp.firstChild);
      }
      range.insertNode(frag);
      if (lastInserted) {
        const after = document.createRange();
        after.setStartAfter(lastInserted);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
        savedRangeRef.current = after.cloneRange();
      }
    } else {
      el.insertAdjacentHTML('beforeend', html);
    }
    emitSanitized();
  };

  const updateToolbarState = () => {
    saveSelection();
    if (typeof document === 'undefined') return;
    try {
      const block = (document.queryCommandValue('formatBlock') || 'p')
        .toLowerCase()
        .replace(/[<>]/g, '');
      if (block === 'h2' || block === 'h3') {
        setActiveBlock(block);
      } else {
        setActiveBlock('p');
      }
    } catch {
      // Ignore queryCommandValue errors in unsupported browsers
    }

    // Detect if cursor / tap is inside an existing <table> cell
    try {
      const sel = window.getSelection();
      const anchorNode = sel && sel.rangeCount > 0 ? sel.anchorNode : null;
      const anchorEl =
        anchorNode?.nodeType === 1
          ? (anchorNode as HTMLElement)
          : anchorNode?.parentElement || null;
      const cell = anchorEl?.closest('td, th') as HTMLTableCellElement | null;
      const table = cell?.closest('table') as HTMLTableElement | null;
      if (cell && table && editorRef.current?.contains(table)) {
        activeTableCellRef.current = cell;
        const allRows = Array.from(table.querySelectorAll('tr'));
        const firstRowCells = allRows[0]?.querySelectorAll('th, td').length || 0;
        const hasHeader = Boolean(
          table.querySelector('thead') || allRows[0]?.querySelector('th')
        );
        setActiveTableMeta({
          rows: allRows.length,
          cols: firstRowCells,
          hasHeader,
        });
      } else {
        activeTableCellRef.current = null;
        setActiveTableMeta(null);
      }
    } catch {
      activeTableCellRef.current = null;
      setActiveTableMeta(null);
    }
  };

  const execCmd = (command: string, val?: string) => {
    restoreSelection();
    try {
      document.execCommand(command, false, val);
    } catch {
      // No-op if browser blocks execCommand
    }
    updateToolbarState();
    emitSanitized();
  };

  const handleHeadingChange = (nextTag: 'p' | 'h2' | 'h3') => {
    setActiveBlock(nextTag);
    execCmd('formatBlock', `<${nextTag}>`);
  };

  const applyFontSizePx = (px: number) => {
    restoreSelection();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!editorRef.current?.contains(range.commonAncestorContainer)) return;

    if (range.collapsed) {
      let node: Node | null = range.startContainer;
      while (node && node !== editorRef.current) {
        if (node.nodeType === 1) {
          const tag = (node as HTMLElement).tagName.toLowerCase();
          if (['p', 'div', 'li', 'h2', 'h3', 'td', 'th', 'span'].includes(tag)) {
            (node as HTMLElement).style.fontSize = `${px}px`;
            emitSanitized();
            return;
          }
        }
        node = node.parentNode;
      }
      return;
    }

    const span = document.createElement('span');
    span.style.fontSize = `${px}px`;
    try {
      const contents = range.extractContents();
      span.appendChild(contents);
      range.insertNode(span);
      const newRange = document.createRange();
      newRange.selectNodeContents(span);
      sel.removeAllRanges();
      sel.addRange(newRange);
      savedRangeRef.current = newRange.cloneRange();
    } catch {
      document.execCommand('fontSize', false, '4');
    }
    emitSanitized();
  };

  const handleStepFontSize = (delta: -1 | 1) => {
    const nextIdx = Math.max(0, Math.min(FONT_SIZE_STEPS.length - 1, fontSizeIdx + delta));
    setFontSizeIdx(nextIdx);
    applyFontSizePx(FONT_SIZE_STEPS[nextIdx]);
  };

  const handleApplyColor = (hex: string) => {
    setCustomColor(hex);
    execCmd('foreColor', hex);
    setIsColorOpen(false);
  };

  const handleClearFormatting = () => {
    restoreSelection();
    try {
      document.execCommand('removeFormat', false);
      document.execCommand('formatBlock', false, '<p>');
    } catch {
      // Ignore
    }
    setActiveBlock('p');
    setFontSizeIdx(1);
    emitSanitized();
  };

  const syncActiveTableMeta = (cell: HTMLTableCellElement | null) => {
    const table = cell?.closest('table') as HTMLTableElement | null;
    if (cell && table && editorRef.current?.contains(table)) {
      activeTableCellRef.current = cell;
      const allRows = Array.from(table.querySelectorAll('tr'));
      const firstRowCells = allRows[0]?.querySelectorAll('th, td').length || 0;
      const hasHeader = Boolean(
        table.querySelector('thead') || allRows[0]?.querySelector('th')
      );
      setActiveTableMeta({
        rows: allRows.length,
        cols: firstRowCells,
        hasHeader,
      });
    } else {
      activeTableCellRef.current = null;
      setActiveTableMeta(null);
    }
  };

  const handleInsertTable = (overrideRows?: number, overrideCols?: number) => {
    const rows = Math.max(1, Math.min(12, overrideRows ?? tableRows));
    const cols = Math.max(1, Math.min(8, overrideCols ?? tableCols));

    const headerCells = Array.from({ length: cols }, (_, c) =>
      `<th>${isBn ? `শিরোনাম ${c + 1}` : `Header ${c + 1}`}</th>`
    ).join('');

    const bodyRowsCount = tableHasHeader ? Math.max(1, rows - 1) : rows;
    const bodyRows = Array.from({ length: bodyRowsCount }, () => {
      const cells = Array.from({ length: cols }, () => `<td>&nbsp;</td>`).join('');
      return `<tr>${cells}</tr>`;
    }).join('');

    const tableHtml = `<table>${
      tableHasHeader ? `<thead><tr>${headerCells}</tr></thead>` : ''
    }<tbody>${bodyRows}</tbody></table><p><br /></p>`;

    insertHtmlAtCursor(tableHtml);
    setTableRows(rows);
    setTableCols(cols);
    setTableHoverRows(0);
    setTableHoverCols(0);
    setIsTableOpen(false);
  };

  const handleTableAction = (
    action:
      | 'addRowAbove'
      | 'addRowBelow'
      | 'addColLeft'
      | 'addColRight'
      | 'deleteRow'
      | 'deleteCol'
      | 'toggleHeader'
      | 'deleteTable'
  ) => {
    const cell = activeTableCellRef.current;
    const table = cell?.closest('table') as HTMLTableElement | null;
    if (!cell || !table || !editorRef.current?.contains(table)) {
      syncActiveTableMeta(null);
      return;
    }

    const row = cell.closest('tr') as HTMLTableRowElement | null;
    if (!row) return;

    if (action === 'deleteTable') {
      table.remove();
      syncActiveTableMeta(null);
      emitSanitized();
      return;
    }

    const allRows = Array.from(table.querySelectorAll('tr'));
    const colIndex = Array.from(row.children).indexOf(cell);
    const colCount = Math.max(1, row.children.length);

    if (action === 'addRowAbove' || action === 'addRowBelow') {
      const newTr = document.createElement('tr');
      const inThead = Boolean(row.closest('thead'));
      const cellTag = inThead && action === 'addRowAbove' ? 'th' : 'td';
      for (let i = 0; i < colCount; i++) {
        const c = document.createElement(cellTag);
        c.innerHTML = '&nbsp;';
        newTr.appendChild(c);
      }
      if (inThead && action === 'addRowBelow') {
        let tbody = table.querySelector('tbody');
        if (!tbody) {
          tbody = document.createElement('tbody');
          table.appendChild(tbody);
        }
        tbody.insertBefore(newTr, tbody.firstChild);
      } else if (action === 'addRowAbove') {
        row.parentNode?.insertBefore(newTr, row);
      } else {
        row.parentNode?.insertBefore(newTr, row.nextSibling);
      }
      syncActiveTableMeta(newTr.firstElementChild as HTMLTableCellElement | null);
      emitSanitized();
      return;
    }

    if (action === 'addColLeft' || action === 'addColRight') {
      const insertAt = action === 'addColLeft' ? Math.max(0, colIndex) : colIndex + 1;
      allRows.forEach((tr) => {
        const isHeaderRow = Boolean(tr.closest('thead') || tr.querySelector('th'));
        const newCell = document.createElement(isHeaderRow ? 'th' : 'td');
        newCell.innerHTML = isHeaderRow ? (isBn ? 'শিরোনাম' : 'Header') : '&nbsp;';
        const refChild = tr.children[insertAt] || null;
        tr.insertBefore(newCell, refChild);
      });
      syncActiveTableMeta(cell);
      emitSanitized();
      return;
    }

    if (action === 'deleteRow') {
      if (allRows.length <= 1) {
        table.remove();
        syncActiveTableMeta(null);
      } else {
        const parentSection = row.parentElement;
        const rowIdx = allRows.indexOf(row);
        row.remove();
        if (parentSection && parentSection.children.length === 0) {
          parentSection.remove();
        }
        const remainingRows = Array.from(table.querySelectorAll('tr'));
        const nextRow = remainingRows[Math.min(rowIdx, remainingRows.length - 1)] || null;
        syncActiveTableMeta((nextRow?.children[0] as HTMLTableCellElement | null) || null);
      }
      emitSanitized();
      return;
    }

    if (action === 'deleteCol') {
      if (colCount <= 1) {
        table.remove();
        syncActiveTableMeta(null);
      } else {
        allRows.forEach((tr) => {
          const target = tr.children[colIndex];
          if (target) target.remove();
        });
        const nextCell =
          (row.children[Math.min(colIndex, row.children.length - 1)] as HTMLTableCellElement | null) ||
          null;
        syncActiveTableMeta(nextCell);
      }
      emitSanitized();
      return;
    }

    if (action === 'toggleHeader') {
      const firstRow = allRows[0];
      if (!firstRow) return;
      const currentlyHasHeader = Boolean(
        table.querySelector('thead') || firstRow.querySelector('th')
      );

      let tbody = table.querySelector('tbody');
      if (!tbody) {
        tbody = document.createElement('tbody');
        table.appendChild(tbody);
      }

      if (currentlyHasHeader) {
        // Convert first row cells from th -> td and move into top of tbody
        const convertedRow = document.createElement('tr');
        Array.from(firstRow.children).forEach((oldCell) => {
          const td = document.createElement('td');
          td.innerHTML = oldCell.innerHTML || '&nbsp;';
          convertedRow.appendChild(td);
        });
        const thead = table.querySelector('thead');
        firstRow.remove();
        if (thead && thead.children.length === 0) thead.remove();
        tbody.insertBefore(convertedRow, tbody.firstChild);
        syncActiveTableMeta(convertedRow.firstElementChild as HTMLTableCellElement | null);
      } else {
        // Move first row into thead with th cells
        let thead = table.querySelector('thead');
        if (!thead) {
          thead = document.createElement('thead');
          table.insertBefore(thead, table.firstChild);
        }
        const headerRow = document.createElement('tr');
        Array.from(firstRow.children).forEach((oldCell) => {
          const th = document.createElement('th');
          th.innerHTML = oldCell.innerHTML || '&nbsp;';
          headerRow.appendChild(th);
        });
        firstRow.remove();
        thead.appendChild(headerRow);
        syncActiveTableMeta(headerRow.firstElementChild as HTMLTableCellElement | null);
      }
      emitSanitized();
    }
  };

  const handleInsertLink = () => {
    const candidate = linkUrl.trim();
    const normalized =
      /^https?:\/\//i.test(candidate) || /^mailto:/i.test(candidate)
        ? candidate
        : candidate.includes('.') && !/^[a-z]+:/i.test(candidate)
        ? `https://${candidate}`
        : candidate;

    const safeHref = sanitizeLinkUrl(normalized);
    if (!safeHref) {
      setLinkError(
        isBn
          ? 'শুধুমাত্র বৈধ https:// বা http:// লিংক গ্রহণযোগ্য।'
          : 'Only valid https:// or http:// links are allowed.'
      );
      return;
    }

    restoreSelection();
    const sel = window.getSelection();
    const selectedText = sel ? sel.toString().trim() : '';
    const displayLabel = linkText.trim() || selectedText || safeHref;

    const anchor = document.createElement('a');
    anchor.setAttribute('href', safeHref);
    anchor.setAttribute('target', '_blank');
    anchor.setAttribute('rel', 'noopener noreferrer');
    anchor.textContent = displayLabel;

    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(anchor);
      const after = document.createRange();
      after.setStartAfter(anchor);
      after.collapse(true);
      sel.removeAllRanges();
      sel.addRange(after);
    } else if (editorRef.current) {
      editorRef.current.appendChild(anchor);
    }

    setLinkUrl('https://');
    setLinkText('');
    setLinkError(null);
    setIsLinkOpen(false);
    emitSanitized();
  };

  const handleDescriptionImageFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDescImageError(null);
    if (!file.type.startsWith('image/')) {
      setDescImageError(isBn ? 'অনুগ্রহ করে একটি সঠিক ছবি নির্বাচন করুন।' : 'Please choose an image file.');
      return;
    }

    setIsProcessingImage(true);
    try {
      const rawDataUrl = await readFileAsDataUrl(file);
      const compressed = await compressImage(rawDataUrl, 1280, 1280, 0.88);
      const mediaId = `desc_img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const mediaRef = await saveOriginalImageMedia(mediaId, compressed);
      const altAttr = descImageAlt.trim() ? ` alt="${escapeAttr(descImageAlt.trim())}"` : '';
      const html = `<figure class="kenax-rt-figure"><img src="${escapeAttr(
        compressed
      )}" data-media-ref="${escapeAttr(mediaRef)}"${altAttr} class="kenax-rt-img" /></figure><p><br /></p>`;
      insertHtmlAtCursor(html);
      setDescImageAlt('');
      setDescImageUrl('');
      setIsImageModalOpen(false);
    } catch {
      setDescImageError(isBn ? 'ছবি যোগ করা যায়নি, আবার চেষ্টা করুন।' : 'Could not insert image.');
    } finally {
      setIsProcessingImage(false);
      e.target.value = '';
    }
  };

  const handleInsertDescriptionImageUrl = () => {
    const safeUrl = sanitizeMediaImageUrl(descImageUrl.trim());
    if (!safeUrl) {
      setDescImageError(
        isBn ? 'বৈধ https:// বা http:// ছবির লিংক দিন।' : 'Enter a valid http(s):// image URL.'
      );
      return;
    }
    const altAttr = descImageAlt.trim() ? ` alt="${escapeAttr(descImageAlt.trim())}"` : '';
    const html = `<figure class="kenax-rt-figure"><img src="${escapeAttr(
      safeUrl
    )}"${altAttr} class="kenax-rt-img" /></figure><p><br /></p>`;
    insertHtmlAtCursor(html);
    setDescImageUrl('');
    setDescImageAlt('');
    setDescImageError(null);
    setIsImageModalOpen(false);
  };

  const handleDescriptionVideoFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDescVideoError(null);
    if (!file.type.startsWith('video/')) {
      setDescVideoError(isBn ? 'অনুগ্রহ করে একটি ভিডিও ফাইল বেছে নিন।' : 'Please choose a video file.');
      return;
    }
    if (file.size > MAX_DESC_VIDEO_BYTES) {
      setDescVideoError(
        isBn
          ? 'ভিডিও সাইজ সর্বোচ্চ ২৫ এমবি হতে পারবে।'
          : 'Video file must be 25 MB or smaller.'
      );
      e.target.value = '';
      return;
    }

    setIsProcessingVideo(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const mediaId = `desc_vid_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const mediaRef = await saveProductVideoMedia(mediaId, dataUrl);
      const html = `<video src="${escapeAttr(dataUrl)}" data-media-ref="${escapeAttr(
        mediaRef
      )}" controls="controls" playsinline="playsinline" preload="metadata" class="kenax-rt-video"></video><p><br /></p>`;
      insertHtmlAtCursor(html);
      setDescVideoUrl('');
      setIsVideoModalOpen(false);
    } catch {
      setDescVideoError(isBn ? 'ভিডিও আপলোড ব্যর্থ হয়েছে।' : 'Video upload failed.');
    } finally {
      setIsProcessingVideo(false);
      e.target.value = '';
    }
  };

  const handleInsertDescriptionVideoUrl = () => {
    const raw = descVideoUrl.trim();
    const ytEmbed = extractCanonicalYouTubeEmbedUrl(raw);
    if (ytEmbed) {
      const html = `<iframe src="${escapeAttr(
        ytEmbed
      )}" title="Product video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen="allowfullscreen" loading="lazy" class="kenax-rt-iframe"></iframe><p><br /></p>`;
      insertHtmlAtCursor(html);
      setDescVideoUrl('');
      setDescVideoError(null);
      setIsVideoModalOpen(false);
      return;
    }

    const safeVideo = sanitizeVideoUrl(raw);
    if (!safeVideo) {
      setDescVideoError(
        isBn
          ? 'বৈধ YouTube লিংক বা সরাসরি ভিডিও (https://...mp4) লিংক দিন।'
          : 'Enter a valid YouTube or direct video URL.'
      );
      return;
    }

    const html = `<video src="${escapeAttr(
      safeVideo
    )}" controls="controls" playsinline="playsinline" preload="metadata" class="kenax-rt-video"></video><p><br /></p>`;
    insertHtmlAtCursor(html);
    setDescVideoUrl('');
    setDescVideoError(null);
    setIsVideoModalOpen(false);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    const text = e.clipboardData.getData('text/plain');
    if (html) {
      const clean = sanitizeRichHtml(html);
      document.execCommand('insertHTML', false, clean);
      hydrateMediaNodesInEditor();
    } else if (text) {
      document.execCommand('insertText', false, text);
    }
    emitSanitized();
  };

  const stats = showWordCharCount ? countWordsAndChars(value) : null;
  const isWithinRec =
    stats && recommendedCharRange
      ? stats.chars >= recommendedCharRange[0] && stats.chars <= recommendedCharRange[1]
      : false;
  const isOverRec =
    stats && recommendedCharRange ? stats.chars > recommendedCharRange[1] : false;

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={id}
        className="block text-xs font-bold text-slate-700 tracking-wide"
      >
        {label}
      </label>

      <div
        className={`rounded-xl border bg-white overflow-visible transition-colors ${
          error
            ? 'border-red-500 ring-2 ring-red-100'
            : 'border-slate-200 focus-within:border-[#0F766E] focus-within:ring-2 focus-within:ring-[#0F766E]/15'
        }`}
      >
        {/* Formatting Toolbar */}
        <div className="flex flex-wrap items-center gap-1 px-2 py-2 bg-[#FAF8F2] border-b border-slate-200 rounded-t-xl relative">
          {/* Heading selector */}
          <select
            aria-label={isBn ? 'হেডিং স্তর' : 'Heading level'}
            value={activeBlock}
            onChange={(e) => handleHeadingChange(e.target.value as 'p' | 'h2' | 'h3')}
            className="h-8 px-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F766E] cursor-pointer"
          >
            <option value="p">{isBn ? 'প্যারাগ্রাফ' : 'Paragraph'}</option>
            <option value="h2">{isBn ? 'শিরোনাম ২ (H2)' : 'Heading 2 (H2)'}</option>
            <option value="h3">{isBn ? 'শিরোনাম ৩ (H3)' : 'Heading 3 (H3)'}</option>
          </select>

          <div className="w-px h-5 bg-slate-200 mx-0.5 hidden sm:block" />

          {/* Font size - / + */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white h-8 overflow-hidden">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleStepFontSize(-1)}
              disabled={fontSizeIdx === 0}
              title={isBn ? 'ফন্ট ছোট করুন' : 'Smaller font'}
              className="px-1.5 h-full text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 text-[11px] font-bold text-slate-700 tabular-nums select-none">
              {FONT_SIZE_STEPS[fontSizeIdx]}px
            </span>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleStepFontSize(1)}
              disabled={fontSizeIdx === FONT_SIZE_STEPS.length - 1}
              title={isBn ? 'ফন্ট বড় করুন' : 'Larger font'}
              className="px-1.5 h-full text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="w-px h-5 bg-slate-200 mx-0.5 hidden sm:block" />

          {/* Bold / Italic / Underline */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd('bold')}
            title={isBn ? 'বোল্ড (Ctrl+B)' : 'Bold'}
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-white hover:text-[#0F766E] border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
          >
            <Bold className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd('italic')}
            title={isBn ? 'ইটালিক (Ctrl+I)' : 'Italic'}
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-white hover:text-[#0F766E] border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
          >
            <Italic className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd('underline')}
            title={isBn ? 'আন্ডারলাইন (Ctrl+U)' : 'Underline'}
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-white hover:text-[#0F766E] border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
          >
            <Underline className="w-4 h-4" />
          </button>

          {/* Text Color Picker */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
              }}
              onClick={() => {
                const next = !isColorOpen;
                closeAllPopovers();
                setIsColorOpen(next);
              }}
              title={isBn ? 'লেখার রঙ' : 'Text color'}
              className="h-8 px-2 inline-flex items-center gap-1 rounded-lg text-slate-700 hover:bg-white hover:text-[#0F766E] border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
            >
              <Palette className="w-4 h-4" />
              <span
                className="w-2.5 h-2.5 rounded-full border border-slate-300"
                style={{ backgroundColor: customColor }}
              />
            </button>
            {isColorOpen && (
              <div className="absolute left-0 top-10 z-30 w-52 p-3 rounded-xl bg-white border border-slate-200 shadow-lg space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700">
                    {isBn ? 'লেখার রঙ নির্বাচন' : 'Text color'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsColorOpen(false)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {TEXT_COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => handleApplyColor(swatch.hex)}
                      className="h-7 rounded-lg border border-slate-200 hover:scale-105 transition-transform cursor-pointer"
                      style={{ backgroundColor: swatch.hex }}
                      title={swatch.label}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                  <input
                    type="color"
                    value={customColor}
                    onChange={(e) => handleApplyColor(e.target.value)}
                    className="w-8 h-7 p-0 border border-slate-200 rounded cursor-pointer"
                  />
                  <span className="text-[11px] font-mono text-slate-500">{customColor}</span>
                </div>
              </div>
            )}
          </div>

          <div className="w-px h-5 bg-slate-200 mx-0.5 hidden sm:block" />

          {/* Bullet & Numbered lists */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd('insertUnorderedList')}
            title={isBn ? 'বুলেট তালিকা' : 'Bullet list'}
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-white hover:text-[#0F766E] border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
          >
            <List className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execCmd('insertOrderedList')}
            title={isBn ? 'নম্বরযুক্ত তালিকা' : 'Numbered list'}
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-white hover:text-[#0F766E] border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
          >
            <ListOrdered className="w-4 h-4" />
          </button>

          {/* Insert Table */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
              }}
              onClick={() => {
                const next = !isTableOpen;
                closeAllPopovers();
                setIsTableOpen(next);
              }}
              title={isBn ? 'টেবিল যোগ করুন' : 'Insert table'}
              className="h-8 px-2 inline-flex items-center gap-1 rounded-lg text-xs font-semibold text-slate-700 hover:bg-white hover:text-[#0F766E] border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
            >
              <TableIcon className="w-4 h-4" />
              <span className="hidden sm:inline">{isBn ? 'টেবিল' : 'Table'}</span>
            </button>
            {isTableOpen && (
              <div className="absolute left-0 sm:right-0 sm:left-auto top-10 z-30 w-64 max-w-[calc(100vw-2rem)] p-3.5 rounded-xl bg-white border border-slate-200 shadow-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    {isBn ? 'টেবিলের মাপ বাছুন' : 'Pick Table Size'}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold text-[#0F766E] tabular-nums">
                      {tableHoverRows > 0 && tableHoverCols > 0
                        ? `${tableHoverRows} × ${tableHoverCols}`
                        : `${tableRows} × ${tableCols}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsTableOpen(false)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Visual Interactive 8x6 Grid Picker (Desktop Hover + Mobile Touch Drag/Tap) */}
                <div
                  className="grid grid-cols-6 gap-1 p-1.5 rounded-lg bg-[#FFF9EC] border border-slate-200 select-none touch-none"
                  onMouseLeave={() => {
                    setTableHoverRows(0);
                    setTableHoverCols(0);
                  }}
                  onTouchMove={(e) => {
                    const touch = e.touches[0];
                    if (!touch) return;
                    const el = document.elementFromPoint(touch.clientX, touch.clientY) as HTMLElement | null;
                    const r = Number(el?.dataset?.gridRow || 0);
                    const c = Number(el?.dataset?.gridCol || 0);
                    if (r > 0 && c > 0) {
                      setTableHoverRows(r);
                      setTableHoverCols(c);
                      setTableRows(r);
                      setTableCols(c);
                    }
                  }}
                >
                  {Array.from({ length: 8 }, (_, rIdx) =>
                    Array.from({ length: 6 }, (_, cIdx) => {
                      const r = rIdx + 1;
                      const c = cIdx + 1;
                      const activeR = tableHoverRows > 0 ? tableHoverRows : tableRows;
                      const activeC = tableHoverCols > 0 ? tableHoverCols : tableCols;
                      const isHighlighted = r <= activeR && c <= activeC;
                      return (
                        <button
                          key={`${r}-${c}`}
                          type="button"
                          data-grid-row={r}
                          data-grid-col={c}
                          onMouseEnter={() => {
                            setTableHoverRows(r);
                            setTableHoverCols(c);
                          }}
                          onTouchStart={() => {
                            setTableHoverRows(r);
                            setTableHoverCols(c);
                            setTableRows(r);
                            setTableCols(c);
                          }}
                          onClick={() => handleInsertTable(r, c)}
                          aria-label={`${r} × ${c}`}
                          className={`h-6 rounded-[5px] border transition-colors cursor-pointer ${
                            isHighlighted
                              ? 'bg-[#0F766E] border-[#0F766E]'
                              : 'bg-white border-slate-200 hover:border-[#0F766E]/60'
                          }`}
                        />
                      );
                    })
                  )}
                </div>

                {/* Numeric Fallback Inputs */}
                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {isBn ? 'সারি' : 'Rows'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={tableRows}
                      onChange={(e) => setTableRows(Math.max(1, Math.min(12, Number(e.target.value) || 2)))}
                      className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {isBn ? 'কলাম' : 'Columns'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={tableCols}
                      onChange={(e) => setTableCols(Math.max(1, Math.min(8, Number(e.target.value) || 2)))}
                      className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800 tabular-nums"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={tableHasHeader}
                    onChange={(e) => setTableHasHeader(e.target.checked)}
                    className="rounded accent-[#0F766E]"
                  />
                  <span>{isBn ? 'শিরোনাম সারি রাখুন' : 'Include header row'}</span>
                </label>
                <button
                  type="button"
                  onClick={() => handleInsertTable()}
                  className="w-full h-8 rounded-lg bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {isBn ? `টেবিল বসান (${tableRows}×${tableCols})` : `Insert ${tableRows}×${tableCols} Table`}
                </button>
              </div>
            )}
          </div>

          {/* Insert Link */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
              }}
              onClick={() => {
                const next = !isLinkOpen;
                closeAllPopovers();
                setLinkError(null);
                const sel = typeof window !== 'undefined' ? window.getSelection() : null;
                if (sel && sel.toString().trim()) {
                  setLinkText(sel.toString().trim());
                }
                setIsLinkOpen(next);
              }}
              title={isBn ? 'লিংক যোগ করুন' : 'Insert link'}
              className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-white hover:text-[#0F766E] border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
            >
              <Link2 className="w-4 h-4" />
            </button>
            {isLinkOpen && (
              <div className="absolute right-0 top-10 z-30 w-68 p-3.5 rounded-xl bg-white border border-slate-200 shadow-lg space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    {isBn ? 'লিংক যোগ করুন' : 'Insert Link'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsLinkOpen(false)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => {
                    setLinkUrl(e.target.value);
                    setLinkError(null);
                  }}
                  placeholder="https://example.com"
                  className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800"
                />
                <input
                  type="text"
                  value={linkText}
                  onChange={(e) => setLinkText(e.target.value)}
                  placeholder={isBn ? 'লিংকের লেখা (ঐচ্ছিক)' : 'Link label (optional)'}
                  className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800"
                />
                {linkError && <p className="text-[11px] text-red-600 font-medium">{linkError}</p>}
                <button
                  type="button"
                  onClick={handleInsertLink}
                  className="w-full h-8 rounded-lg bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {isBn ? 'লিংক বসান' : 'Apply Link'}
                </button>
              </div>
            )}
          </div>

          {/* Description Media Controls ("ছবি যোগ করুন" & "ভিডিও যোগ করুন") */}
          {allowMediaInsert && (
            <>
              <div className="w-px h-5 bg-slate-200 mx-0.5 hidden sm:block" />

              {/* ছবি যোগ করুন */}
              <div className="relative">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    saveSelection();
                  }}
                  onClick={() => {
                    const next = !isImageModalOpen;
                    closeAllPopovers();
                    setDescImageError(null);
                    setIsImageModalOpen(next);
                  }}
                  className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-xs font-bold bg-white text-[#0F766E] border border-[#0F766E]/30 hover:bg-[#0F766E]/5 transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{isBn ? 'ছবি যোগ করুন' : 'Add Photo'}</span>
                </button>
                {isImageModalOpen && (
                  <div className="absolute left-0 sm:left-auto sm:right-0 top-10 z-40 w-72 max-w-[calc(100vw-2rem)] p-3.5 rounded-xl bg-white border border-slate-200 shadow-xl space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">
                        {isBn ? 'বর্ণনায় ছবি যোগ করুন' : 'Insert Photo in Description'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsImageModalOpen(false)}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <input
                      ref={descImageInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleDescriptionImageFileSelect}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={isProcessingImage}
                      onClick={() => descImageInputRef.current?.click()}
                      className="w-full h-9 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
                    >
                      {isProcessingImage ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isProcessingImage
                          ? isBn
                            ? 'ছবি যোগ হচ্ছে...'
                            : 'Uploading...'
                          : isBn
                          ? 'ডিভাইস থেকে ছবি আপলোড'
                          : 'Upload from Device'}
                      </span>
                    </button>

                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      <input
                        type="text"
                        value={descImageAlt}
                        onChange={(e) => setDescImageAlt(e.target.value)}
                        placeholder={isBn ? 'ছবির বিবরণ (Alt — ঐচ্ছিক)' : 'Alt text (optional)'}
                        className="w-full h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800"
                      />
                      <div className="flex items-center gap-1.5">
                        <input
                          type="url"
                          value={descImageUrl}
                          onChange={(e) => {
                            setDescImageUrl(e.target.value);
                            setDescImageError(null);
                          }}
                          placeholder={isBn ? 'অথবা ছবির URL বসান...' : 'Or paste image URL...'}
                          className="flex-1 min-w-0 h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800"
                        />
                        <button
                          type="button"
                          onClick={handleInsertDescriptionImageUrl}
                          className="h-8 px-2.5 rounded-lg bg-[#FAF6EC] hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-bold shrink-0 cursor-pointer"
                        >
                          {isBn ? 'বসান' : 'Insert'}
                        </button>
                      </div>
                    </div>
                    {descImageError && (
                      <p className="text-[11px] font-medium text-red-600">{descImageError}</p>
                    )}
                  </div>
                )}
              </div>

              {/* ভিডিও যোগ করুন */}
              <div className="relative">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    saveSelection();
                  }}
                  onClick={() => {
                    const next = !isVideoModalOpen;
                    closeAllPopovers();
                    setDescVideoError(null);
                    setIsVideoModalOpen(next);
                  }}
                  className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-xs font-bold bg-white text-[#0F766E] border border-[#0F766E]/30 hover:bg-[#0F766E]/5 transition-colors cursor-pointer"
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>{isBn ? 'ভিডিও যোগ করুন' : 'Add Video'}</span>
                </button>
                {isVideoModalOpen && (
                  <div className="absolute left-0 sm:left-auto sm:right-0 top-10 z-40 w-72 max-w-[calc(100vw-2rem)] p-3.5 rounded-xl bg-white border border-slate-200 shadow-xl space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">
                        {isBn ? 'বর্ণনায় ভিডিও যোগ করুন' : 'Insert Video in Description'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsVideoModalOpen(false)}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <input
                      ref={descVideoInputRef}
                      type="file"
                      accept="video/*"
                      onChange={handleDescriptionVideoFileSelect}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={isProcessingVideo}
                      onClick={() => descVideoInputRef.current?.click()}
                      className="w-full h-9 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
                    >
                      {isProcessingVideo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isProcessingVideo
                          ? isBn
                            ? 'ভিডিও সংরক্ষণ হচ্ছে...'
                            : 'Uploading Video...'
                          : isBn
                          ? 'ডিভাইস থেকে ভিডিও আপলোড'
                          : 'Upload Video (Max 25MB)'}
                      </span>
                    </button>

                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="url"
                          value={descVideoUrl}
                          onChange={(e) => {
                            setDescVideoUrl(e.target.value);
                            setDescVideoError(null);
                          }}
                          placeholder="YouTube বা সরাসরি ভিডিও URL..."
                          className="flex-1 min-w-0 h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800"
                        />
                        <button
                          type="button"
                          onClick={handleInsertDescriptionVideoUrl}
                          className="h-8 px-2.5 rounded-lg bg-[#FAF6EC] hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-bold shrink-0 cursor-pointer"
                        >
                          {isBn ? 'বসান' : 'Insert'}
                        </button>
                      </div>
                    </div>
                    {descVideoError && (
                      <p className="text-[11px] font-medium text-red-600">{descVideoError}</p>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Clear Formatting */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleClearFormatting}
            title={isBn ? 'ফরম্যাটিং মুছুন' : 'Clear formatting'}
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-red-600 border border-transparent hover:border-slate-200 transition-colors cursor-pointer ml-auto"
          >
            <RemoveFormatting className="w-4 h-4" />
          </button>
        </div>

        {/* Tap-Friendly In-Table Controls Bar (appears whenever cursor/tap is inside a table) */}
        {activeTableMeta && (
          <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-2 bg-[#FFF9EC] border-b border-[#F2A007]/30 text-[11px]">
            <span className="font-extrabold text-[#0F766E] mr-1 tabular-nums">
              {isBn
                ? `টেবিল (${activeTableMeta.rows}×${activeTableMeta.cols}):`
                : `Table (${activeTableMeta.rows}×${activeTableMeta.cols}):`}
            </span>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('addRowAbove')}
              className="h-7 px-2 rounded-md bg-white border border-slate-200 text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] font-bold cursor-pointer"
            >
              {isBn ? '+ উপরে সারি' : '+ Row Above'}
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('addRowBelow')}
              className="h-7 px-2 rounded-md bg-white border border-slate-200 text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] font-bold cursor-pointer"
            >
              {isBn ? '+ নিচে সারি' : '+ Row Below'}
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('addColLeft')}
              className="h-7 px-2 rounded-md bg-white border border-slate-200 text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] font-bold cursor-pointer"
            >
              {isBn ? '+ বামে কলাম' : '+ Col Left'}
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('addColRight')}
              className="h-7 px-2 rounded-md bg-white border border-slate-200 text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] font-bold cursor-pointer"
            >
              {isBn ? '+ ডানে কলাম' : '+ Col Right'}
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('toggleHeader')}
              className={`h-7 px-2 rounded-md border font-bold cursor-pointer ${
                activeTableMeta.hasHeader
                  ? 'bg-[#0F766E] border-[#0F766E] text-white'
                  : 'bg-white border-slate-200 text-slate-800 hover:border-[#0F766E]'
              }`}
            >
              {isBn ? 'শিরোনাম সারি' : 'Header Row'}
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('deleteRow')}
              className="h-7 px-2 rounded-md bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold cursor-pointer"
            >
              {isBn ? 'সারি মুছুন' : 'Del Row'}
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('deleteCol')}
              className="h-7 px-2 rounded-md bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold cursor-pointer"
            >
              {isBn ? 'কলাম মুছুন' : 'Del Col'}
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('deleteTable')}
              className="h-7 px-2 rounded-md bg-rose-600 text-white hover:bg-rose-700 font-bold cursor-pointer"
            >
              {isBn ? 'টেবিল মুছুন' : 'Del Table'}
            </button>
          </div>
        )}

        {/* Editable WYSIWYG Surface */}
        <div className="relative">
          {!value && placeholder && (
            <div className="pointer-events-none absolute top-3 left-3.5 right-3.5 text-sm text-slate-400 select-none">
              {placeholder}
            </div>
          )}
          <div
            id={id}
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onInput={emitSanitized}
            onBlur={emitSanitized}
            onClick={updateToolbarState}
            onTouchEnd={updateToolbarState}
            onKeyUp={updateToolbarState}
            onMouseUp={updateToolbarState}
            onPaste={handlePaste}
            style={{ minHeight: `${minHeight}px` }}
            className="kenax-richtext px-3.5 py-3 text-sm text-slate-800 focus:outline-none overflow-x-auto"
          />
        </div>

        {/* Optional Character & Word Count Bar */}
        {showWordCharCount && stats && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-[#FAF8F2] border-t border-slate-100 rounded-b-xl text-[11px]">
            <div className="flex items-center gap-3 text-slate-600 font-medium tabular-nums">
              <span>
                {isBn ? `${stats.chars} অক্ষর` : `${stats.chars} chars`}
              </span>
              <span>·</span>
              <span>
                {isBn ? `${stats.words} শব্দ` : `${stats.words} words`}
              </span>
            </div>
            {recommendedCharRange && (
              <span
                className={`font-semibold ${
                  isOverRec
                    ? 'text-[#B45309]'
                    : isWithinRec
                    ? 'text-[#0F766E]'
                    : 'text-slate-500'
                }`}
              >
                {isBn
                  ? `প্রস্তাবিত: ${recommendedCharRange[0]}–${recommendedCharRange[1]} অক্ষর`
                  : `Recommended: ${recommendedCharRange[0]}–${recommendedCharRange[1]} chars`}
              </span>
            )}
          </div>
        )}
      </div>

      {error && (
        <p className="text-xs font-semibold text-red-600 flex items-center gap-1">
          <span>{error}</span>
        </p>
      )}
    </div>
  );
};
