// Every difference between operating systems lives here, and only here.
//   mode()          'windows' | 'wsl' | 'linux' | 'macos'
//   which(name)     a program on PATH, by absolute path (never the current folder; under WSL never a Windows .exe)
//   findBrowser()   Chrome, Edge or Chromium for this OS (BROWSER_PATH first)
//   findSoffice()   LibreOffice's soffice for this OS (SOFFICE_PATH first)
//   findPython()    Python 3: python on Windows, python3 elsewhere
//   findCodex()     how to start the Codex CLI: { exe, pre, kind } (node + codex.js where possible)
//   findNpm()       how to run npm without a shell: { exe, pre }
//   pylibDir(kit)   this OS's pinned Python packages: <kit>/pylib/<platform> (the Python steps use the same rule)
//   fontsDir()      where setup installs the deck fonts for this user
//   installHint(x)  the exact install command for x on this OS
//   showCommand()   a command line for people to read or paste, quoted for this OS's usual shell
// Under WSL the kit uses only Linux programs: a Windows .exe reached through interop runs outside WSL, with
// Windows paths and Windows sandbox rules, so it is never picked, even when Windows puts it on PATH.
import fs from 'fs';
import os from 'os';
import path from 'path';

const isWin = process.platform === 'win32';

let modeCache = null;
export function mode() {
  if (modeCache) return modeCache;
  if (isWin) modeCache = 'windows';
  else if (process.platform === 'darwin') modeCache = 'macos';
  else {
    let v = '';
    try { v = fs.readFileSync('/proc/version', 'utf8'); } catch {}
    modeCache = process.env.WSL_DISTRO_NAME || /microsoft/i.test(v) ? 'wsl' : 'linux';
  }
  return modeCache;
}

export const MODE_LABEL = { windows: 'native Windows', wsl: 'WSL2 (Linux programs only)', linux: 'Linux', macos: 'macOS' };

// On Windows, CreateProcess searches the current folder before PATH; turn that off for everything started from here.
if (isWin) process.env.NoDefaultCurrentDirectoryInExePath = '1';

// A path the kit may run under WSL: a Linux file, not a Windows program reached through /mnt/<drive>.
function linuxOnly(p) {
  return !(mode() === 'wsl' && (/\.exe$/i.test(p) || /^\/mnt\/[a-z]\//i.test(p)));
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

function isExecutable(p) {
  if (!isFile(p)) return false;
  if (isWin) return true;
  try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; }
}

// A program on PATH, by absolute path. Relative PATH entries (including ".") are skipped, so nothing is ever
// picked up from the current folder. On Windows, `exts` lists the extensions to try (default .exe only:
// .cmd and .bat would need cmd.exe, which the kit never uses).
export function which(name, { exts = ['.exe'] } = {}) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter((d) => d && path.isAbsolute(d));
  const names = isWin && !path.extname(name) ? exts.map((e) => name + e) : [name];
  for (const d of dirs) {
    if (!linuxOnly(d.endsWith('/') ? d : d + '/')) continue;
    for (const n of names) {
      const p = path.join(d, n);
      if (isExecutable(p) && linuxOnly(p)) return p;
    }
  }
  return null;
}

const firstExisting = (list) => list.find((p) => isExecutable(p) && linuxOnly(p)) || null;

export function findBrowser() {
  const env = process.env.BROWSER_PATH;
  if (env && isFile(env) && linuxOnly(env)) return env;
  const m = mode();
  if (m === 'windows') {
    return firstExisting([
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ]);
  }
  if (m === 'macos') {
    return firstExisting([
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ]);
  }
  // Linux and WSL. Snap packages are a last resort: their confinement can block reading the deck folder.
  return firstExisting(['/opt/google/chrome/chrome', '/opt/microsoft/msedge/msedge'])
    || ['google-chrome-stable', 'google-chrome', 'microsoft-edge-stable', 'microsoft-edge', 'chromium', 'chromium-browser'].map((n) => which(n)).find(Boolean)
    || null;
}

// Which browser findBrowser() picks first, for doctor's message.
export function browserKind(p) {
  if (!p) return null;
  return /edge/i.test(p) ? 'Edge' : /chromium/i.test(p) ? 'Chromium' : 'Chrome';
}

export function findSoffice() {
  const env = process.env.SOFFICE_PATH;
  if (env && isFile(env) && linuxOnly(env)) return env;
  const m = mode();
  if (m === 'windows') {
    return firstExisting(['C:\\Program Files\\LibreOffice\\program\\soffice.exe', 'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe'])
      || which('soffice');
  }
  if (m === 'macos') return firstExisting(['/Applications/LibreOffice.app/Contents/MacOS/soffice']) || which('soffice');
  return which('soffice') || which('libreoffice') || firstExisting(['/usr/lib/libreoffice/program/soffice', '/opt/libreoffice/program/soffice']);
}

export function findPython() {
  if (isWin) return which('python');
  return which('python3') || which('python');
}

// Node itself: the one running this script.
export const nodeExe = process.execPath;

// How to run npm without a shell (npm on Windows is npm.cmd, which would need cmd.exe).
// Under "npm run", npm tells us its own script in npm_execpath.
export function findNpm() {
  const cands = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].filter(Boolean);
  const js = cands.find((p) => /npm-cli\.js$/.test(p) && isFile(p));
  if (js) return { exe: nodeExe, pre: [js] };
  const bin = isWin ? null : which('npm');
  return bin ? { exe: bin, pre: [] } : null;
}

// How to start the Codex CLI by absolute path, never through a shell:
//  - an npm install: run its codex.js with this Node (Windows: codex.cmd's folder; elsewhere: the codex symlink's target);
//  - a standalone install: the codex (or codex.exe) binary itself.
export function findCodex() {
  if (isWin) {
    const cmd = which('codex', { exts: ['.cmd'] });
    if (cmd) {
      const js = path.join(path.dirname(cmd), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
      if (isFile(js)) return { exe: nodeExe, pre: [js], kind: `npm install (${js})` };
    }
    const exe = which('codex');
    return exe ? { exe, pre: [], kind: `standalone (${exe})` } : null;
  }
  const bin = which('codex');
  if (!bin) return null;
  let real = bin;
  try { real = fs.realpathSync(bin); } catch {}
  if (real.endsWith('.js') && linuxOnly(real)) return { exe: nodeExe, pre: [real], kind: `npm install (${real})` };
  return linuxOnly(real) ? { exe: real, pre: [], kind: `standalone (${real})` } : null;
}

export function pylibDir(kit) {
  return path.join(kit, 'pylib', process.platform);
}

export function fontsDir() {
  const m = mode();
  if (m === 'windows') return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'Windows', 'Fonts');
  if (m === 'macos') return path.join(os.homedir(), 'Library', 'Fonts');
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'fonts', 'deck-kit');
}

// Linux package manager, from /etc/os-release.
export function linuxFamily() {
  let t = '';
  try { t = fs.readFileSync('/etc/os-release', 'utf8'); } catch {}
  const ids = (t.match(/^(ID|ID_LIKE)=(.*)$/gm) || []).join(' ').toLowerCase();
  if (/fedora|rhel|centos/.test(ids)) return 'dnf';
  if (/arch/.test(ids)) return 'pacman';
  return 'apt';   // Debian, Ubuntu, and the default guess
}

// The exact command that installs `what` on this OS.
export function installHint(what) {
  const m = mode();
  if (m === 'windows') {
    return {
      node: 'winget install -e --id OpenJS.NodeJS.LTS',
      python: 'winget install -e --id Python.Python.3.12',
      libreoffice: 'winget install -e --id TheDocumentFoundation.LibreOffice',
      browser: 'winget install -e --id Google.Chrome',
      codex: 'npm install -g @openai/codex',
      'codex-login': 'codex login',
      pip: 'python -m ensurepip --upgrade',
      npm: 'npm run setup',
    }[what];
  }
  if (m === 'macos') {
    return {
      node: 'brew install node@22',
      python: 'brew install python@3.12',
      libreoffice: 'brew install --cask libreoffice',
      browser: 'brew install --cask google-chrome',
      codex: 'npm install -g @openai/codex',
      'codex-login': 'codex login',
      pip: 'python3 -m ensurepip --upgrade',
      npm: 'npm run setup',
    }[what];
  }
  const fam = linuxFamily();
  const pkg = (apt, dnf, pac) => (fam === 'dnf' ? `sudo dnf install -y ${dnf}` : fam === 'pacman' ? `sudo pacman -S --needed ${pac}` : `sudo apt-get install -y ${apt}`);
  return {
    node: fam === 'apt'
      ? 'curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs'
      : pkg('nodejs', 'nodejs npm', 'nodejs npm'),
    python: pkg('python3', 'python3', 'python'),
    pip: pkg('python3-pip', 'python3-pip', 'python-pip'),
    libreoffice: pkg('--no-install-recommends libreoffice-impress fontconfig', 'libreoffice-impress fontconfig', 'libreoffice-fresh fontconfig'),
    browser: fam === 'apt'
      ? 'curl -fsSLo /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb && sudo apt-get install -y /tmp/chrome.deb'
      : fam === 'dnf' ? 'sudo dnf install -y https://dl.google.com/linux/direct/google-chrome-stable_current_x86_64.rpm' : 'sudo pacman -S --needed chromium',
    codex: 'npm install -g @openai/codex   (if npm needs sudo for -g: sudo npm install -g @openai/codex)',
    'codex-login': 'codex login',
    npm: 'npm run setup',
  }[what];
}

// A command line for people to read or paste: PowerShell quoting on Windows, POSIX shell quoting elsewhere.
export function showCommand(exe, args = []) {
  const q = isWin
    ? (a) => (/^[\w./:\\=-]+$/.test(a) ? a : `'${a.replace(/'/g, "''")}'`)
    : (a) => (/^[\w./:=@-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`);
  return [exe, ...args].map(q).join(' ');
}

// How to run one of the kit's commands, for messages ("npm run run-deck -- -Deck q3").
export function kitCommand(script, args = []) {
  return `npm run ${script}${args.length ? ' -- ' + args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ') : ''}`;
}

// Symbolic links, and on Windows also junctions (Node reports both through lstat).
export function isLink(p) {
  try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; }
}

// File names compare case-insensitively on Windows and (by default) on macOS.
export const samePath = (a, b) => (isWin || process.platform === 'darwin' ? a.toLowerCase() === b.toLowerCase() : a === b);
