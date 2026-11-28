/**
 * Strict allowlist Rich Text HTML sanitizer & product editor utilities.
 *
 * Security model:
 * - Semantic formatting tags (h2, h3, p, br, div, span, strong, b, em, i, u,
 *   ul, ol, li, table, thead, tbody, tr, th, td, a) plus sanitized rich media
 *   blocks (figure, figcaption, img, video, source, and strictly canonical YouTube
 *   embed iframes).
 * - Dangerous elements (script, style, object, embed, svg, form, arbitrary iframes,
 *   etc.) and their entire inner contents are stripped.
 * - All event handlers (on*) and non-allowlisted attributes are removed.
 * - Links (a[href]) are restricted strictly to http://, https://, and mailto: URLs
 *   and always emit target="_blank" rel="noopener noreferrer".
 * - Images allow http(s)://, safe base64 raster data:image/* (never SVG), or media://productImageMedia/*.
 * - Videos allow http(s)://, safe data:video/*, or media://productVideoMedia/*.
 * - Iframes allow ONLY canonical YouTube embed origins (normalized to youtube-nocookie.com/embed/{id}).
 * - Inline styles are restricted strictly to safe color (#hex / rgb) and font-size (10px–36px).
 * - Works deterministically in both Browser (DOMParser) and Node/SSR environments.
 */

const ALLOWED_TAGS = new Set([
  'h2',
  'h3',
  'p',
  'br',
  'div',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'a',
  'figure',
  'figcaption',
  'img',
  'video',
  'source',
  'iframe',
]);

const DROP_WITH_CONTENT_TAGS = new Set([
  'script',
  'style',
  'object',
  'embed',
  'svg',
  'math',
  'form',
  'input',
  'textarea',
  'button',
  'select',
  'option',
  'noscript',
  'template',
  'head',
  'meta',
  'link',
  'base',
]);

const VOID_TAGS = new Set(['br', 'img', 'source']);

const STYLE_ALLOWED_TAGS = new Set([
  'span',
  'p',
  'div',
  'h2',
  'h3',
  'li',
  'td',
  'th',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'figure',
  'figcaption',
]);

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB_COLOR_RE = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_DATA_VIDEO_RE = /^data:video\/(?:mp4|webm|ogg|quicktime|x-m4v);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_MEDIA_IMAGE_REF_RE = /^media:\/\/productImageMedia\/[A-Za-z0-9_-]+$/;
const SAFE_MEDIA_VIDEO_REF_RE = /^media:\/\/productVideoMedia\/[A-Za-z0-9_-]+$/;

/**
 * Validate and normalize an HTTP(S) or mailto link URL. Returns null if unsafe.
 */
export function sanitizeLinkUrl(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, '').trim();
  if (!cleaned) return null;

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Validate an optional product video URL (YouTube, Facebook, TikTok, direct https video link,
 * uploaded media://productVideoMedia/... reference, or data:video/...).
 */
export function sanitizeVideoUrl(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, '').trim();
  if (!cleaned) return null;
  if (SAFE_MEDIA_VIDEO_REF_RE.test(cleaned)) {
    return cleaned;
  }
  if (SAFE_DATA_VIDEO_RE.test(cleaned)) {
    return cleaned;
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Validate an image source inside rich descriptions.
 * Explicitly blocks SVG data URIs and javascript: schemes.
 */
export function sanitizeMediaImageUrl(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, '').trim();
  if (!cleaned) return null;
  if (SAFE_MEDIA_IMAGE_REF_RE.test(cleaned)) {
    return cleaned;
  }
  if (SAFE_DATA_IMAGE_RE.test(cleaned)) {
    return cleaned;
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Extract canonical YouTube privacy-enhanced embed URL if raw points to a YouTube video/embed.
 */
export function extractCanonicalYouTubeEmbedUrl(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, '').trim();
  if (!cleaned) return null;
  const match = cleaned.match(
    /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|v\/)|youtube-nocookie\.com\/embed\/|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#].*)?$/i
  );
  if (!match) return null;
  return `https://www.youtube-nocookie.com/embed/${match[1]}?rel=0`;
}

/**
 * Sanitize inline CSS style string to allow ONLY safe color and font-size declarations.
 */
function sanitizeInlineStyle(rawStyle: string): string {
  if (!rawStyle || typeof rawStyle !== 'string') return '';
  const safeParts: string[] = [];
  const declarations = rawStyle.split(';');

  for (const decl of declarations) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!val || /url\s*\(|expression\s*\(|javascript:/i.test(val)) continue;

    if (prop === 'color') {
      if (HEX_COLOR_RE.test(val)) {
        safeParts.push(`color:${val.toLowerCase()}`);
      } else {
        const rgbMatch = val.match(RGB_COLOR_RE);
        if (rgbMatch) {
          const r = Math.min(255, Number(rgbMatch[1]));
          const g = Math.min(255, Number(rgbMatch[2]));
          const b = Math.min(255, Number(rgbMatch[3]));
          safeParts.push(`color:rgb(${r},${g},${b})`);
        }
      }
    } else if (prop === 'font-size') {
      const pxMatch = val.match(/^(\d{1,2}(?:\.\d{1,2})?)px$/i);
      if (pxMatch) {
        const px = Math.round(Number(pxMatch[1]));
        if (px >= 10 && px <= 36) {
          safeParts.push(`font-size:${px}px`);
        }
      }
    }
  }

  return safeParts.join(';');
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeDomNode(node: Node): string {
  if (node.nodeType === 3) {
    return escapeHtmlText(node.textContent || '');
  }
  if (node.nodeType !== 1) {
    return '';
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  if (DROP_WITH_CONTENT_TAGS.has(tag)) {
    return '';
  }

  if (tag === 'iframe') {
    const embedUrl = extractCanonicalYouTubeEmbedUrl(el.getAttribute('src') || '');
    if (!embedUrl) {
      return '';
    }
    const rawTitle = (el.getAttribute('title') || 'Product video').trim().slice(0, 120);
    return `<iframe src="${escapeHtmlAttr(embedUrl)}" title="${escapeHtmlAttr(
      rawTitle
    )}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen="allowfullscreen" loading="lazy" class="kenax-rt-iframe"></iframe>`;
  }

  if (tag === 'img') {
    const mediaRef = (el.getAttribute('data-media-ref') || '').trim();
    const safeRef = SAFE_MEDIA_IMAGE_REF_RE.test(mediaRef) ? mediaRef : null;
    const safeSrc = safeRef || sanitizeMediaImageUrl(el.getAttribute('src') || '');
    if (!safeSrc) return '';
    const alt = (el.getAttribute('alt') || '').trim().slice(0, 180);
    const attrs = [`src="${escapeHtmlAttr(safeSrc)}"`];
    if (safeRef) attrs.push(`data-media-ref="${escapeHtmlAttr(safeRef)}"`);
    if (alt) attrs.push(`alt="${escapeHtmlAttr(alt)}"`);
    attrs.push('loading="lazy"');
    attrs.push('class="kenax-rt-img"');
    return `<img ${attrs.join(' ')} />`;
  }

  if (tag === 'video') {
    const mediaRef = (el.getAttribute('data-media-ref') || '').trim();
    const safeRef = SAFE_MEDIA_VIDEO_REF_RE.test(mediaRef) ? mediaRef : null;
    const sourceChild = el.querySelector('source');
    const rawSrc = el.getAttribute('src') || sourceChild?.getAttribute('src') || '';
    const safeSrc = safeRef || sanitizeVideoUrl(rawSrc);
    if (!safeSrc) return '';
    const attrs = [`src="${escapeHtmlAttr(safeSrc)}"`];
    if (safeRef) attrs.push(`data-media-ref="${escapeHtmlAttr(safeRef)}"`);
    attrs.push('controls="controls"');
    attrs.push('playsinline="playsinline"');
    attrs.push('preload="metadata"');
    attrs.push('class="kenax-rt-video"');
    return `<video ${attrs.join(' ')}></video>`;
  }

  // Map legacy <font color="..." size="..."> emitted by some browsers' execCommand into safe <span>
  if (tag === 'font') {
    const color = el.getAttribute('color') || '';
    const sizeAttr = el.getAttribute('size') || '';
    const sizeMap: Record<string, string> = {
      '1': '12px',
      '2': '13px',
      '3': '15px',
      '4': '18px',
      '5': '22px',
      '6': '26px',
      '7': '30px',
    };
    const combinedStyle = [
      color ? `color:${color}` : '',
      sizeMap[sizeAttr] ? `font-size:${sizeMap[sizeAttr]}` : '',
      el.getAttribute('style') || '',
    ]
      .filter(Boolean)
      .join(';');
    const safeStyle = sanitizeInlineStyle(combinedStyle);
    const childrenHtml = Array.from(el.childNodes).map(sanitizeDomNode).join('');
    if (!childrenHtml) return '';
    return safeStyle ? `<span style="${escapeHtmlAttr(safeStyle)}">${childrenHtml}</span>` : childrenHtml;
  }

  // Normalize h1/h4/h5/h6 into allowed h2/h3 so typography stays consistent
  const normalizedTag = tag === 'h1' ? 'h2' : tag === 'h4' || tag === 'h5' || tag === 'h6' ? 'h3' : tag;

  const childrenHtml = Array.from(el.childNodes).map(sanitizeDomNode).join('');

  if (!ALLOWED_TAGS.has(normalizedTag)) {
    return childrenHtml;
  }

  if (VOID_TAGS.has(normalizedTag)) {
    return `<${normalizedTag} />`;
  }

  const attrs: string[] = [];

  if (normalizedTag === 'a') {
    const safeHref = sanitizeLinkUrl(el.getAttribute('href') || '');
    if (!safeHref) {
      return childrenHtml;
    }
    attrs.push(`href="${escapeHtmlAttr(safeHref)}"`);
    attrs.push('target="_blank"');
    attrs.push('rel="noopener noreferrer"');
  }

  if (normalizedTag === 'figure') {
    attrs.push('class="kenax-rt-figure"');
  }

  if (STYLE_ALLOWED_TAGS.has(normalizedTag)) {
    const safeStyle = sanitizeInlineStyle(el.getAttribute('style') || '');
    if (safeStyle) {
      attrs.push(`style="${escapeHtmlAttr(safeStyle)}"`);
    }
  }

  if (normalizedTag === 'td' || normalizedTag === 'th') {
    const colspan = Number(el.getAttribute('colspan'));
    if (Number.isInteger(colspan) && colspan > 1 && colspan <= 12) {
      attrs.push(`colspan="${colspan}"`);
    }
    const rowspan = Number(el.getAttribute('rowspan'));
    if (Number.isInteger(rowspan) && rowspan > 1 && rowspan <= 12) {
      attrs.push(`rowspan="${rowspan}"`);
    }
  }

  const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
  return `<${normalizedTag}${attrStr}>${childrenHtml}</${normalizedTag}>`;
}

function extractAttr(rawAttrs: string, attrName: string): string {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, 'i');
  const m = rawAttrs.match(re);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : '';
}

/**
 * Deterministic fallback sanitizer for non-DOM environments (Node/SSR/tests).
 * Strips dangerous tags + inner content first, then tokenizes remaining tags through the exact same allowlist.
 */
function sanitizeHtmlFallback(rawHtml: string): string {
  let working = rawHtml;
  for (const dangerous of DROP_WITH_CONTENT_TAGS) {
    const blockRe = new RegExp(`<${dangerous}\\b[^>]*>[\\s\\S]*?<\\/${dangerous}\\s*>`, 'gi');
    const selfRe = new RegExp(`<${dangerous}\\b[^>]*\\/?>`, 'gi');
    working = working.replace(blockRe, '').replace(selfRe, '');
  }
  working = working.replace(/<!--[\s\S]*?-->/g, '');

  // Strip non-YouTube iframes (including inner content) while preserving canonical YouTube embed iframes
  working = working.replace(/<iframe\b([^>]*)>[\s\S]*?<\/iframe\s*>/gi, (_full, attrs: string) => {
    const embedUrl = extractCanonicalYouTubeEmbedUrl(extractAttr(attrs, 'src'));
    if (!embedUrl) return '';
    const title = extractAttr(attrs, 'title').trim().slice(0, 120) || 'Product video';
    return `<iframe src="${escapeHtmlAttr(embedUrl)}" title="${escapeHtmlAttr(title)}"></iframe>`;
  });

  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)/g;
  const openStack: string[] = [];
  let output = '';
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(working)) !== null) {
    const [, closingSlash, rawTagName, rawAttrs = '', textChunk] = match;
    if (textChunk !== undefined) {
      output += textChunk;
      continue;
    }

    const lowerTag = rawTagName.toLowerCase();
    const normalizedTag =
      lowerTag === 'h1' ? 'h2' : lowerTag === 'h4' || lowerTag === 'h5' || lowerTag === 'h6' ? 'h3' : lowerTag;

    if (!ALLOWED_TAGS.has(normalizedTag)) {
      continue;
    }

    if (closingSlash) {
      const idx = openStack.lastIndexOf(normalizedTag);
      if (idx !== -1) {
        while (openStack.length > idx) {
          const popped = openStack.pop()!;
          output += `</${popped}>`;
        }
      }
      continue;
    }

    if (normalizedTag === 'img') {
      const mediaRef = extractAttr(rawAttrs, 'data-media-ref').trim();
      const safeRef = SAFE_MEDIA_IMAGE_REF_RE.test(mediaRef) ? mediaRef : null;
      const safeSrc = safeRef || sanitizeMediaImageUrl(extractAttr(rawAttrs, 'src'));
      if (!safeSrc) continue;
      const alt = extractAttr(rawAttrs, 'alt').trim().slice(0, 180);
      const attrs = [`src="${escapeHtmlAttr(safeSrc)}"`];
      if (safeRef) attrs.push(`data-media-ref="${escapeHtmlAttr(safeRef)}"`);
      if (alt) attrs.push(`alt="${escapeHtmlAttr(alt)}"`);
      attrs.push('loading="lazy"');
      attrs.push('class="kenax-rt-img"');
      output += `<img ${attrs.join(' ')} />`;
      continue;
    }

    if (normalizedTag === 'source') {
      const safeSrc = sanitizeVideoUrl(extractAttr(rawAttrs, 'src'));
      if (safeSrc) {
        output += `<source src="${escapeHtmlAttr(safeSrc)}" />`;
      }
      continue;
    }

    if (VOID_TAGS.has(normalizedTag)) {
      output += `<${normalizedTag} />`;
      continue;
    }

    if (normalizedTag === 'iframe') {
      const embedUrl = extractCanonicalYouTubeEmbedUrl(extractAttr(rawAttrs, 'src'));
      if (!embedUrl) continue;
      const title = extractAttr(rawAttrs, 'title').trim().slice(0, 120) || 'Product video';
      output += `<iframe src="${escapeHtmlAttr(embedUrl)}" title="${escapeHtmlAttr(
        title
      )}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen="allowfullscreen" loading="lazy" class="kenax-rt-iframe">`;
      openStack.push('iframe');
      continue;
    }

    if (normalizedTag === 'video') {
      const mediaRef = extractAttr(rawAttrs, 'data-media-ref').trim();
      const safeRef = SAFE_MEDIA_VIDEO_REF_RE.test(mediaRef) ? mediaRef : null;
      const safeSrc = safeRef || sanitizeVideoUrl(extractAttr(rawAttrs, 'src'));
      if (!safeSrc) continue;
      const attrs = [`src="${escapeHtmlAttr(safeSrc)}"`];
      if (safeRef) attrs.push(`data-media-ref="${escapeHtmlAttr(safeRef)}"`);
      attrs.push('controls="controls"', 'playsinline="playsinline"', 'preload="metadata"', 'class="kenax-rt-video"');
      output += `<video ${attrs.join(' ')}>`;
      openStack.push('video');
      continue;
    }

    const attrs: string[] = [];
    if (normalizedTag === 'a') {
      const safeHref = sanitizeLinkUrl(extractAttr(rawAttrs, 'href'));
      if (!safeHref) {
        continue;
      }
      attrs.push(`href="${escapeHtmlAttr(safeHref)}"`);
      attrs.push('target="_blank"');
      attrs.push('rel="noopener noreferrer"');
    }

    if (normalizedTag === 'figure') {
      attrs.push('class="kenax-rt-figure"');
    }

    if (STYLE_ALLOWED_TAGS.has(normalizedTag)) {
      const rawStyle = extractAttr(rawAttrs, 'style');
      const safeStyle = sanitizeInlineStyle(rawStyle);
      if (safeStyle) {
        attrs.push(`style="${escapeHtmlAttr(safeStyle)}"`);
      }
    }

    if (normalizedTag === 'td' || normalizedTag === 'th') {
      const cs = rawAttrs.match(/\bcolspan\s*=\s*"?(\d+)"?/i);
      if (cs) {
        const n = Number(cs[1]);
        if (Number.isInteger(n) && n > 1 && n <= 12) attrs.push(`colspan="${n}"`);
      }
      const rs = rawAttrs.match(/\browspan\s*=\s*"?(\d+)"?/i);
      if (rs) {
        const n = Number(rs[1]);
        if (Number.isInteger(n) && n > 1 && n <= 12) attrs.push(`rowspan="${n}"`);
      }
    }

    const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
    output += `<${normalizedTag}${attrStr}>`;
    openStack.push(normalizedTag);
  }

  while (openStack.length > 0) {
    output += `</${openStack.pop()!}>`;
  }

  return output;
}

/**
 * Sanitize rich-text HTML strictly via allowlist. Safe to run on both editor save and storefront render.
 */
export function sanitizeRichHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  const trimmed = rawHtml.trim();
  if (!trimmed) return '';

  let sanitized = '';
  if (typeof window !== 'undefined' && typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(`<div>${trimmed}</div>`, 'text/html');
      const container = doc.body.firstElementChild;
      if (container) {
        sanitized = Array.from(container.childNodes).map(sanitizeDomNode).join('');
      }
    } catch {
      sanitized = sanitizeHtmlFallback(trimmed);
    }
  } else {
    sanitized = sanitizeHtmlFallback(trimmed);
  }

  // Collapse completely empty editor shells like "<p><br /></p>" unless tables or media exist
  const plainCheck = stripHtmlToPlainText(sanitized);
  if (!plainCheck && !/<(?:table|img|video|iframe)\b/i.test(sanitized)) {
    return '';
  }

  return sanitized.trim();
}

/**
 * Detects whether a description string contains rich HTML elements emitted by the WYSIWYG editor.
 * Plain text and legacy Markdown descriptions return false so they continue using the legacy formatter.
 */
export function isRichHtmlContent(content?: string | null): boolean {
  if (!content || typeof content !== 'string') return false;
  return /<(?:h[1-6]|p|div|span|strong|b|em|i|u|ul|ol|li|table|thead|tbody|tr|th|td|a|br|img|video|source|iframe|figure|figcaption)\b[^>]*>/i.test(
    content
  );
}

/**
 * Wraps every <table>...</table> in a mobile-safe horizontally scrollable container
 * and standalone <iframe>...</iframe> in a 16:9 responsive wrapper for storefront rendering.
 */
export function wrapTablesForResponsiveScroll(sanitizedHtml: string): string {
  if (!sanitizedHtml) return '';
  return sanitizedHtml
    .replace(
      /<table\b[^>]*>[\s\S]*?<\/table>/gi,
      (tableMatch) => `<div class="kenax-rt-table-wrap">${tableMatch}</div>`
    )
    .replace(
      /<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi,
      (iframeMatch) => `<div class="kenax-rt-video-wrap">${iframeMatch}</div>`
    );
}

/**
 * Extract readable plain text from rich HTML or plain/Markdown text (used for char/word counts & SEO defaults).
 */
export function stripHtmlToPlainText(input?: string | null): string {
  if (!input || typeof input !== 'string') return '';
  return input
    .replace(/<(script|style|iframe|object|embed|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\*\*|__|~~/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns true if description has readable plain text OR embedded rich media (table/image/video/iframe).
 */
export function hasDescriptionContent(input?: string | null): boolean {
  if (!input || typeof input !== 'string') return false;
  if (stripHtmlToPlainText(input).length > 0) return true;
  return /<(?:table|img|video|iframe)\b/i.test(input);
}

/**
 * Count characters and words in a rich-HTML or plain text string.
 */
export function countWordsAndChars(input?: string | null): { chars: number; words: number } {
  const plain = stripHtmlToPlainText(input);
  if (!plain) return { chars: 0, words: 0 };
  const words = plain.split(/\s+/).filter(Boolean).length;
  return { chars: plain.length, words };
}

/**
 * Convert legacy plain text / Markdown lines into clean HTML when opening an older product in the WYSIWYG editor.
 * If the value is already HTML, returns sanitized HTML directly.
 */
export function toEditorHtml(content?: string | null): string {
  if (!content || typeof content !== 'string' || !content.trim()) return '';
  if (isRichHtmlContent(content)) {
    return sanitizeRichHtml(content);
  }

  const lines = content.split(/\r?\n/);
  const blocks: string[] = [];
  let listItems: string[] = [];

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push(`<ul>${listItems.map((item) => `<li>${item}</li>`).join('')}</ul>`);
      listItems = [];
    }
  };

  const inlineFormat = (text: string) =>
    escapeHtmlText(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }
    const bulletMatch = line.match(/^(?:[-•*✅✔⭐])\s+(.+)$/);
    if (bulletMatch) {
      listItems.push(inlineFormat(bulletMatch[1]));
      continue;
    }
    flushList();
    if (line.startsWith('### ')) {
      blocks.push(`<h3>${inlineFormat(line.slice(4))}</h3>`);
    } else if (line.startsWith('## ')) {
      blocks.push(`<h2>${inlineFormat(line.slice(3))}</h2>`);
    } else {
      blocks.push(`<p>${inlineFormat(line)}</p>`);
    }
  }
  flushList();

  return sanitizeRichHtml(blocks.join(''));
}

/**
 * Generate a clean URL-friendly slug from English or Bangla product name.
 */
export function generateProductSlug(name: string, fallbackName = ''): string {
  const source = (name || fallbackName || '').trim();
  if (!source) return '';

  const cleaned = source
    .toLowerCase()
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

  return cleaned || `product-${Date.now().toString(36)}`;
}

/**
 * Generate a unique SKU from category + product name that doesn't collide with existing products.
 */
export function generateUniqueSku(
  category: string,
  name: string,
  existingSkus: Set<string>
): string {
  const catLetters = (category || 'KX')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 3);
  const nameLetters = (name || '')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 2);
  const prefix = (catLetters || 'KX') + (nameLetters ? `-${nameLetters}` : '');

  for (let attempt = 0; attempt < 40; attempt++) {
    const num = Math.floor(1000 + Math.random() * 9000);
    const candidate = `${prefix}-${num}`;
    if (!existingSkus.has(candidate.toLowerCase())) {
      return candidate;
    }
  }

  return `${prefix}-${Date.now().toString().slice(-5)}`;
}
