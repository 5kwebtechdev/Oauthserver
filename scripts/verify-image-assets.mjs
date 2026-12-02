import { readdir, readFile } from 'node:fs/promises';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = process.argv[2];
const imageExtension = /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i;
const staticImage = /(?:^|[\s("'`=])((?:\/app\/|\/|\.\/|(?:\.\.\/)+)?assets\/[^'"`<>\r\n?#(){}]+?\.(?:avif|gif|ico|jpe?g|png|svg|webp))(?=['"`?#\s)])/gim;

async function listFiles(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile()).map(entry =>
    (entry.parentPath + '/' + entry.name).replaceAll('\\', '/'));
}

const sourceRoot = (root + 'src').replaceAll('\\', '/');
const images = new Set((await listFiles(sourceRoot + '/assets')).filter(path => imageExtension.test(path)));
const sources = (await listFiles(sourceRoot))
  .filter(path => !path.startsWith(sourceRoot + '/assets/') && /\.(?:html|s?css|ts)$/.test(path) && !path.endsWith('.spec.ts'));
const packaged = output ? new Set((await listFiles(output + '/assets')).map(path => path.slice(path.lastIndexOf('/assets/') + 1))) : null;
const invalid = [];
let checked = 0;

for (const file of sources) {
  const stylesheet = /\.s?css$/.test(file);
  const source = (await readFile(file, 'utf8'))
    .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  for (const [, reference] of source.matchAll(staticImage)) {
    const decoded = decodeURI(reference);
    const asset = decoded.slice(decoded.indexOf('assets/'));
    const path = decoded.startsWith('.') && stylesheet
      ? posix.normalize(posix.join(posix.dirname(file), decoded))
      : sourceRoot + '/' + asset;
    const context = posix.relative(sourceRoot, file);
    checked += 1;
    if (reference.startsWith('/')) invalid.push(context + ' uses an origin-relative image URL: ' + reference);
    if (!images.has(path)) invalid.push(context + ' references a missing or case-mismatched image: ' + reference);
    if (!stylesheet && packaged && !packaged.has(asset)) invalid.push(context + ' references an image missing from the build: ' + reference);
  }
}

if (invalid.length) {
  console.error([...new Set(invalid)].join('\n'));
  process.exitCode = 1;
}
console.log('Checked ' + checked + ' literal image references.');
