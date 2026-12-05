// Creates a new, self-contained deck folder in decks/<Name>. A deck is one content file plus one design.
//
// The model:  brief  ->  structure  ->  content  ->  deck (content + design)
//   briefs/<brief>/<brief>-brief.md            what the person wants to say (and briefs/<brief>/assets/ for images)
//   standards/structures/<structure>.md        a reusable talk structure: slide types, order, rules
//   content/<brief>/<...>-content.md           slide text and notes for one brief in one structure; its first lines
//                                              name both: "Brief: ..." and "Structure: ..."
//   designs/<look>/design.md                   a reusable look
//   decks/<name>/deck.json                     names the deck's brief, structure, content and design
// One brief can have many content files (in its own content/<brief>/ folder). A different brief always gets
// different content: a content file must live in the folder of the brief it names.
//
//   npm run new-deck -- -Name q3-review -Content q3-review -Design navy-rust
//       build a deck from finished content: content/q3-review/ (one file), or content/q3-review/<file>.md, or a path
//   npm run new-deck -- -Name q3-review -Brief q3-review -Structure reflection-talk
//       start from the brief: the agent writes the content in that structure (without -Structure it picks one)
//   ... -Design <look>               reuse a design from designs/ (without it, the agent designs a new look)
//   ... -Direction "calm, editorial" steer a new design (ignored with -Design)
//   ... -Assets <folder>             images to use as given; default: briefs/<brief>/assets if it exists
// Then build it with npm run run-deck -- -Deck <Name>. After a deck made from a brief is done, keep its content
// with npm run save-content -- -Deck <Name>.
import fs from 'fs';
import path from 'path';
import { KIT, die, header, parseArgs, readText, rel, say, writeJson, writeUtf8, copyDir } from './lib.mjs';
import { kitCommand } from './platform.mjs';

const a = parseArgs(process.argv.slice(2), { Name: '', Content: '', Brief: '', Structure: '', Design: '', Direction: 'your choice.', Assets: '', Example: 'cobalt-slate' });
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const toPath = (kitRel) => path.join(KIT, ...kitRel.split('/'));

if (!a.Name) die('Give the deck a name: -Name <name>, for example -Name q3-review.');
if (!/^[a-z0-9][a-z0-9-]*$/.test(a.Name)) die('Name must be lowercase letters, digits and dashes, for example q3-review.');
if (!!a.Content === !!a.Brief) die('Give exactly one of -Brief (notes on what to say) or -Content (finished slide text).');
const deck = path.join(KIT, 'decks', a.Name);
if (fs.existsSync(deck)) die(`decks/${a.Name} already exists. Pick another name, or continue it with ${kitCommand('run-deck', ['-Deck', a.Name])}.`);

// A file path; or a folder name in briefs/ or content/ (one .md file in it, or <name>-<suffix>.md); or "<folder>/<file>".
function find(f, top, suffix) {
  if (isFile(f)) return path.resolve(f);
  const direct = path.join(KIT, top, ...f.split(/[\\/]/));
  if (isFile(direct)) return direct;
  if (isFile(direct + '.md')) return direct + '.md';
  const folder = isDir(f) ? path.resolve(f) : direct;
  if (isDir(folder)) {
    const leaf = path.basename(folder);
    const p = path.join(folder, `${leaf}-${suffix}.md`);
    if (isFile(p)) return p;
    const md = fs.readdirSync(folder).filter((n) => n.endsWith('.md') && n !== 'README.md' && isFile(path.join(folder, n)));
    if (md.length === 1) return path.join(folder, md[0]);
    die(`${top}/${leaf} has ${md.length} .md files. Name one: -${top === 'briefs' ? 'Brief' : 'Content'} ${leaf}/<file>`);
  }
  die(`Not found: ${f}. Put it in ${top}/<name>/, or give a file path.`);
}

let briefPath = null, contentPath = null, structurePath = null;
if (a.Content) {
  contentPath = find(a.Content, 'content', 'content');
  const b = header(contentPath, 'Brief');
  const s = header(contentPath, 'Structure');
  if (!b) die(`${rel(contentPath)} must name its brief on a line 'Brief: briefs/<brief>/<brief>-brief.md' (see content/README.md).`);
  if (!s) die(`${rel(contentPath)} must name its structure on a line 'Structure: standards/structures/<name>.md' or 'Structure: none'.`);
  briefPath = toPath(b);
  if (!isFile(briefPath)) die(`The brief named in ${rel(contentPath)} doesn't exist: ${b}`);
  const briefFolder = path.basename(path.dirname(briefPath));
  const contentFolder = path.basename(path.dirname(contentPath));
  if (briefFolder !== contentFolder) die(`${rel(contentPath)} names the brief of '${briefFolder}' but lives in content/${contentFolder}/. Content belongs to one brief: keep it in content/${briefFolder}/.`);
  if (s !== 'none') {
    structurePath = toPath(s);
    if (!isFile(structurePath)) die(`The structure named in ${rel(contentPath)} doesn't exist: ${s}`);
  }
  if (a.Structure) say('-Structure is ignored with -Content: the content names its own structure.', 'yellow');
} else {
  briefPath = find(a.Brief, 'briefs', 'brief');
  if (a.Structure) {
    structurePath = path.join(KIT, 'standards', 'structures', `${a.Structure}.md`);
    if (!isFile(structurePath)) {
      const choices = fs.readdirSync(path.join(KIT, 'standards', 'structures')).filter((n) => n.endsWith('.md') && n !== 'README.md').map((n) => n.replace(/\.md$/, ''));
      die(`No structure called '${a.Structure}'. Choices: ${choices.join(', ')}`);
    }
  }
}
let assets = a.Assets;
if (!assets) {
  const auto = path.join(path.dirname(briefPath), 'assets');
  if (isDir(auto)) assets = auto;
}

let designPath = null;
if (a.Design) {
  designPath = path.join(KIT, 'designs', a.Design, 'design.md');
  if (!isFile(designPath)) die(`No design called '${a.Design}'. Choices: ${fs.readdirSync(path.join(KIT, 'designs')).filter((n) => isDir(path.join(KIT, 'designs', n))).join(', ')}`);
}
let assetsPath = null;
if (assets) {
  if (!isDir(assets)) die(`Assets folder not found: ${assets}`);
  assetsPath = path.resolve(assets);
  const bad = fs.readdirSync(assetsPath).filter((n) => isFile(path.join(assetsPath, n)) && !['.png', '.jpg', '.jpeg', '.svg'].includes(path.extname(n).toLowerCase()));
  if (bad.length) die(`Assets must be .png, .jpg or .svg: ${bad.join(', ')}`);
}
// design-example.md shows the agent the level of detail a design needs. Default: cobalt-slate; if that design was
// renamed or removed, the first design in designs/ serves instead.
let examplePath = path.join(KIT, 'designs', a.Example, 'design.md');
if (!isFile(examplePath)) {
  const first = fs.readdirSync(path.join(KIT, 'designs')).sort().find((n) => isFile(path.join(KIT, 'designs', n, 'design.md')));
  if (!first) die('No design in designs/ to show as an example. Add one (see designs/README.md).');
  if (a.__given.has('Example')) say(`No design called '${a.Example}'; using designs/${first} as the example.`, 'yellow');
  examplePath = path.join(KIT, 'designs', first, 'design.md');
}

fs.mkdirSync(deck);
// The deck gets the fonts (the browser may load only files inside the deck folder) and the agent's build command:
// build-deck.mjs runs the kit's own build directly, and request-build.mjs is its bridge fallback. The build itself
// always runs the kit's own tools from the kit folder, never a copy in the deck.
fs.mkdirSync(path.join(deck, 'tools'));
for (const f of ['build-deck.mjs', 'request-build.mjs']) fs.copyFileSync(path.join(KIT, 'tools', f), path.join(deck, 'tools', f));
copyDir(path.join(KIT, 'fonts'), path.join(deck, 'fonts'));
// Standards and inputs.
fs.copyFileSync(path.join(KIT, 'standards', 'deck-agent.md'), path.join(deck, 'AGENTS.md'));
for (const f of ['quality-spec.md', 'rubric.md', 'design-template.md', 'layout-guide.md', 'diagram-checklist.md', 'diagram-specs.md']) fs.copyFileSync(path.join(KIT, 'standards', f), path.join(deck, f));
copyDir(path.join(KIT, 'standards', 'quality-bar'), path.join(deck, 'quality-bar'));
fs.copyFileSync(examplePath, path.join(deck, 'design-example.md'));
fs.copyFileSync(briefPath, path.join(deck, 'brief.md'));
if (contentPath) fs.copyFileSync(contentPath, path.join(deck, 'content.md'));
if (structurePath) fs.copyFileSync(structurePath, path.join(deck, 'structure.md'));
// From a brief with no -Structure, the agent picks one. It works only inside the deck folder, so it gets the kit's
// structures here, in structures/ (AGENTS.md, Step 0).
if (a.Brief && !structurePath) {
  fs.mkdirSync(path.join(deck, 'structures'));
  for (const f of fs.readdirSync(path.join(KIT, 'standards', 'structures')).filter((n) => n.endsWith('.md'))) fs.copyFileSync(path.join(KIT, 'standards', 'structures', f), path.join(deck, 'structures', f));
}
fs.copyFileSync(path.join(KIT, 'standards', 'diagram-reference.png'), path.join(deck, 'diagram-reference.png'));
if (designPath) fs.copyFileSync(designPath, path.join(deck, 'design.md'));
if (assetsPath) {
  fs.mkdirSync(path.join(deck, 'assets'));
  for (const f of fs.readdirSync(assetsPath)) if (isFile(path.join(assetsPath, f))) fs.copyFileSync(path.join(assetsPath, f), path.join(deck, 'assets', f));
}

// deck.json: what this deck is made of. brief, content and design are always paths in the kit (a file the agent
// writes is in the deck folder until it is saved); structure is a path, "none", or null while the agent still picks
// one. "pending" lists what is not yet saved to the kit's own folders, and what saves it: save-content (content, and
// structure from the content's Structure line) and save-design (design).
const pending = [];
if (!contentPath) pending.push('content');
if (a.Brief && !structurePath) pending.push('structure');
if (!designPath) pending.push('design');
const manifest = {
  brief: rel(briefPath),
  structure: structurePath ? rel(structurePath) : a.Content ? 'none' : null,
  content: contentPath ? rel(contentPath) : `decks/${a.Name}/content.md`,
  design: designPath ? rel(designPath) : `decks/${a.Name}/design.md`,
};
if (pending.length) manifest.pending = pending;
writeJson(path.join(deck, 'deck.json'), manifest);

// The prompt for Codex.
let prompt;
if (a.Brief) {
  prompt = readText(path.join(KIT, 'prompts', 'from-brief.txt')).replace('{{DIRECTION}}', a.Direction);
  if (designPath) prompt += "Use the design already in design.md: don't write directions.md or change the look, except to fix a real design problem as AGENTS.md allows.\n";
} else if (designPath) {
  prompt = readText(path.join(KIT, 'prompts', 'use-design.txt'));
} else {
  prompt = readText(path.join(KIT, 'prompts', 'new-design.txt')).replace('{{DIRECTION}}', a.Direction);
}
writeUtf8(path.join(deck, 'prompt.txt'), prompt);

const from = a.Brief ? `from the brief ${manifest.brief}` : `from ${manifest.content}`;
const look = designPath ? `design: ${a.Design}` : `new design, direction: ${a.Direction}`;
say(`Created decks/${a.Name} (${from}; ${look}). See decks/${a.Name}/deck.json.`, 'green');
say(`Next: ${kitCommand('run-deck', ['-Deck', a.Name])}`);
