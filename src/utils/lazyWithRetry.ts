import React from 'react';

const RETRYABLE_DYNAMIC_IMPORT_RE =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/i;

export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    const delays = [300, 800];
    let lastError: unknown;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err ?? '');
        if (!RETRYABLE_DYNAMIC_IMPORT_RE.test(msg)) {
          throw err;
        }
        if (attempt === delays.length) {
          if (typeof window !== 'undefined') {
            const reloadKey = 'kenax_chunk_reload_' + window.location.pathname;
            const lastReload = sessionStorage.getItem(reloadKey);
            if (!lastReload || Date.now() - Number(lastReload) > 10000) {
              sessionStorage.setItem(reloadKey, String(Date.now()));
              window.location.reload();
              return new Promise(() => {});
            }
          }
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
    }
    throw lastError;
  });
}
