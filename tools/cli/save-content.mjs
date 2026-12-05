// Keeps the content an agent wrote from a brief: copies decks/<Deck>/content.md into the folder of its brief,
// content/<brief>/<As>-content.md, and completes the deck's deck.json: "content" points at the saved file and
// "structure" is set from the content's own Structure line.
//   npm run save-content -- -Deck q3-review
//   ... -As q3-review-short          the file name (default: the deck's name)
// A deck made from saved content (new-deck -Content) already has its content in content/; this refuses it.
import fs from 'fs';
import path from 'path';
import { KIT, die, header, parseArgs, readText, say, writeJson } from './lib.mjs';

const a = parseArgs(process.argv.slice(2), { Deck: '', As: '' });
if (!a.Deck) die('Give the deck: -Deck <name>.');
const as = a.As || a.Deck;
if (!/^[a-z0-9][a-z0-9-]*$/.test(as)) die('Name must be lowercase letters, digits and dashes.');
const dir = path.join(KIT, 'decks', a.Deck);
const src = path.join(dir, 'content.md');
const jsonPath = path.join(dir, 'deck.json');
if (!fs.existsSync(src)) die(`decks/${a.Deck} has no content.md yet.`);
if (!fs.existsSync(jsonPath)) die(`decks/${a.Deck} has no deck.json.`);
const m = JSON.parse(readText(jsonPath));
if (String(m.content || '').startsWith('content/')) die(`decks/${a.Deck} was made from ${m.content}, which is already saved. Nothing to do.`);
const brief = header(src, 'Brief');
if (!brief) die(`decks/${a.Deck}/content.md has no 'Brief:' line at the top.`);
if (brief !== m.brief) die(`content.md names the brief ${brief}, but deck.json says ${m.brief}.`);
const structure = header(src, 'Structure');
if (!structure) die(`decks/${a.Deck}/content.md has no 'Structure:' line at the top (a path in standards/structures/, or none).`);
if (structure !== 'none' && !fs.existsSync(path.join(KIT, ...structure.split('/')))) die(`content.md names the structure ${structure}, which doesn't exist in the kit.`);
const briefFolder = path.basename(path.dirname(path.join(KIT, ...brief.split('/'))));
const destDir = path.join(KIT, 'content', briefFolder);
const dest = path.join(destDir, `${as}-content.md`);
if (fs.existsSync(dest)) die(`content/${briefFolder}/${as}-content.md already exists. Pick another name with -As.`);
fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(src, dest);
m.content = `content/${briefFolder}/${as}-content.md`;
m.structure = structure;
if (m.pending) {
  m.pending = m.pending.filter((p) => p !== 'content' && p !== 'structure');
  if (!m.pending.length) delete m.pending;
}
writeJson(jsonPath, m);
say(`Saved content/${briefFolder}/${as}-content.md; decks/${a.Deck}/deck.json points at it (structure: ${structure}).`, 'green');
