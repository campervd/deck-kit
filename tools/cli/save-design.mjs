// Saves a finished deck's design to designs/<As> so other decks can reuse it with new-deck -Design <As>, and points
// the deck's deck.json at the saved design.
//   npm run save-design -- -Deck q3-review -As calm-editorial
import fs from 'fs';
import path from 'path';
import { KIT, die, parseArgs, readText, say, writeJson } from './lib.mjs';

const a = parseArgs(process.argv.slice(2), { Deck: '', As: '' });
if (!a.Deck || !a.As) die('Give the deck and a name for the look: -Deck <name> -As <look>.');
if (!/^[a-z0-9][a-z0-9-]*$/.test(a.As)) die('Name must be lowercase letters, digits and dashes.');
const dir = path.join(KIT, 'decks', a.Deck);
const src = path.join(dir, 'design.md');
if (!fs.existsSync(src)) die(`decks/${a.Deck} has no design.md yet.`);
const dest = path.join(KIT, 'designs', a.As);
if (fs.existsSync(dest)) die(`designs/${a.As} already exists. Pick another name.`);
fs.mkdirSync(dest);
fs.copyFileSync(src, path.join(dest, 'design.md'));
if (fs.existsSync(path.join(dir, 'directions.md'))) fs.copyFileSync(path.join(dir, 'directions.md'), path.join(dest, 'directions.md'));
// The deck now uses the saved design: point its deck.json at it.
const jsonPath = path.join(dir, 'deck.json');
if (fs.existsSync(jsonPath)) {
  const m = JSON.parse(readText(jsonPath));
  m.design = `designs/${a.As}/design.md`;
  if (m.pending) { m.pending = m.pending.filter((p) => p !== 'design'); if (!m.pending.length) delete m.pending; }
  writeJson(jsonPath, m);
}
const status = path.join(dir, 'out', 'status.md');
const done = fs.existsSync(status) && readText(status).split(/\r?\n/)[0].trim() === 'Status: done';
say(`Saved designs/${a.As} from decks/${a.Deck}${done ? '' : ' (note: that deck is not marked done yet)'}.`, 'green');
