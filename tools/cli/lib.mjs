// Shared code for the kit's commands (tools/cli/*.mjs). Ported from the old tools/bridge-lib.ps1.
//
// A deck folder is written by an agent, so the build treats it as untrusted input:
//  - it runs only the kit's own tools/build.mjs, by absolute path, from the kit folder, with the deck folder as an
//    argument (never npm, never anything from the deck folder: npm reads a deck .npmrc, and Puppeteer loads a
//    .puppeteerrc.cjs from its working folder);
//  - it refuses a deck whose folder, deck.html or output folders are links or junctions (checked here before anything
//    is written, and again in tools/guard.mjs);
//  - a build request is only a file that says "build"; it carries no commands.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { isLink, nodeExe } from './platform.mjs';

export const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// --- console
const COLORS = { red: 31, green: 32, yellow: 33, cyan: 36, white: 37 };
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
export function say(text, color = null) {
  console.log(color && useColor ? `\x1b[${COLORS[color]}m${text}\x1b[0m` : text);
}
export function die(text, code = 1) { say(text, 'red'); process.exit(code); }

// --- arguments: -Name x, --name x, -name=x (case-insensitive). The spec maps lowercase names to defaults.
// A value-taking option followed by nothing, or by another option, has the value '' (Windows PowerShell drops an
// empty '' argument when it starts a program, so "-Model ''" arrives as just "-Model").
export function parseArgs(argv, spec, { positional = null } = {}) {
  const out = {};
  const given = new Set();
  for (const [k, v] of Object.entries(spec)) out[k] = v;
  const names = Object.keys(spec);
  const isOpt = (a) => /^--?[A-Za-z]/.test(a);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!isOpt(a)) {
      if (positional && !given.has(positional)) { out[positional] = a; given.add(positional); continue; }
      die(`Unexpected argument: ${a}`);
    }
    let [key, inline] = a.replace(/^--?/, '').split(/=(.*)/s);
    key = key.toLowerCase();
    const name = names.find((n) => n.toLowerCase() === key);
    if (!name) die(`Unknown option: ${a}. Options: ${names.map((n) => '-' + n).join(', ')}`);
    let val = inline;
    if (val === undefined) val = i + 1 < argv.length && !isOpt(argv[i + 1]) ? argv[++i] : '';
    out[name] = typeof spec[name] === 'number' ? Number(val) : val;
    given.add(name);
  }
  out.__given = given;
  return out;
}

// --- files
export const rel = (p) => path.relative(KIT, p).split(path.sep).join('/');
export const readText = (p) => fs.readFileSync(p, 'utf8');
export function writeUtf8(p, text) { fs.writeFileSync(p, text, { encoding: 'utf8' }); }
export function writeJson(p, obj) { writeUtf8(p, JSON.stringify(obj, null, 2) + '\n'); }
export function copyDir(src, dst) { fs.cpSync(src, dst, { recursive: true, errorOnExist: false, force: true }); }
// The value of a "Key: value" line near the top of a file (first match), or null.
export function header(file, key) {
  const m = readText(file).match(new RegExp(`^${key}\\s*:\\s*(.+?)\\s*$`, 'm'));
  return m ? m[1] : null;
}

// --- deck safety
const LINK_PATHS = ['', 'deck.html', 'out', 'out/bridge', 'out/build-log.txt', 'out/html', 'out/diagrams', 'out/compare', 'out/pptx', 'out/deck.pptx', 'diagrams', 'fonts', 'assets'];
// The reasons a deck folder must not be built or written to; empty if none.
export function deckLinkProblems(deckDir) {
  const problems = [];
  for (const r of LINK_PATHS) {
    if (isLink(r ? path.join(deckDir, r) : deckDir)) problems.push(`${r || 'the deck folder'} is a link or junction`);
  }
  if (isLink(path.join(KIT, 'decks'))) problems.push("the kit's decks folder is a link or junction");
  return problems;
}

// A fingerprint of what an agent edits: deck.html, design.md and diagrams/*.html.
export function sourceHash(deckDir) {
  const h = crypto.createHash('sha256');
  const files = ['deck.html', 'design.md'].map((f) => path.join(deckDir, f)).filter((f) => fs.existsSync(f));
  const dd = path.join(deckDir, 'diagrams');
  if (fs.existsSync(dd)) for (const f of fs.readdirSync(dd).filter((f) => f.endsWith('.html')).sort()) files.push(path.join(dd, f));
  for (const f of files) h.update(fs.readFileSync(f));
  return files.length ? h.digest('hex') : '';
}

// Builds one deck with the kit's own build.mjs (writes <deck>/out/build-log.txt).
// Returns { code, refused }: code 0 passed; 4 refused before anything ran; 5 the browser could not start; other: a step failed.
export function invokeDeckBuild(deckDir) {
  deckDir = path.resolve(deckDir);
  const links = deckLinkProblems(deckDir);
  if (links.length) return { code: 4, refused: links.join('; ') };
  fs.mkdirSync(path.join(deckDir, 'out'), { recursive: true });
  const r = spawnSync(nodeExe, [path.join(KIT, 'tools', 'build.mjs'), deckDir, '--log'], { cwd: KIT, stdio: 'ignore', windowsHide: true });
  const code = r.status ?? 2;
  let refused = null;
  if (code === 4) {
    const log = path.join(deckDir, 'out', 'build-log.txt');
    refused = fs.existsSync(log) ? readText(log).split(/\r?\n/).filter((l) => l.startsWith('PROBLEM  build refused')).map((l) => l.replace(/^PROBLEM {2}build refused: /, '')).join('; ') : 'refused';
  }
  return { code, refused };
}

export function problemCount(deckDir) {
  const log = path.join(deckDir, 'out', 'build-log.txt');
  return fs.existsSync(log) ? readText(log).split(/\r?\n/).filter((l) => l.startsWith('PROBLEM')).length : 0;
}

// Serves pending build requests in the given deck folders. The requester (tools/request-build.mjs, which
// build-deck.mjs falls back to) writes out/bridge/request-<id>.json; this writes out/bridge/result-<id>.json.
// Returns one { deck, code, ok, hash, problems, refused } per served request.
const linkWarned = new Set();
export function serveBridgeRequests(deckDirs, log = (t, c) => say(t, c)) {
  const served = [];
  for (const deckDir of deckDirs) {
    const bridge = path.join(deckDir, 'out', 'bridge');
    if (!fs.existsSync(bridge)) continue;
    // A deck with links or junctions is never touched: no reading, deleting or writing in it.
    const links = deckLinkProblems(deckDir);
    if (links.length) {
      if (!linkWarned.has(deckDir)) { log(`   bridge: refusing ${deckDir} (${links.join('; ')})`, 'red'); linkWarned.add(deckDir); }
      continue;
    }
    for (const f of fs.readdirSync(bridge)) {
      const m = f.match(/^request-(\d{1,20})\.json$/);
      if (!m || !fs.statSync(path.join(bridge, f)).isFile()) continue;
      const id = m[1];
      try { fs.unlinkSync(path.join(bridge, f)); } catch {}   // tells the requester the build started
      const t = Date.now();
      const b = invokeDeckBuild(deckDir);
      const res = path.join(bridge, `result-${id}.json`);
      fs.writeFileSync(res, JSON.stringify(b.refused ? { id, refused: b.refused } : { id, exit: b.code, seconds: Math.round((Date.now() - t) / 1000) }));
      served.push({ deck: deckDir, code: b.code, ok: b.code === 0, hash: sourceHash(deckDir), problems: problemCount(deckDir), refused: b.refused });
    }
  }
  return served;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
