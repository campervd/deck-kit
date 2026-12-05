// Checks that this computer can build decks. Changes nothing. Run from the kit folder after setup:  npm run doctor
// It finds every program the same way the build and run-deck do (tools/cli/platform.mjs), so a PASS here means
// they can start it. For anything missing it prints the exact install command for this OS. The browser test
// starts each installed browser headless through the kit's own puppeteer; run it in a normal terminal, not
// inside an agent's sandbox.
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { KIT, say } from './lib.mjs';
import {
  MODE_LABEL, browserKind, findBrowser, findCodex, findPython, findSoffice, fontsDir, installHint, mode, pylibDir, which,
} from './platform.mjs';
import { LAUNCH_ARGS } from '../guard.mjs';

let fails = 0;
const pass = (t) => say(`PASS  ${t}`, 'green');
const fail = (t, hint) => { fails++; say(`FAIL  ${t}`, 'red'); if (hint) say(`      install: ${hint}`, 'yellow'); };
const note = (t) => say(`      ${t}`, 'yellow');
const m = mode();

say(`Mode: ${MODE_LABEL[m]} (${process.platform}, ${process.arch})`, 'cyan');
if (m === 'wsl') note('Under WSL the kit uses Linux programs only. Windows programs (.exe through /mnt/c) are never used.');

pass(`Node.js ${process.version}`);
if (fs.existsSync(path.join(KIT, 'node_modules', 'puppeteer'))) pass('npm packages installed');
else fail('npm packages missing', installHint('npm'));

const python = findPython();
if (!python) fail('Python 3 not found', installHint('python'));
else {
  const pylib = pylibDir(KIT);
  const r = spawnSync(python, ['-I', '-c', `import sys; sys.path.insert(0, ${JSON.stringify(pylib)}); import pypdfium2, PIL`], { stdio: 'ignore' });
  if (r.status === 0) pass(`Python (isolated, -I) ${python}, with pypdfium2 and pillow from ${path.relative(KIT, pylib)}`);
  else fail(`Python packages missing from ${path.relative(KIT, pylib)}`, installHint('npm'));
}

const soffice = findSoffice();
if (soffice) pass(`LibreOffice ${soffice}`);
else fail('LibreOffice not found', installHint('libreoffice'));

// The deck fonts, installed for this user: LibreOffice ignores fonts embedded in a .pptx, so its render needs them.
const fonts = fs.readdirSync(path.join(KIT, 'fonts')).filter((f) => f.toLowerCase().endsWith('.ttf'));
const missingFonts = fonts.filter((f) => !fs.existsSync(path.join(fontsDir(), f)));
if (!missingFonts.length) pass(`Deck fonts installed for this user (${fontsDir()})`);
else fail(`${missingFonts.length} of ${fonts.length} deck fonts not installed for this user`, installHint('npm'));

// Codex: found the same way run-deck starts it, then signed in. Only run-deck needs it.
const codex = findCodex();
if (!codex) fail('Codex CLI not found in a form run-deck can start (only needed for npm run run-deck)', installHint('codex'));
else {
  const v = spawnSync(codex.exe, [...codex.pre, '--version'], { encoding: 'utf8', windowsHide: true });
  if (v.status !== 0) fail(`Codex was found (${codex.kind}) but did not run: ${(v.stderr || v.stdout || '').split('\n')[0]}`, installHint('codex'));
  else {
    pass(`Codex ${v.stdout.trim().split('\n').pop()}, ${codex.kind}`);
    const l = spawnSync(codex.exe, [...codex.pre, 'login', 'status'], { encoding: 'utf8', windowsHide: true });
    const said = `${l.stdout || ''}${l.stderr || ''}`.trim().split('\n').pop();
    if (l.status === 0) pass(`Codex signed in (${said})`);
    else fail('Codex is not signed in (only needed for npm run run-deck)', installHint('codex-login'));
  }
}

// Browsers, in the order the build picks them. Each installed one must start headless; the one the build uses must pass.
const candidates = (m === 'windows'
  ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
     'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe']
  : m === 'macos'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium']
    : ['/opt/google/chrome/chrome', '/opt/microsoft/msedge/msedge', ...['google-chrome-stable', 'google-chrome', 'microsoft-edge-stable', 'chromium', 'chromium-browser'].map((n) => which(n))]
).filter((p) => p && fs.existsSync(p));
const unique = [...new Set(candidates.map((p) => { try { return fs.realpathSync(p); } catch { return p; } }))];
const chosen = findBrowser();
let puppeteer = null;
try { puppeteer = (await import('puppeteer')).default; } catch {}
if (!chosen) fail('No Chrome, Edge or Chromium found: the build cannot run here', installHint('browser'));
else if (!puppeteer) fail('puppeteer is not installed, so the browsers could not be tested', installHint('npm'));
else {
  const tested = new Set();
  for (const exe of [chosen, ...unique]) {
    let real = exe; try { real = fs.realpathSync(exe); } catch {}
    if (tested.has(real)) continue;
    tested.add(real);
    try {
      const b = await puppeteer.launch({ executablePath: exe, headless: true, args: LAUNCH_ARGS, timeout: 30000 });
      const p = await b.newPage();
      await p.setContent('<p>ok</p>');
      const v = await b.version();
      await b.close();
      pass(`${browserKind(exe)} starts headless (${v})${exe === chosen ? ' - the build uses this one' : ''}: ${exe}`);
    } catch (e) {
      fail(`${browserKind(exe)} is installed but did not start headless${exe === chosen ? ' (the build uses this one)' : ''}: ${e.message.split('\n')[0]}`,
        exe === chosen ? 'set BROWSER_PATH to another browser that passes, or ask the administrator to allow headless use' : null);
    }
  }
}

// Windows: administrator policies that can stop a browser from being driven headless. For information only.
if (m === 'windows') {
  const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
  for (const k of ['HKLM\\SOFTWARE\\Policies\\Google\\Chrome', 'HKCU\\SOFTWARE\\Policies\\Google\\Chrome', 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', 'HKCU\\SOFTWARE\\Policies\\Microsoft\\Edge']) {
    const r = spawnSync(reg, ['query', k], { encoding: 'utf8', windowsHide: true });
    for (const line of (r.stdout || '').split(/\r?\n/)) if (/Headless|RemoteDebugging/i.test(line)) note(`Policy ${k}: ${line.trim()}`);
  }
}

if (!fails) { say('\nAll checks passed. Next: npm run new-deck -- -Name <name> -Brief <brief> (see README.md).', 'green'); process.exit(0); }
say(`\n${fails} check(s) failed. Run the install commands above, then rerun: npm run doctor`, 'yellow');
process.exit(1);
