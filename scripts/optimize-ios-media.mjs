import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import sharp from 'sharp';

if (process.env.CAPACITOR_PLATFORM_NAME !== 'ios') process.exit(0);
const root = join(import.meta.dirname, '../ios/App/App/public');
const sha = data => createHash('sha256').update(data).digest('hex');

async function* files(directory, prefix = '') {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix + item.name;
    if (item.isDirectory()) yield* files(join(directory, item.name), relative + '/');
    else if (item.isFile()) yield relative;
  }
}

const bundles = (await readdir(root)).filter(file => file.endsWith('.js'));
const manifest = { entries: {} };
const candidates = new Map();
let duplicatesSaved = 0;
let conversionsSaved = 0;
let converted = 0;
async function* bundledImages() {
  yield* files(join(root, 'assets'), 'assets/');
  for (const file of await readdir(root, { withFileTypes: true })) {
    if (file.isFile()) yield file.name;
  }
}

for await (const asset of bundledImages()) {
  const extension = extname(asset).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp'].includes(extension)) continue;
  const original = await readFile(join(root, asset));
  if (original.length < 16384) continue;

  // These ten stills have literal paths in the leaderboard share service.
  if (/^assets\/figma\/leaderboard\/share\/rank-(?:[1-9]|10)\.png$/.test(asset)) {
    const reference = asset.slice(0, -4) + '.webp';
    const replacement = join(root, reference);
    let encoded;
    try {
      encoded = execFileSync('cwebp', ['-quiet', '-lossless', '-exact', join(root, asset), '-o', '-'],
        { maxBuffer: 24 * 1024 * 1024 });
    } catch {
      continue;
    }
    if (encoded.length >= original.length) continue;
    const before = await sharp(original).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const after = await sharp(encoded).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (before.info.width !== after.info.width || before.info.height !== after.info.height ||
        !before.data.equals(after.data)) continue;

    const references = [];
    for (const bundle of bundles) {
      const file = join(root, bundle);
      const text = await readFile(file, 'utf8');
      if (text.includes(asset)) references.push([file, text.replaceAll(asset, reference)]);
    }
    assert(references.length, `Missing compiled rank artwork reference: ${asset}`);
    await writeFile(replacement, encoded, { flag: 'wx' });
    for (const [file, text] of references) await writeFile(file, text);
    await unlink(join(root, asset));
    conversionsSaved += original.length - encoded.length;
    converted++;
    continue;
  }

  // Preserve the original URL and Content-Type, including dynamic asset paths
  // and the hashed copies of asset files emitted by the web bundler.
  const fingerprint = extension + sha(original);
  const existing = candidates.get(fingerprint);
  if (existing) {
    manifest.entries['/' + asset] = existing;
    duplicatesSaved += original.length;
  } else if (asset.startsWith('assets/')) {
    candidates.set(fingerprint, asset);
  }
}

const manifestPath = join(root, '_superme-ios-media.json');
await writeFile(manifestPath + '.tmp', JSON.stringify(manifest), { flag: 'wx' });
await rename(manifestPath + '.tmp', manifestPath);
for (const [duplicate, asset] of Object.entries(manifest.entries)) {
  assert.equal(sha(await readFile(join(root, duplicate.slice(1)))), sha(await readFile(join(root, asset))));
  await unlink(join(root, duplicate.slice(1)));
}
console.log(JSON.stringify({ duplicates: Object.keys(manifest.entries).length, duplicatesSaved, converted, conversionsSaved }));
