import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, type Plugin } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function createLucideDirectImportsPlugin(): Plugin {
  const lucideDir = path.resolve(__dirname, 'node_modules/lucide-react/dist/esm');
  const lucideEntry = path.join(lucideDir, 'lucide-react.js');
  const iconMap = new Map<string, string>();
  if (fs.existsSync(lucideEntry)) {
    const txt = fs.readFileSync(lucideEntry, 'utf8');
    for (const m of txt.matchAll(/export\s*\{([^}]+)\}\s*from\s*'(\.\/icons\/[^']+)'/g)) {
      const target = path.join(lucideDir, m[2].slice(2));
      for (const part of m[1].split(',')) {
        const asMatch = part.trim().match(/default\s+as\s+(\w+)/);
        if (asMatch) iconMap.set(asMatch[1], target);
      }
    }
  }
  return {
    name: 'lucide-direct-imports',
    enforce: 'pre',
    apply: 'build',
    transform(code, id) {
      if (iconMap.size === 0 || id.includes('node_modules') || !/\.(tsx?|jsx?)$/.test(id)) {
        return null;
      }
      if (!code.includes('lucide-react')) return null;
      let changed = false;
      const next = code.replace(
        /import\s*\{([^}]*)\}\s*from\s*['"]lucide-react['"]\s*;?/g,
        (full, spec: string) => {
          const lines: string[] = [];
          for (const raw of spec.split(',')) {
            const s = raw.trim();
            if (!s) continue;
            const m = s.match(/^(\w+)(?:\s+as\s+(\w+))?$/);
            if (!m) return full;
            const target = iconMap.get(m[1]);
            if (!target) return full;
            lines.push(`import ${m[2] || m[1]} from ${JSON.stringify(target)};`);
          }
          changed = true;
          return lines.join('\n');
        }
      );
      return changed ? { code: next, map: null } : null;
    },
  };
}

function createReactIconsDirectImportsPlugin(): Plugin {
  const siEntry = path.resolve(__dirname, 'node_modules/react-icons/si/index.mjs');
  const libEntry = path.resolve(__dirname, 'node_modules/react-icons/lib/index.mjs');
  const importPrefix = 'virtual:react-icons-si-direct:';
  const resolvedPrefix = '\0react-icons-si-direct:';
  let siSource: string | null = null;
  const iconDefs = new Map<string, string>();

  function getIconDef(name: string): string | null {
    if (iconDefs.has(name)) return iconDefs.get(name)!;
    if (siSource === null) {
      if (!fs.existsSync(siEntry)) return null;
      siSource = fs.readFileSync(siEntry, 'utf8');
    }
    const marker = `export function ${name} (`;
    const start = siSource.indexOf(marker);
    if (start === -1) return null;
    const end = siSource.indexOf('};\n', start);
    const blockEnd = end !== -1 ? end + 2 : siSource.indexOf('};', start) + 2;
    if (blockEnd <= start + marker.length) return null;
    const snippet = siSource.slice(start, blockEnd);
    iconDefs.set(name, snippet);
    return snippet;
  }

  return {
    name: 'react-icons-si-direct-imports',
    enforce: 'pre',
    apply: 'build',
    resolveId(id) {
      if (id.startsWith(importPrefix)) {
        return resolvedPrefix + id.slice(importPrefix.length);
      }
      return null;
    },
    load(id) {
      if (!id.startsWith(resolvedPrefix)) return null;
      const names = id.slice(resolvedPrefix.length).split(',').filter(Boolean);
      const chunks: string[] = [];
      for (const name of names) {
        const def = getIconDef(name);
        if (!def) return null;
        chunks.push(def);
      }
      return `import { GenIcon } from ${JSON.stringify(libEntry)};\n${chunks.join('\n')}\n`;
    },
    transform(code, id) {
      if (id.includes('node_modules') || !/\.(tsx?|jsx?)$/.test(id)) return null;
      if (!code.includes('react-icons/si')) return null;
      let changed = false;
      const next = code.replace(
        /import\s*\{([^}]*)\}\s*from\s*['"]react-icons\/si['"]\s*;?/g,
        (full, spec: string) => {
          const imported: string[] = [];
          const exports: string[] = [];
          for (const raw of spec.split(',')) {
            const s = raw.trim();
            if (!s) continue;
            const m = s.match(/^(Si\w+)(?:\s+as\s+(\w+))?$/);
            if (!m || !getIconDef(m[1])) return full;
            imported.push(m[1]);
            exports.push(m[2] ? `${m[1]} as ${m[2]}` : m[1]);
          }
          if (imported.length === 0) return full;
          changed = true;
          return `import { ${exports.join(', ')} } from ${JSON.stringify(importPrefix + imported.join(','))};`;
        }
      );
      return changed ? { code: next, map: null } : null;
    },
  };
}

export default defineConfig(({ command }) => {
  return {
    define:
      command === 'build'
        ? { 'process.env.NODE_ENV': JSON.stringify('production') }
        : undefined,
    plugins: [
      createLucideDirectImportsPlugin(),
      createReactIconsDirectImportsPlugin(),
      react(),
      tailwindcss(),
    ],
    esbuild: {
      legalComments: 'none',
      target: 'es2022',
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        react: path.resolve(__dirname, 'node_modules/react'),
        'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
      },
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
      ],
      holdUntilCrawlEnd: false,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2022',
      sourcemap: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 2000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (
              id.includes('node_modules/firebase/firestore') ||
              id.includes('node_modules/@firebase/firestore')
            ) {
              return 'vendor-firebase-firestore';
            }
            if (
              id.includes('node_modules/firebase/auth') ||
              id.includes('node_modules/@firebase/auth')
            ) {
              return 'vendor-firebase-auth';
            }
            if (
              id.includes('node_modules/firebase/') ||
              id.includes('node_modules/@firebase/')
            ) {
              return 'vendor-firebase-core';
            }
            if (
              id.includes('node_modules/html2canvas') ||
              id.includes('node_modules/jspdf') ||
              id.includes('node_modules/xlsx') ||
              id.includes('node_modules/canvas-confetti')
            ) {
              return 'vendor-heavy-tools';
            }
            if (id.includes('node_modules/motion') || id.includes('node_modules/framer-motion')) {
              return 'vendor-motion';
            }
          },
        },
      },
    },
    server: {
      hmr:
        process.env.DISABLE_HMR === 'true' || Boolean(process.env.K_SERVICE)
          ? false
          : true,
      watch:
        process.env.DISABLE_HMR === 'true' || Boolean(process.env.K_SERVICE)
          ? null
          : {},
    },
  };
});
