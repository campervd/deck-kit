// One-time setup for the deck kit, on Windows, WSL2, Linux or macOS. Run from the kit folder:  npm run setup
// It installs: npm packages (dom-to-pptx, puppeteer) at the exact versions in package-lock.json; Python packages
// (pypdfium2 4.30.0, pillow 10.4.0) into this kit's pylib/<platform> folder; LibreOffice on Windows (through winget,
// only if missing); and the deck fonts for your user account. It never touches files outside this folder except
// the per-user font folder. On Linux and macOS it prints the install command for system programs instead of
// running sudo itself.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { KIT, say } from './lib.mjs';
import { MODE_LABEL, findBrowser, findCodex, findNpm, findPython, findSoffice, fontsDir, installHint, mode, pylibDir, which } from './platform.mjs';

let ok = true;
const step = (t) => say(`\n== ${t}`, 'cyan');
const run = (exe, args, opts = {}) => spawnSync(exe, args, { cwd: KIT, stdio: 'inherit', windowsHide: true, ...opts });
const warn = (t) => { say(t, 'yellow'); ok = false; };
const m = mode();

say(`Deck kit setup. Detected: ${MODE_LABEL[m]}.`, 'cyan');

step('Node.js');
say(process.version);
if (Number(process.versions.node.split('.')[0]) < 18) warn(`Node.js 18 or newer is needed. Install it: ${installHint('node')}`);

step('npm packages (exact versions from package-lock.json; uses your own browser, so no browser download)');
const npm = findNpm();
if (!npm) { say(`npm not found. Install Node.js with npm: ${installHint('node')}`, 'red'); process.exit(1); }
const env = { ...process.env, PUPPETEER_SKIP_DOWNLOAD: 'true' };
if (run(npm.exe, [...npm.pre, 'ci', '--no-fund'], { env }).status !== 0) { say('npm ci failed; see the error above.', 'red'); process.exit(1); }
if (run(npm.exe, [...npm.pre, 'audit', '--omit=dev'], { env }).status !== 0) warn('npm audit reported vulnerabilities (listed above). Ask whoever maintains the kit before going on.');

step('Browser');
const browser = findBrowser();
if (browser) say(`Using ${browser} (headless, with a throwaway profile)`);
else warn(`No Chrome, Edge or Chromium found. Install one, then rerun: ${installHint('browser')}`);

step("Python packages (pinned, into this kit's pylib folder for this OS; the build runs python -I and loads only these)");
const python = findPython();
const pylib = pylibDir(KIT);
if (!python) warn(`Python 3 is missing. Install it: ${installHint('python')}`);
else if (spawnSync(python, ['-m', 'pip', '--version'], { stdio: 'ignore' }).status !== 0) warn(`pip is missing for ${python}. Install it: ${installHint('pip')}`);
else {
  // --target writes only into pylib/<platform>; PIP_BREAK_SYSTEM_PACKAGES lets that happen on Linux distributions
  // that mark the system Python "externally managed" (it does not touch the system's packages).
  const r = run(python, ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '--upgrade', '--target', pylib, 'pypdfium2==4.30.0', 'pillow==10.4.0'],
    { env: { ...process.env, PIP_BREAK_SYSTEM_PACKAGES: '1' } });
  if (r.status !== 0) warn('pip install failed; see above.');
  else {
    const code = `import sys; sys.path.insert(0, ${JSON.stringify(pylib)}); import pypdfium2, PIL; print('pypdfium2', pypdfium2.V_PYPDFIUM2, '/ pillow', PIL.__version__, 'in', ${JSON.stringify(path.relative(KIT, pylib))})`;
    if (run(python, ['-I', '-c', code]).status !== 0) warn('The packages in pylib do not import with python -I.');
  }
}

step('LibreOffice (renders the .pptx back to images)');
const soffice = findSoffice();
if (soffice) say(`Found ${soffice}`);
else if (m === 'windows' && which('winget')) {
  say('Installing LibreOffice with winget (about 350 MB)...');
  const r = run(which('winget'), ['install', '-e', '--id', 'TheDocumentFoundation.LibreOffice', '--accept-package-agreements', '--accept-source-agreements']);
  if (r.status !== 0) warn('LibreOffice install failed. Install it from libreoffice.org, then rerun.');
} else warn(`LibreOffice is missing. Install it, then rerun: ${installHint('libreoffice')}`);

step('Font library (12 open-source families) for your user account');
const dest = fontsDir();
fs.mkdirSync(dest, { recursive: true });
const hash = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const reg = m === 'windows' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe') : null;
for (const f of fs.readdirSync(path.join(KIT, 'fonts')).filter((f) => f.toLowerCase().endsWith('.ttf')).sort()) {
  const src = path.join(KIT, 'fonts', f);
  const target = path.join(dest, f);
  if (fs.existsSync(target) && hash(target) === hash(src)) say(`  ${f} (already installed)`);
  else {
    // A font that is installed and in use can't be overwritten. Leave it and say so, rather than renaming or deleting.
    try { fs.copyFileSync(src, target); say(`  ${f}`); }
    catch { say(`  ${f}: a different version is installed and in use; close PowerPoint/LibreOffice and rerun to update it.`, 'yellow'); }
  }
  if (reg) spawnSync(reg, ['add', 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts', '/v', `${path.parse(f).name} (TrueType)`, '/t', 'REG_SZ', '/d', target, '/f'], { stdio: 'ignore', windowsHide: true });
}
if (m === 'linux' || m === 'wsl') {
  const fc = which('fc-cache');
  if (fc) spawnSync(fc, ['-f', dest], { stdio: 'ignore' });
  else warn(`fc-cache not found, so LibreOffice may not see the fonts yet. Install fontconfig: ${installHint('libreoffice')}`);
}
say(`Fonts installed in ${dest}. Close and reopen PowerPoint or LibreOffice if they were open.`);

step('Codex (only needed for npm run run-deck)');
const codex = findCodex();
if (codex) run(codex.exe, [...codex.pre, '--version']);
else warn(`Codex CLI not found. Install it: ${installHint('codex')}`);

if (ok) say('\nSetup complete. Next: npm run doctor', 'green');
else { say('\nSetup finished with items to fix (yellow or red above). Fix them and rerun: npm run setup', 'yellow'); process.exit(1); }
