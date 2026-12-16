import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const brotliCompress = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

const DIST_DIR = path.resolve(import.meta.dirname, '../dist');
const COMPRESSIBLE_EXTS = new Set(['.js', '.css', '.svg', '.html', '.json']);
const MIN_BYTES = 1024;
const CONCURRENCY = 6;

async function collectFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath)));
    } else if (entry.isFile() && COMPRESSIBLE_EXTS.has(path.extname(entry.name).toLowerCase())) {
      files.push(fullPath);
    }
  }
  return files;
}

async function compressFile(filePath) {
  const raw = await fs.readFile(filePath);
  if (raw.byteLength < MIN_BYTES) return null;

  const [brBuf, gzBuf] = await Promise.all([
    brotliCompress(raw, {
      params: {
        [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
        [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
      },
    }),
    gzip(raw, { level: 9 }),
  ]);

  const writes = [];
  if (brBuf.byteLength < raw.byteLength * 0.95) {
    writes.push(fs.writeFile(`${filePath}.br`, brBuf));
  }
  if (gzBuf.byteLength < raw.byteLength * 0.95) {
    writes.push(fs.writeFile(`${filePath}.gz`, gzBuf));
  }
  await Promise.all(writes);
  return { raw: raw.byteLength, br: brBuf.byteLength, gz: gzBuf.byteLength };
}

const files = await collectFiles(DIST_DIR);
let totalRaw = 0;
let totalBr = 0;
let totalGz = 0;
let count = 0;

for (let i = 0; i < files.length; i += CONCURRENCY) {
  const results = await Promise.all(files.slice(i, i + CONCURRENCY).map(compressFile));
  for (const r of results) {
    if (!r) continue;
    count += 1;
    totalRaw += r.raw;
    totalBr += r.br;
    totalGz += r.gz;
  }
}

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(
  `[precompress] ${count} assets: raw ${kb(totalRaw)} -> gzip ${kb(totalGz)} | brotli ${kb(totalBr)}`,
);
