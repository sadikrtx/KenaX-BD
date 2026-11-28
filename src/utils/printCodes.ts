import QRCode from 'qrcode';

/**
 * Pure deterministic ISO/IEC 15417 Code-128B SVG Barcode Generator.
 * Works 100% synchronously in browser preview and printed documents with zero external dependencies.
 */
const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_CODE_B = 104;
const STOP_CODE = 106;

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateCode128BarcodeSvg(
  rawValue: string,
  options?: {
    height?: number;
    barWidth?: number;
    showText?: boolean;
    fontSize?: number;
    color?: string;
    maxWidth?: number;
  }
): string {
  const clean = String(rawValue || 'ORDER')
    .trim()
    .replace(/[^\x20-\x7E]/g, '');
  const text = clean || 'ORDER';

  const codes: number[] = [START_CODE_B];
  let checksum = START_CODE_B;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i) - 32;
    if (code >= 0 && code <= 94) {
      codes.push(code);
      checksum += code * (i + 1);
    }
  }
  codes.push(checksum % 103);
  codes.push(STOP_CODE);

  const height = options?.height ?? 38;
  const barWidth = options?.barWidth ?? 1.5;
  const showText = options?.showText !== false;
  const fontSize = options?.fontSize ?? 10;
  const color = options?.color ?? '#000000';
  const quietZone = 8;

  let x = quietZone;
  const rects: string[] = [];

  for (const c of codes) {
    const pattern = CODE128_PATTERNS[c];
    if (!pattern) continue;
    for (let i = 0; i < pattern.length; i++) {
      const w = Number(pattern[i]) * barWidth;
      if (i % 2 === 0) {
        rects.push(`<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="${height}" fill="${color}"/>`);
      }
      x += w;
    }
  }

  const totalWidth = x + quietZone;
  const textHeight = showText ? fontSize + 5 : 0;
  const totalHeight = height + textHeight;
  const styleWidth = options?.maxWidth ? `max-width:${options.maxWidth}px;width:100%;height:auto;` : `max-width:100%;height:auto;`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth.toFixed(1)} ${totalHeight}" width="${totalWidth.toFixed(1)}" height="${totalHeight}" style="display:block;${styleWidth}" role="img" aria-label="Barcode ${escapeXml(text)}">
    <rect width="100%" height="100%" fill="#ffffff"/>
    ${rects.join('')}
    ${
      showText
        ? `<text x="${(totalWidth / 2).toFixed(1)}" y="${(height + fontSize + 2).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="${fontSize}" font-weight="700" fill="${color}" letter-spacing="1">${escapeXml(text)}</text>`
        : ''
    }
  </svg>`;
}

/**
 * Generates a real ISO/IEC 18004 scannable QR Code as inline SVG synchronously via `qrcode`.
 */
export function generateQrCodeSvg(
  url: string,
  options?: {
    size?: number;
    darkColor?: string;
    lightColor?: string;
  }
): string {
  const value = String(url || '').trim();
  if (!value) return '';
  const size = options?.size ?? 84;
  const darkColor = options?.darkColor ?? '#000000';
  const lightColor = options?.lightColor ?? '#ffffff';

  try {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const data = qr.modules.data;
    const quiet = 2;
    const totalModules = count + quiet * 2;
    const paths: string[] = [];

    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (data[r * count + c]) {
          paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
        }
      }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${totalModules}" width="${size}" height="${size}" shape-rendering="crispEdges" style="display:block;width:${size}px;height:${size}px;" role="img" aria-label="QR Code for ${escapeXml(value)}">
      <rect width="${totalModules}" height="${totalModules}" fill="${lightColor}"/>
      <path d="${paths.join('')}" fill="${darkColor}"/>
    </svg>`;
  } catch {
    return '';
  }
}

export function buildOrderTrackingUrl(orderId: string): string {
  const cleanId = String(orderId || '').trim();
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://kenaxbd.com';
  return `${origin}/track-order?orderId=${encodeURIComponent(cleanId)}`;
}
