import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { build as esbuild } from 'esbuild';
import { injectManifest } from 'workbox-build';

const ROOT_DIR = process.cwd();
const NEXT_DIR = path.join(ROOT_DIR, '.next');
const NEXT_STATIC_DIR = path.join(NEXT_DIR, 'static');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const STANDALONE_DIR = path.join(NEXT_DIR, 'standalone');
const STANDALONE_PUBLIC_DIR = path.join(STANDALONE_DIR, 'public');

const SW_TS_SRC = path.join(ROOT_DIR, 'sw-src', 'sw.ts');
const SW_COMPILED_TEMP = path.join(NEXT_DIR, 'workbox-sw-compiled.js');
const SW_DEST = path.join(PUBLIC_DIR, 'sw.js');

const ALLOWED_PUBLIC_STATIC_FILES = [
  'pwa-192x192.png',
  'pwa-512x512.png',
  'pwa-maskable-512x512.png',
  'apple-touch-icon.png',
  'before-the-cut-logo.png',
  'favicon.ico',
];

const ALLOWED_NEXT_STATIC_EXTS = new Set([
  '.js',
  '.css',
  '.woff',
  '.woff2',
  '.png',
  '.svg',
  '.ico',
]);

function sha256Short(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
}

function collectAllowlistedNextStaticEntries(baseDir, currentDir = baseDir, acc = []) {
  if (!fs.existsSync(currentDir)) return acc;
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectAllowlistedNextStaticEntries(baseDir, fullPath, acc);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_NEXT_STATIC_EXTS.has(ext)) continue;
      if (entry.name.endsWith('.map')) continue;
      const rel = path.relative(baseDir, fullPath).split(path.sep).join('/');
      // Never precache build manifests or server-only artifacts
      if (rel.includes('_buildManifest') || rel.includes('_ssgManifest')) continue;
      const url = `/_next/static/${rel}`;
      // Next.js chunks carry content hashes, and we still attach a short file hash revision
      // so every entry in the Workbox manifest is explicitly revisioned and allowlisted.
      acc.push({
        url,
        revision: sha256Short(fullPath),
      });
    }
  }
  return acc;
}

async function main() {
  if (!fs.existsSync(NEXT_DIR) || !fs.existsSync(path.join(NEXT_DIR, 'BUILD_ID'))) {
    throw new Error(
      'Workbox build step requires a completed `next build` (.next/BUILD_ID not found).'
    );
  }

  const buildId = fs.readFileSync(path.join(NEXT_DIR, 'BUILD_ID'), 'utf8').trim();
  if (!buildId) {
    throw new Error('.next/BUILD_ID is empty.');
  }

  // 1. Bundle sw-src/sw.ts into a standalone IIFE browser service worker
  await esbuild({
    entryPoints: [SW_TS_SRC],
    outfile: SW_COMPILED_TEMP,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    minify: true,
    define: {
      'process.env.NODE_ENV': '"production"',
    },
  });

  // 2. Collect strictly allowlisted revisioned Next.js static assets + /offline-dashboard shell
  const nextStaticEntries = collectAllowlistedNextStaticEntries(NEXT_STATIC_DIR);
  const additionalManifestEntries = [
    { url: '/offline-dashboard', revision: buildId },
    ...nextStaticEntries,
  ];

  // 3. Inject manifest into public/sw.js via workbox-build injectManifest
  const { count, size, warnings } = await injectManifest({
    swSrc: SW_COMPILED_TEMP,
    swDest: SW_DEST,
    globDirectory: PUBLIC_DIR,
    globPatterns: ALLOWED_PUBLIC_STATIC_FILES.filter((file) =>
      fs.existsSync(path.join(PUBLIC_DIR, file))
    ),
    additionalManifestEntries,
    maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
  });

  if (warnings && warnings.length > 0) {
    console.warn('[workbox] build warnings:', warnings.join('; '));
  }

  // Clean up temporary bundled source
  if (fs.existsSync(SW_COMPILED_TEMP)) {
    fs.unlinkSync(SW_COMPILED_TEMP);
  }

  // 4. Mirror public/sw.js and public icons into Next.js `output: 'standalone'` when present
  if (fs.existsSync(STANDALONE_DIR)) {
    fs.mkdirSync(STANDALONE_PUBLIC_DIR, { recursive: true });
    fs.copyFileSync(SW_DEST, path.join(STANDALONE_PUBLIC_DIR, 'sw.js'));
  }

  // 5. Deployment artifact availability & cache hygiene assertion
  if (!fs.existsSync(SW_DEST)) {
    throw new Error('Expected Workbox output public/sw.js was not generated.');
  }
  const swContent = fs.readFileSync(SW_DEST, 'utf8');
  if (swContent.length < 500) {
    throw new Error('Generated public/sw.js is unexpectedly small.');
  }
  if (swContent.includes('__WB_MANIFEST')) {
    throw new Error('Workbox manifest placeholder __WB_MANIFEST was not replaced.');
  }
  if (!swContent.includes('/offline-dashboard')) {
    throw new Error('Allowlisted /offline-dashboard shell is missing from Workbox precache.');
  }
  if (!swContent.includes('/_next/static/')) {
    throw new Error('Allowlisted /_next/static/ entries are missing from Workbox precache.');
  }
  if (/["']\/api\//.test(swContent)) {
    throw new Error('Cache hygiene violation: /api/ entry found in Workbox precache manifest.');
  }
  if (fs.existsSync(STANDALONE_DIR) && !fs.existsSync(path.join(STANDALONE_PUBLIC_DIR, 'sw.js'))) {
    throw new Error('Standalone deployment artifact .next/standalone/public/sw.js is missing.');
  }

  console.log(
    `[workbox] Built public/sw.js (BUILD_ID=${buildId}, ${count} precached assets, ${(size / 1024).toFixed(1)} KiB).`
  );
}

main().catch((err) => {
  console.error('[workbox] Failed to build service worker:', err);
  process.exit(1);
});
