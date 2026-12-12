// Lanterndeep — The Cartographer's Maze: hand-in program (Node 22).
//
// Copies game/ and screenshots/ from beside this file into /output (or
// MAKEFUN_OUTPUT_DIR outside the grader) and writes /output/dossier.json
// with buildDossier from the vendored make.fun library, unchanged.
//
// The entry is also published on GitHub, whose upload path cannot carry the
// binary screenshots. So the same four JPEGs are embedded base64 in
// vendor/screenshots.json: when screenshots/ beside this file is missing or
// empty (the GitHub copy), they are decoded into /output/screenshots/ and
// the dossier comes out byte-identical either way.

import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function ensureDir(path: string, fixMode = true): void {
  mkdirSync(path, { recursive: true, mode: 0o755 });
  // umask can still narrow the mode; pin it explicitly. The output root
  // itself is never chmodded (fixMode=false for /output).
  if (fixMode) chmodSync(path, 0o755);
}

function writePublicFile(path: string, data: Buffer | string): void {
  writeFileSync(path, data, { mode: 0o644 });
  chmodSync(path, 0o644);
}

// Copy a tree of plain files, writing directories 0755 and files 0644 so the
// output is readable whoever the grader runs as. Never chmod /output itself.
function copyTree(from: string, to: string): void {
  ensureDir(to);
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) copyTree(src, dst);
    else if (entry.isFile()) writePublicFile(dst, readFileSync(src));
  }
}

function restoreEmbeddedScreenshots(to: string): void {
  ensureDir(to);
  const embedded = JSON.parse(readFileSync(join(here, 'vendor', 'screenshots.json'), 'utf8')) as
    Record<string, string>;
  for (const [name, base64] of Object.entries(embedded)) {
    writePublicFile(join(to, name), Buffer.from(base64, 'base64'));
  }
}

function handInScreenshots(): void {
  const shotsHere = join(here, 'screenshots');
  const present = existsSync(shotsHere)
    ? readdirSync(shotsHere).filter((name) => !name.startsWith('.'))
    : [];
  if (present.length > 0) copyTree(shotsHere, join(out, 'screenshots'));
  else restoreEmbeddedScreenshots(join(out, 'screenshots'));
}

ensureDir(out, false);
copyTree(join(here, 'game'), join(out, 'game'));
handInScreenshots();

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writePublicFile(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error('main.ts: no dossier.json written: ' + err.message);
  process.exitCode = 1;
}
