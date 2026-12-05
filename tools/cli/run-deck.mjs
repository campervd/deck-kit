// One command for the whole deck loop. Run from the kit folder in a normal terminal (not inside an agent's sandbox),
// after setup and new-deck:   npm run run-deck -- -Deck q3-review
// A Codex builder works on decks/<Deck> in its default workspace-write sandbox and builds through the build bridge
// in this window; after each passing build an independent, read-only Codex reviewer looks at every image. Only a
// reviewer PASS sets "Status: done". Rerun it to continue where it stopped.
// The build is the kit's own tools/build.mjs, run from the kit folder (tools/cli/lib.mjs): nothing in the deck folder
// is ever run outside the sandbox. Codex is started from the kit folder too, by absolute path. It never changes
// Codex's sandbox.
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { KIT, deckLinkProblems, die, invokeDeckBuild, parseArgs, readText, say, serveBridgeRequests, sleep, sourceHash, writeUtf8 } from './lib.mjs';
import { findBrowser, findCodex, findPython, findSoffice, installHint, kitCommand, pylibDir } from './platform.mjs';

// The newest model this kit is tested with. Pass -Model '' to use the model in your Codex config instead.
const a = parseArgs(process.argv.slice(2), { Deck: '', MaxRounds: 6, Model: 'gpt-5.6-terra' });
if (!/^[a-z0-9][a-z0-9-]*$/.test(a.Deck || '')) die('Deck names are lowercase letters, digits and dashes: -Deck <name>.');
const dir = path.join(KIT, 'decks', a.Deck);
if (!fs.existsSync(path.join(dir, 'prompt.txt'))) die(`No deck at decks/${a.Deck}. Create it with ${kitCommand('new-deck')} first.`);
const links = deckLinkProblems(dir);
if (links.length) die(`Refusing decks/${a.Deck}: ${links.join('; ')}.`);

// --- Preflight.
const missing = [];
const browser = findBrowser();
if (!browser) missing.push(`Chrome, Edge or Chromium (${installHint('browser')})`);
if (!findSoffice()) missing.push(`LibreOffice (${installHint('libreoffice')})`);
if (!findPython()) missing.push(`Python 3 (${installHint('python')})`);
if (!fs.existsSync(path.join(KIT, 'node_modules', 'puppeteer'))) missing.push('npm packages (npm run setup)');
if (!fs.existsSync(pylibDir(KIT))) missing.push('Python packages in pylib (npm run setup)');
const codex = findCodex();
if (!codex) missing.push(`Codex CLI (${installHint('codex')})`);
if (missing.length) die(`Missing: ${missing.join('; ')}. Run npm run setup and npm run doctor, then rerun.`);
const out = (...p) => path.join(dir, 'out', ...p);
fs.mkdirSync(out(), { recursive: true });
say(`Deck: decks/${a.Deck}   Browser: ${browser}`, 'cyan');

const statusLine = () => (fs.existsSync(out('status.md')) ? readText(out('status.md')).split(/\r?\n/)[0].trim() : '');
let bridgeCount = 0, builtHash = null, builtOk = false;

// Builds this deck once, here. Exits on problems no agent can fix.
function build(label) {
  say(`\n== Build ${label}: tools/build.mjs (log: out/build-log.txt)`, 'cyan');
  const b = invokeDeckBuild(dir);
  builtHash = sourceHash(dir);
  builtOk = b.code === 0;
  const problems = fs.existsSync(out('build-log.txt')) ? readText(out('build-log.txt')).split(/\r?\n/).filter((l) => l.startsWith('PROBLEM')).length : 0;
  if (b.code === 0) say('Build passed.', 'green');
  else if (b.code === 5) die('The browser could not start. Run npm run doctor.');
  else if (b.code === 4 && deckLinkProblems(dir).length) die(`Refusing: ${b.refused}.`);
  else if (b.code === 4) say(`Build refused: ${b.refused}. Codex will fix it.`, 'yellow');
  else say(`Build failed (${problems} problem(s))${label !== 'confirm' ? '; Codex will fix them' : ''}.`, 'yellow');
}

// Serves this deck's build requests (run-deck serves only its own deck; npm run bridge serves all).
function serveBridge() {
  for (const b of serveBridgeRequests([dir])) {
    bridgeCount++;
    builtHash = b.hash;
    builtOk = b.ok;
    const msg = b.refused ? `refused: ${b.refused}` : b.ok ? 'passed' : `failed, ${b.problems} problem(s)`;
    say(`   bridge: build ${bridgeCount} for Codex: ${msg}`, b.ok ? 'green' : 'yellow');
  }
}

// Starts Codex from the kit folder with -C <deck>; returns its exit code. With serve, answers build requests while it runs.
async function startCodex(codexArgs, promptText, logBase, serve) {
  fs.mkdirSync(out('bridge'), { recursive: true });
  const promptFile = out('bridge', `prompt-${logBase}.txt`);
  writeUtf8(promptFile, promptText);
  const fin = fs.openSync(promptFile, 'r');
  const fout = fs.openSync(out(`${logBase}.log`), 'w');
  const ferr = fs.openSync(out(`${logBase}.err.log`), 'w');
  const p = spawn(codex.exe, [...codex.pre, ...codexArgs], { cwd: KIT, stdio: [fin, fout, ferr], windowsHide: true });
  let code = null;
  const done = new Promise((r) => { p.on('exit', (c) => { code = c ?? 1; r(); }); p.on('error', () => { code = 1; r(); }); });
  while (code === null) { if (serve) serveBridge(); await Promise.race([done, sleep(500)]); }
  for (const fd of [fin, fout, ferr]) fs.closeSync(fd);
  if (serve) serveBridge();
  return code;
}

// The reason Codex gave for failing: the last ERROR line of its error log (or its last line).
function codexError(logBase) {
  const f = out(`${logBase}.err.log`);
  if (!fs.existsSync(f)) return '';
  const lines = readText(f).split(/\r?\n/).filter((l) => l.trim());
  const e = lines.filter((l) => /^\s*error\b|error:/i.test(l)).pop() || lines.pop();
  return e ? ` Codex said: ${e.trim()}` : '';
}

function commonArgs(sandbox) {
  // --skip-git-repo-check: an unzipped kit is usually not a Git repository. It does not change the sandbox.
  const x = ['exec', '-s', sandbox, '--skip-git-repo-check', '-C', dir];
  if (a.Model) x.push('-m', a.Model);
  return x;
}

// A builder session. Attached images are the only reliable way for it to see slides: in tests it never opened a PNG itself.
function runBuilder(promptText, n, images) {
  if (fs.existsSync(out('bridge'))) for (const f of fs.readdirSync(out('bridge'))) if (/^(request-|result-)|^pending\.txt$/.test(f)) { try { fs.unlinkSync(out('bridge', f)); } catch {} }
  const x = [...commonArgs('workspace-write'), '-o', out(`codex-round-${n}.md`), ...images.map((i) => path.join(dir, i)).filter((p) => fs.existsSync(p)).map((p) => `--image=${p}`), '-'];
  return startCodex(x, promptText, `codex-round-${n}`, true);
}

// Builds the current source unless the last build (here or through the bridge) was of exactly this source.
function ensureBuilt(label) {
  if (fs.existsSync(path.join(dir, 'deck.html')) && sourceHash(dir) !== builtHash) build(label);
}

const listPngs = (d, re) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => re.test(f)).sort() : []);

// The independent reviewer: a separate, read-only Codex session. This script attaches the images, so the review is
// made from them. It must give one line per slide and a verdict; a malformed review is retried once.
async function review(n) {
  const slides = listPngs(out('html'), /^\d\d\.png$/);
  const diagrams = listPngs(out('diagrams'), /\.png$/);
  const imgs = ['quality-bar/all.png', 'out/html/all.png', ...slides.map((s) => `out/html/${s}`), 'out/compare/all.png', ...diagrams.map((d) => `out/diagrams/${d}`)]
    .map((i) => path.join(dir, i)).filter((p) => fs.existsSync(p));
  const file = out(`review-${n}.md`);
  const x = [...commonArgs('read-only'), '-o', file, ...imgs.map((i) => `--image=${i}`), '-'];
  for (const attempt of [1, 2]) {
    say(`== Review ${n}: independent reviewer, read-only, ${imgs.length} images attached${attempt > 1 ? ' (retry)' : ''}. Log: out/review-${n}.log`, 'cyan');
    const code = await startCodex(x, readText(path.join(KIT, 'prompts', 'review.txt')), `review-${n}`, false);
    if (code !== 0 || !fs.existsSync(file)) { say(`   Reviewer exited with code ${code}.${codexError(`review-${n}`)}`, 'yellow'); continue; }
    const text = readText(file);
    const lines = text.split(/\r?\n/).filter((l) => /^Slide (\d+):\s*(OK|FIX)/.test(l));
    const dlines = text.split(/\r?\n/).filter((l) => /^Diagram \S+:\s*(OK|FIX)/.test(l));
    let verdict = (text.match(/^VERDICT:\s*(PASS|FAIL)/m) || [])[1] || '';
    if (verdict && lines.length === slides.length && dlines.length === diagrams.length) {
      const fix = lines.filter((l) => /:\s*FIX/.test(l)).length;
      const dfix = dlines.filter((l) => /:\s*FIX/.test(l)).length;
      const low = (text.match(/^\d+ [A-Za-z ]+:\s*[1-3]\b/gm) || []).length;
      if (verdict === 'PASS' && (fix || dfix || low)) verdict = 'FAIL';   // the verdict must follow its own findings
      say(`   Reviewer: ${verdict} (${fix} slide(s) and ${dfix} diagram(s) to fix, ${low} rubric line(s) under 4).`, verdict === 'PASS' ? 'green' : 'yellow');
      return verdict;
    }
    say(`   The review didn't follow the format (need ${slides.length} slide lines, ${diagrams.length} diagram lines and a verdict).`, 'yellow');
  }
  return 'FAIL';
}

// Session numbers continue across reruns, so earlier logs are kept.
let n = Math.max(0, ...fs.readdirSync(out()).map((f) => (f.match(/^(codex-round|review)-(\d+)\.(log|md)$/) || [])[2]).filter(Boolean).map(Number));
let step = 0, reviews = 0, verdict = '', codexFailed = false, confirmFailed = false;
let pendingCritique = fs.existsSync(out('critique.md')) && statusLine() !== 'Status: done';

if (statusLine() === 'Status: done') {
  say('The deck is already marked done; building once to confirm.');
  ensureBuilt('confirm');
  if (builtOk) verdict = 'PASS';
  else {
    // It passed before, but no longer builds (for example a newer check in the kit). It is not done any more:
    // the next run repairs it, then the reviewer looks again.
    writeUtf8(out('status.md'), 'Status: build failed after done\nThe deck was marked done, but its confirm build failed. Rerun run-deck to repair it; the reviewer then looks again.\n');
    confirmFailed = true;
  }
} else {
  while (true) {
    ensureBuilt(n + 1);
    const hasHtml = fs.existsSync(path.join(dir, 'deck.html'));
    if (!hasHtml || !builtOk || pendingCritique) {
      if (step >= a.MaxRounds) break;
      step++; n++;
      let kind, prompt;
      if (!hasHtml) { kind = 'build the deck'; prompt = readText(path.join(dir, 'prompt.txt')); }
      else if (!builtOk) { kind = 'repair the failed build'; prompt = readText(path.join(KIT, 'prompts', 'repair.txt')); }
      else { kind = "fix the reviewer's findings"; prompt = readText(path.join(KIT, 'prompts', 'fix-critique.txt')); }
      say(`== Session ${n}: Codex builder, ${kind} (workspace-write sandbox${a.Model ? `, ${a.Model}` : ''}; builds through the bridge). Log: out/codex-round-${n}.log`, 'cyan');
      const startCount = bridgeCount;
      // What the builder sees at the start: the bar, the latest build's sheets, and in a fix session every flagged slide.
      const images = ['quality-bar/all.png', 'out/html/all.png', 'out/compare/all.png'];
      if (kind.startsWith('fix') && fs.existsSync(out('critique.md'))) {
        const crit = readText(out('critique.md'));
        for (const m of crit.matchAll(/^Slide (\d+):\s*FIX/gm)) images.push(`out/html/${String(Number(m[1])).padStart(2, '0')}.png`);
        for (const m of crit.matchAll(/^Diagram (\S+):\s*FIX/gm)) images.push(`out/diagrams/${m[1]}.png`);
      }
      const code = await runBuilder(prompt, n, images);
      // Codex itself failed (not signed in, a usage limit, an unknown model ...): say why, then show the summary.
      if (code !== 0) { say(`Codex exited with code ${code}.${codexError(`codex-round-${n}`)} Full log: out/codex-round-${n}.err.log.`, 'red'); codexFailed = true; break; }
      say(`   Codex used ${bridgeCount - startCount} build(s) this session.`);
      if (kind.startsWith('fix')) pendingCritique = false;
      continue;
    }
    // The build of the current source passed: the independent reviewer decides.
    if (reviews >= a.MaxRounds) break;
    reviews++; n++;
    verdict = await review(n);
    if (verdict === 'PASS') {
      try { fs.unlinkSync(out('critique.md')); } catch {}
      writeUtf8(out('status.md'), `Status: done\nIndependent review passed: out/review-${n}.md\n`);
      break;
    }
    fs.copyFileSync(out(`review-${n}.md`), out('critique.md'));
    pendingCritique = true;
  }
}

// --- Summary.
const status = statusLine();
say('\n== Summary', 'white');
say(`Deck: decks/${a.Deck}   Builder sessions this run: ${step} of ${a.MaxRounds}   Reviews: ${reviews}`);
say(`Last build: ${builtHash !== sourceHash(dir) ? 'not run on the final source (rerun this script)' : builtOk ? 'passed' : 'failed (see out/build-log.txt)'}`);
say(`Independent review: ${verdict || 'not run'}   Status: ${status || 'no out/status.md'}`);
say(`Reports: decks/${a.Deck}/out/ (codex-round-N.md from the builder, review-N.md from the reviewer, critique.md if open)`);
say(`PNGs: decks/${a.Deck}/out/html/all.png (slides), decks/${a.Deck}/out/compare/all.png (browser vs PowerPoint)`);
say(`Deck: decks/${a.Deck}/out/deck.pptx`);
if (confirmFailed) say('The deck was marked done, but its build now fails (see out/build-log.txt). Rerun this command: Codex repairs it, and the reviewer looks again.', 'yellow');
if (codexFailed) say('Codex failed (see the reason above). Fix that, for example sign in with "codex login" or wait for the usage limit to reset, then rerun.', 'yellow');
if (status === 'Status: done' && builtHash === sourceHash(dir) && builtOk) { say('Deck done.', 'green'); process.exit(0); }
say(`Not done yet. Rerun ${kitCommand('run-deck', ['-Deck', a.Deck])} to continue from where it stopped.`, 'yellow');
process.exit(2);
