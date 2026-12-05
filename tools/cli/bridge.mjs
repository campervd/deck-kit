// The build bridge on its own. Agents build with `node tools/build-deck.mjs`, which runs the build directly; only an
// agent whose browser can't start (Codex's Windows sandbox) needs this. Then start it in a normal terminal and leave
// it open:   npm run bridge          (or: npm run bridge -- -Deck <name>, to serve one deck)
// While it runs, build-deck.mjs in any decks/<name> folder falls back to it: this window runs the kit's fixed build
// for that deck and the agent gets the result. Ctrl+C to stop.
// It builds only folders directly inside decks/, never follows links or junctions, and runs only the kit's own
// tools/build.mjs (see tools/cli/lib.mjs). It changes nothing else.
import fs from 'fs';
import path from 'path';
import { KIT, die, parseArgs, say, serveBridgeRequests, sleep } from './lib.mjs';
import { isLink } from './platform.mjs';

const a = parseArgs(process.argv.slice(2), { Deck: '' });
if (!fs.existsSync(path.join(KIT, 'node_modules', 'puppeteer'))) die('npm packages missing. Run npm run setup first.');
const decksDir = path.join(KIT, 'decks');
if (isLink(decksDir)) die('decks is a link or junction; refusing to serve it.');

say(`Build bridge for ${decksDir}${a.Deck ? path.sep + a.Deck : ''}. Leave this window open while your agent works; Ctrl+C to stop.`, 'cyan');
let served = 0;
const stamp = () => new Date().toTimeString().slice(0, 8);
while (true) {
  const dirs = fs.readdirSync(decksDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.isSymbolicLink() && (!a.Deck || d.name === a.Deck))
    .map((d) => path.join(decksDir, d.name));
  for (const b of serveBridgeRequests(dirs)) {
    served++;
    const msg = b.refused ? `refused: ${b.refused}` : b.ok ? 'passed' : `failed, ${b.problems} problem(s)`;
    say(`[${stamp()}] build ${served} for decks/${path.basename(b.deck)}: ${msg}`, b.ok ? 'green' : b.refused ? 'red' : 'yellow');
  }
  await sleep(700);
}
