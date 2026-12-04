import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

interface WebManifest {
  id?: string;
  name: string;
  short_name: string;
  start_url: string;
  scope?: string;
  display: string;
  background_color: string;
  theme_color: string;
  icons: ManifestIcon[];
}

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(buf[0], 0x89);
  assert.equal(buf[1], 0x50);
  assert.equal(buf[2], 0x4e);
  assert.equal(buf[3], 0x47);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

test('Web manifests satisfy Android Chrome & desktop PWA installability requirements', () => {
  const root = process.cwd();
  for (const manifestRel of ['public/manifest.webmanifest', 'public/manifest.json']) {
    const manifest: WebManifest = JSON.parse(
      fs.readFileSync(path.join(root, manifestRel), 'utf8')
    );

    assert.equal(manifest.id, '/');
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.scope, '/');
    assert.equal(manifest.display, 'standalone');
    assert.ok(manifest.short_name.length > 0 && manifest.short_name.length <= 12);
    assert.notEqual(manifest.background_color.toLowerCase(), '#000000');

    const icon192 = manifest.icons.find(
      i => i.sizes === '192x192' && i.type === 'image/png' && (!i.purpose || i.purpose.includes('any'))
    );
    const icon512 = manifest.icons.find(
      i => i.sizes === '512x512' && i.type === 'image/png' && (!i.purpose || i.purpose === 'any')
    );
    const maskable512 = manifest.icons.find(
      i => i.sizes === '512x512' && i.type === 'image/png' && i.purpose === 'maskable'
    );

    assert.ok(icon192, `${manifestRel} missing 192x192 PNG icon`);
    assert.ok(icon512, `${manifestRel} missing 512x512 'any' PNG icon`);
    assert.ok(maskable512, `${manifestRel} missing 512x512 'maskable' PNG icon`);

    for (const icon of manifest.icons) {
      const iconPath = path.join(root, 'public', icon.src.replace(/^\//, ''));
      assert.ok(fs.existsSync(iconPath), `Missing icon asset ${icon.src}`);
      const [expectedW, expectedH] = icon.sizes.split('x').map(Number);
      const dims = readPngDimensions(iconPath);
      assert.equal(dims.width, expectedW, `${icon.src} width mismatch`);
      assert.equal(dims.height, expectedH, `${icon.src} height mismatch`);
    }
  }
});

test('index.html includes iPhone Safari and Android PWA meta tags + 180x180 PNG apple-touch-icon', () => {
  const root = process.cwd();
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

  assert.ok(html.includes('viewport-fit=cover'));
  assert.ok(html.includes('<meta name="apple-mobile-web-app-capable" content="yes"'));
  assert.ok(html.includes('<meta name="apple-mobile-web-app-status-bar-style"'));
  assert.ok(html.includes('<meta name="apple-mobile-web-app-title" content="Luméré"'));
  assert.ok(html.includes('<meta name="mobile-web-app-capable" content="yes"'));
  assert.ok(html.includes('rel="manifest" href="/manifest.webmanifest"'));
  assert.ok(html.includes('rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"'));

  const appleIconDims = readPngDimensions(path.join(root, 'public/apple-touch-icon.png'));
  assert.deepEqual(appleIconDims, { width: 180, height: 180 });
});

test('vercel.json & sw.js serve PWA icons, manifests, and offline shell safely', () => {
  const root = process.cwd();
  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');

  const spaRewrite = vercel.rewrites.find((r: { destination: string }) => r.destination === '/index.html');
  assert.ok(spaRewrite, 'Missing SPA fallback rewrite in vercel.json');
  const rewriteRegex = new RegExp(`^${spaRewrite.source}$`);

  for (const pwaFile of [
    '/manifest.webmanifest',
    '/manifest.json',
    '/sw.js',
    '/offline.html',
    '/apple-touch-icon.png',
    '/pwa-192x192.png',
    '/pwa-512x512.png',
    '/pwa-maskable-512x512.png',
  ]) {
    assert.equal(
      rewriteRegex.test(pwaFile),
      false,
      `vercel.json rewrite must NOT intercept ${pwaFile}`
    );
  }
  assert.equal(rewriteRegex.test('/tasks'), true, 'vercel.json rewrite must fallback /tasks to /index.html');

  for (const shellAsset of [
    '/index.html',
    '/offline.html',
    '/manifest.webmanifest',
    '/manifest.json',
    '/apple-touch-icon.png',
    '/pwa-192x192.png',
    '/pwa-512x512.png',
    '/pwa-maskable-512x512.png',
  ]) {
    assert.ok(sw.includes(`'${shellAsset}'`), `sw.js APP_SHELL missing ${shellAsset}`);
  }
});
