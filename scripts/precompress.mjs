// After `vite build`: writes .br and .gz next to every compressible file in apps/client/dist, so the
// host server can send them without compressing on each request (models and the Babylon bundle
// shrink to a third or less). Uses only Node's zlib.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const dist = resolve(import.meta.dirname, '../apps/client/dist');
const COMPRESSIBLE = /\.(js|css|html|json|svg|glb|ttf|txt)$/;
let before = 0, after = 0, files = 0;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const file = join(dir, name);
    if (statSync(file).isDirectory()) { walk(file); continue; }
    if (!COMPRESSIBLE.test(name)) continue;
    const buf = readFileSync(file);
    if (buf.length < 1024) continue;
    const br = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: buf.length } });
    if (br.length > buf.length * 0.9) continue; // not worth it
    writeFileSync(`${file}.br`, br);
    writeFileSync(`${file}.gz`, gzipSync(buf, { level: 9 }));
    before += buf.length; after += br.length; files++;
  }
}

walk(dist);
console.log(`precompressed ${files} files: ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB (brotli)`);
