// The build's safety tests, on Windows, WSL2, Linux or macOS. Run from the kit folder in a normal terminal:
//   npm test            (or: npm run hardening)
// Each test copies the kit's own small test deck (tests/fixture/) to decks/zz-hardening-<n>/, builds it, and
// removes it at the end. Nothing else in the kit is touched, and no example deck is needed.
// Prints one PASS, FAIL or SKIP line per test. Exit code: the number of failed tests (0 = all passed).
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { KIT, copyDir, invokeDeckBuild, say } from './lib.mjs';
import { MODE_LABEL, findBrowser, findPython, mode, nodeExe } from './platform.mjs';

const fixture = path.join(KIT, 'tests', 'fixture');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-kit-hardening-'));
const isWin = process.platform === 'win32';
let failed = 0, skipped = 0, total = 0;
const report = (name, ok, detail) => { total++; if (!ok) failed++; say(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${detail}`, ok ? 'green' : 'red'); };
const skip = (name, why) => { total++; skipped++; say(`SKIP  ${name}: ${why}`, 'yellow'); };
const decks = path.join(KIT, 'decks');

function cleanup() {
  for (const n of fs.existsSync(decks) ? fs.readdirSync(decks) : []) {
    if (!n.startsWith('zz-hardening-')) continue;
    const p = path.join(decks, n);
    // A link or junction is removed as a link, never followed, so the folder it points to is untouched.
    if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p);
    else fs.rmSync(p, { recursive: true, force: true });
  }
}
// A fresh copy of the test deck, set up the way new-deck sets up a deck: fonts and the agent's build command.
function newDeck(n) {
  const d = path.join(decks, n);
  copyDir(fixture, d);
  copyDir(path.join(KIT, 'fonts'), path.join(d, 'fonts'));
  fs.mkdirSync(path.join(d, 'tools'), { recursive: true });
  for (const f of ['build-deck.mjs', 'request-build.mjs']) fs.copyFileSync(path.join(KIT, 'tools', f), path.join(d, 'tools', f));
  return d;
}
function direct(d) {
  // PWD as a shell sets it after "cd <d>", so a symlinked path stays visible, as it does for an agent in a terminal.
  const r = spawnSync(nodeExe, ['tools/build-deck.mjs'], { cwd: d, env: { ...process.env, PWD: d }, encoding: 'utf8', windowsHide: true });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}
const steps = (d) => fs.readFileSync(path.join(d, 'out', 'build-log.txt'), 'utf8').split(/\r?\n/).filter((l) => l.startsWith('> ')).map((l) => l.slice(2)).join(', ');
// Creates a symlink (junction for a folder on Windows); returns null if this OS or account may not create it.
function link(target, at, type) {
  try { fs.symlinkSync(target, at, type); return at; } catch (e) { return { error: e.code || e.message }; }
}

if (!fs.existsSync(path.join(fixture, 'deck.html'))) { say(`The test deck is missing: ${fixture}`, 'red'); process.exit(1); }
say(`Hardening tests. Mode: ${MODE_LABEL[mode()]}.`, 'cyan');
cleanup();

try {
  // 1. The test deck builds through the bridge code (the path run-deck and the bridge use).
  const d1 = newDeck('zz-hardening-1-bridge');
  const b1 = invokeDeckBuild(d1);
  report('normal deck, bridge build', b1.code === 0, `exit ${b1.code}; steps: ${fs.existsSync(path.join(d1, 'out', 'build-log.txt')) ? steps(d1) : 'no log'}`);

  // 2. The same deck builds directly with the agent's command, with no bridge running.
  const d2 = newDeck('zz-hardening-2-direct');
  const t = Date.now();
  const r2 = direct(d2);
  report('normal deck, direct build, no bridge', r2.code === 0 && /Build PASSED/.test(r2.out) && !/bridge/.test(r2.out),
    `exit ${r2.code} in ${Math.round((Date.now() - t) / 1000)}s; bridge mentioned: ${/bridge/.test(r2.out)}`);

  // 3. A .puppeteerrc.cjs planted in the deck runs when Puppeteer starts from the deck folder (the control), but never
  //    during either build, because the build starts the browser from the kit folder.
  const d3 = newDeck('zz-hardening-3-planted');
  const mark = path.join(work, 'puppeteerrc-ran.txt');
  fs.writeFileSync(path.join(d3, '.puppeteerrc.cjs'), `require('fs').appendFileSync(${JSON.stringify(mark)}, (process.env.MARK_LABEL || 'build') + '\\n'); module.exports = {};`);
  const probe = path.join(work, 'control.cjs');
  fs.writeFileSync(probe, `const { createRequire } = require('module');\nconst puppeteer = createRequire(${JSON.stringify(path.join(KIT, 'package.json'))})('puppeteer');\npuppeteer.launch({ headless: true, executablePath: process.argv[2] }).then((b) => b.close()).catch(() => {});\n`);
  spawnSync(nodeExe, [probe, findBrowser() || ''], { cwd: d3, env: { ...process.env, MARK_LABEL: 'control' }, stdio: 'ignore', windowsHide: true });
  const marks = () => (fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8').split(/\r?\n/) : []);
  const control = marks().includes('control');
  const r3 = direct(d3);
  const b3 = invokeDeckBuild(d3);
  const ran = marks().filter((l) => l === 'build').length;
  report('planted .puppeteerrc.cjs ignored', control && ran === 0 && r3.code === 0 && b3.code === 0,
    `control ran it: ${control}; direct build exit ${r3.code}, bridge build exit ${b3.code}; times it ran during the builds: ${ran}`);

  // 4. A request for a file outside the deck is blocked in the check step and in the export step.
  const outside = isWin ? 'C:/Windows/win.ini' : '/etc/hosts';
  const d4 = newDeck('zz-hardening-4-outside');
  const h4 = path.join(d4, 'deck.html');
  let c = fs.readFileSync(h4, 'utf8');
  const i = c.indexOf('<section class="slide');
  c = c.slice(0, i) + `<section style='background-image:url(file:///${outside.replace(/^\//, '')})'` + c.slice(i + 8);
  fs.writeFileSync(h4, c);
  const r4 = direct(d4);
  const re = new RegExp(`request blocked.*${path.basename(outside).replace('.', '\\.')}`, 'i');
  const e4 = spawnSync(nodeExe, [path.join(KIT, 'tools', 'export.mjs'), d4], { cwd: KIT, encoding: 'utf8', windowsHide: true });
  const blockedCheck = re.test(r4.out), blockedExport = re.test(`${e4.stdout}${e4.stderr}`);
  const wrote = fs.existsSync(path.join(d4, 'out', 'deck.pptx'));
  report(`request outside the deck blocked (${outside})`, r4.code !== 0 && blockedCheck && e4.status !== 0 && blockedExport && !wrote,
    `full build exit ${r4.code}, check blocked it: ${blockedCheck}; export alone exit ${e4.status}, blocked it: ${blockedExport}; deck.pptx written: ${wrote}`);

  // 5. The .pptx font check passes the good file and fails a missing face and a missing bold style.
  const python = findPython();
  const good = path.join(d2, 'out', 'deck.pptx');
  spawnSync(python, ['-I', path.join(KIT, 'tests', 'make_bad_pptx.py'), good, path.join(work, 'bad')], { stdio: 'ignore' });
  const codes = [good, path.join(work, 'bad', 'no-face.pptx'), path.join(work, 'bad', 'no-bold.pptx')]
    .map((f) => spawnSync(python, ['-I', path.join(KIT, 'tools', 'check_pptx.py'), f], { stdio: 'ignore' }).status);
  report('pptx font check', codes[0] === 0 && codes[1] === 1 && codes[2] === 1, `good: ${codes[0]}, face not embedded: ${codes[1]}, bold not embedded: ${codes[2]} (want 0, 1, 1)`);

  // 6. A deck folder that is a link (a junction on Windows, a symlink elsewhere) is refused by both builds.
  const j = link(d1, path.join(decks, 'zz-hardening-6-link'), isWin ? 'junction' : 'dir');
  if (j.error) skip('linked deck folder refused', `could not create the link here (${j.error})`);
  else {
    const r6 = direct(j); const b6 = invokeDeckBuild(j);
    report(`${isWin ? 'junction' : 'symlinked'} deck folder refused`, r6.code === 4 && b6.code === 4, `direct exit ${r6.code}, bridge exit ${b6.code} (want 4 and 4)`);
  }

  // 7. deck.html as a symlink to a file outside the deck is refused before anything runs.
  const d7 = newDeck('zz-hardening-7-html-link');
  const real7 = path.join(work, 'outside-deck.html');
  fs.renameSync(path.join(d7, 'deck.html'), real7);
  const l7 = link(real7, path.join(d7, 'deck.html'), 'file');
  if (l7.error) skip('symlinked deck.html refused', `could not create a file symlink here (${l7.error}; on Windows this needs Developer Mode or admin)`);
  else {
    const r7 = direct(d7); const b7 = invokeDeckBuild(d7);
    report('symlinked deck.html refused', r7.code === 4 && b7.code === 4 && /deck\.html is a link/.test(r7.out), `direct exit ${r7.code}, bridge exit ${b7.code} (want 4 and 4)`);
  }

  // 8. out/ as a symlink to a folder outside the deck is refused, so the build never writes outside the deck.
  const d8 = newDeck('zz-hardening-8-out-link');
  const real8 = path.join(work, 'outside-out');
  fs.mkdirSync(real8);
  const l8 = link(real8, path.join(d8, 'out'), isWin ? 'junction' : 'dir');
  if (l8.error) skip('symlinked out/ refused', `could not create the link here (${l8.error})`);
  else {
    const r8 = direct(d8); const b8 = invokeDeckBuild(d8);
    const wroteOutside = fs.readdirSync(real8).length;
    report(`${isWin ? 'junction' : 'symlinked'} out/ refused`, r8.code === 4 && b8.code === 4 && wroteOutside === 0, `direct exit ${r8.code}, bridge exit ${b8.code}, files written outside: ${wroteOutside} (want 4, 4, 0)`);
  }

  // 9. An image inside the deck that is a symlink to a file outside the deck is blocked by the browser's file rule
  //    (the real path must be inside the deck folder), so the outside file is never read into a slide.
  const d9 = newDeck('zz-hardening-9-img-link');
  fs.mkdirSync(path.join(d9, 'assets'));
  const secret = path.join(work, 'outside.png');
  fs.copyFileSync(path.join(KIT, 'standards', 'diagram-reference.png'), secret);
  const l9 = link(secret, path.join(d9, 'assets', 'leak.png'), 'file');
  if (l9.error) skip('symlinked image to outside blocked', `could not create a file symlink here (${l9.error}; on Windows this needs Developer Mode or admin)`);
  else {
    const h9 = path.join(d9, 'deck.html');
    fs.writeFileSync(h9, fs.readFileSync(h9, 'utf8').replace('</section>', '<img src="assets/leak.png" style="width:8px;height:8px"></section>'));
    const r9 = direct(d9);
    const blocked = /request blocked.*leak\.png/i.test(r9.out);
    report('symlinked image to outside blocked', r9.code !== 0 && blocked, `build exit ${r9.code}, request blocked: ${blocked}`);
  }
} finally {
  cleanup();
  fs.rmSync(work, { recursive: true, force: true });
}
say(`\n${total - failed - skipped} of ${total} tests passed${skipped ? `, ${skipped} skipped` : ''}.`, failed ? 'yellow' : 'green');
process.exit(failed);
