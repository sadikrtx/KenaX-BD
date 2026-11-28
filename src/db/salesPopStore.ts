import fs from 'fs';
import path from 'path';
import {
  DEFAULT_SALES_POP_CONFIG,
  type SalesPopConfig,
  sanitizeSalesPopConfig,
} from '../utils/salesPopEngine.ts';

const SERVER_STORE_DIR = path.join(process.cwd(), 'data');

function getSalesPopFilePath(isEnvPreview?: boolean): string {
  return path.join(
    SERVER_STORE_DIR,
    isEnvPreview ? 'preview_server_sales_pop.json' : 'server_sales_pop.json'
  );
}

function ensureStoreDir() {
  if (!fs.existsSync(SERVER_STORE_DIR)) {
    fs.mkdirSync(SERVER_STORE_DIR, { recursive: true });
  }
}

export function readSalesPopConfig(isEnvPreview?: boolean): SalesPopConfig {
  try {
    ensureStoreDir();
    const filePath = getSalesPopFilePath(isEnvPreview);
    if (!fs.existsSync(filePath)) {
      return { ...DEFAULT_SALES_POP_CONFIG, entries: [] };
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    return sanitizeSalesPopConfig(parsed);
  } catch (err) {
    console.error('[salesPopStore] Failed to read config:', err);
    return { ...DEFAULT_SALES_POP_CONFIG, entries: [] };
  }
}

export function writeSalesPopConfig(
  input: Partial<SalesPopConfig>,
  isEnvPreview?: boolean
): SalesPopConfig {
  ensureStoreDir();
  const filePath = getSalesPopFilePath(isEnvPreview);
  const sanitized = sanitizeSalesPopConfig({
    ...input,
    updatedAt: new Date().toISOString(),
  });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(sanitized, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
  return sanitized;
}
