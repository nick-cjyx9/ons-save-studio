// offline check: flow graph + route guessing against the real script
import fs from 'node:fs';
import { groupScriptFiles, OnsProject } from '../app/lib/ons.js';

const dir = process.argv[2] ?? 'E:/dev/my-collections/ONS_KIDFansClub_近月少女的礼仪';
const files = fs
  .readdirSync(dir)
  .filter((n) => /^\d{1,2}\.txt$/i.test(n))
  .map((n) => ({ name: n, bytes: new Uint8Array(fs.readFileSync(`${dir}/${n}`)) }));
const p = new OnsProject(groupScriptFiles(files));

const kinds = {};
for (const [, es] of p.successors) for (const e of es) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
console.log('labels', p.labels.length, 'edges', kinds, 'subroutines', p.callTargets.size);
console.log('labels without incoming flow edge (roots):',
  p.labels.filter((l) => !p.inDegree.get(l.index) && !p.callTargets.has(l.index)).map((l) => l.name).slice(0, 12).join(' '));

function agg(group) {
  const a = { labels: group.length, lines: 0, chars: 0, dialogue: new Map(), charsByName: new Map() };
  for (const l of group) {
    a.lines += l.stats.lines;
    a.chars += l.stats.chars;
    for (const [k, v] of l.stats.dialogue) a.dialogue.set(k, (a.dialogue.get(k) ?? 0) + v);
    for (const [k, v] of l.stats.charsByName) a.charsByName.set(k, (a.charsByName.get(k) ?? 0) + v);
  }
  return a;
}

console.log('\n=== guess by label prefix (sanity check)');
for (const prefix of ['l_c', 'l_l', 'l_u', 'l_h', 'l_y', 'l_yaas', 'l_haas', 'l_aeon', 'l_as_']) {
  const group = p.labels.filter((l) => l.name.startsWith(prefix) && l.stats.lines > 0);
  if (!group.length) continue;
  const a = agg(group);
  const g = p.guessRoute(a);
  console.log(
    prefix.padEnd(8),
    `${String(a.labels).padStart(3)}L ${String(a.lines).padStart(6)}lines`,
    '=>',
    g.main ? `${g.main.name} ${(g.confidence * 100).toFixed(0)}% (lift ${g.main.lift.toFixed(2)})` : '主线/共通',
    '| top:',
    g.candidates.map((c) => `${c.name}:${(c.share * 100).toFixed(0)}%/x${c.lift.toFixed(1)}`).join('  '),
  );
}

console.log('\n=== flow chain from *start');
const start = p.labelByName.get('start');
const chain = p.chainFrom(start.index);
console.log('chain length', chain.length, chain.map((i) => p.labels[i].name).join(' → '));
const last = chain[chain.length - 1];
const s = p.statsOf(last);
const g = p.guessRoute(s);
console.log('subtree at chain end:', s.labels, 'labels', s.lines, 'lines', s.terminals, 'terminals', '=>', g.main?.name ?? '主线/共通');

console.log('\n=== choices reachable');
for (const l of p.labels) {
  const es = p.flowEdges(l.index).filter((e) => e.kind === 'choice');
  if (!es.length) continue;
  const st = p.statsOf(l.index);
  const gg = p.guessRoute(st);
  console.log(`${l.name} @${l.line}:`, es.flatMap((e) => e.options.map((o) => `「${o.text}」→*${o.label}`)).join(' | '), '=> overall', gg.main?.name ?? '共通');
  for (const e of es) for (const o of e.options) {
    const so = p.statsOf(o.target);
    const go = p.guessRoute(so);
    console.log(`    · ${o.text} → *${o.label}: ${so.labels}L ${so.lines}lines => ${go.main ? go.main.name + ' ' + (go.confidence * 100).toFixed(0) + '%' : '共通'}`);
  }
}
