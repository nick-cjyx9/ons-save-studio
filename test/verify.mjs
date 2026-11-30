// node app/test/verify.mjs <gameDir>
import fs from 'node:fs';
import path from 'node:path';
import { groupScriptFiles, OnsProject } from '../app/lib/ons.js';
import { buildSave, readSaveInfo, patchSavePosition } from '../app/lib/save.js';

const dir = process.argv[2] ?? '.';
const files = fs
  .readdirSync(dir)
  .filter((n) => /^\d{1,2}\.txt$/i.test(n))
  .map((n) => ({ name: n, bytes: new Uint8Array(fs.readFileSync(path.join(dir, n))) }));
const ordered = groupScriptFiles(files);
console.log('script files:', ordered.map((f) => f.name).join(', '));
const t0 = Date.now();
const p = new OnsProject(ordered);
console.log('parse ms:', Date.now() - t0);
console.log('total lines:', p.lineCount, 'labels:', p.labels.length, 'texts:', p.texts.length);
console.log('config:', p.config, 'arrayDims:', p.arrayDims);
for (const f of p.files) console.log(' ', f.name, f.enc, 'lines', f.startLine, '..', f.endLine - 1);

const line = 713;
console.log('line', line, 'text:', JSON.stringify(p.lineText(line)));
console.log('label@line:', p.labelAtLine(line)?.name);
const e = p.texts[3];
console.log('sample text entry:', e);

const savePath = path.join(dir, 'save1.dat');
if (fs.existsSync(savePath)) {
  const sb = new Uint8Array(fs.readFileSync(savePath));
  const info = readSaveInfo(sb);
  console.log('save info:', info, 'engine line text:', JSON.stringify(p.lineText(info.line)));
  const patched = patchSavePosition(sb, 1900, 0);
  console.log('patched info:', readSaveInfo(patched), 'text:', JSON.stringify(p.lineText(1900)).slice(0, 40));
}

const fresh = buildSave({ line: 900, vars: p.config.global_border, arrayDims: p.arrayDims, version: 200, screen: p.config.screen });
fs.writeFileSync('/tmp/fresh200.dat', fresh);
console.log('fresh 2.00 save bytes:', fresh.length, 'info:', readSaveInfo(fresh));
const fresh209 = buildSave({ line: 900, vars: p.config.global_border, arrayDims: p.arrayDims, version: 209, screen: p.config.screen });
fs.writeFileSync('/tmp/fresh209.dat', fresh209);
console.log('fresh 2.09 save bytes:', fresh209.length, 'info:', readSaveInfo(fresh209));
