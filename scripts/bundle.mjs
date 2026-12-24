import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { build } from 'esbuild';

mkdirSync('dist/bundles', { recursive: true });

const bundles = [
  { name: 'veract-core (reactivity + dom)', entry: 'dist/index.js', out: 'dist/bundles/veract.min.js' },
  { name: 'veract-reactivity-only', entry: 'dist/reactivity.js', out: 'dist/bundles/reactivity.min.js' },
  { name: 'veract-dom-only', entry: 'dist/dom.js', out: 'dist/bundles/dom.min.js' },
  { name: 'veract-ssr', entry: 'dist/ssr.js', out: 'dist/bundles/ssr.min.js' }
];

for (const b of bundles) {
  await build({
    entryPoints: [b.entry],
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    outfile: b.out
  });
  const raw = readFileSync(b.out);
  const gz = gzipSync(raw, { level: 9 });
  console.log(
    `${b.name.padEnd(32)} | min: ${(raw.length / 1024).toFixed(2)} KB | gzip: ${(gz.length / 1024).toFixed(2)} KB`
  );
}
