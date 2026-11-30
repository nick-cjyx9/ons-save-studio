import { groupScriptFiles, OnsProject } from './lib/ons.js';
import { buildSave, patchSavePosition, SAVE_VERSIONS } from './lib/save.js';
import { makeZip } from './lib/zip.js';

const $ = (id) => document.getElementById(id);
/* 手机端列表行高更大，需与 style.css 中 .ln 的高度同步 */
const mqMobile = window.matchMedia('(max-width: 900px)');
let ROW_H = mqMobile.matches ? 56 : 46;
const PAD = 36;
const SVGNS = 'http://www.w3.org/2000/svg';
const NODE_W = 212;
const NODE_H = 56;
const H_GAP = 34;
const V_GAP = 104;
const PILL_H = 24;

const charW = (ch) => (/[\u2e80-\u9fff\uff00-\uffef\u3000-\u303f]/.test(ch) ? 11.5 : 6.6);
const textW = (s) => [...s].reduce((a, ch) => a + charW(ch), 0);

const state = {
  project: null,
  scripts: [], // File[]
  extras: [], // {name, bytes}
  root: null,
  nodeIndex: new Map(),
  activeNode: null,
  lines: [],
  sel: null, // {line, text, name, kind}
  zoom: 1,
  rootIdx: null,
  baseSave: null,
};

const els = {
  graph: $('graph'),
  canvas: $('canvas'),
  hint: $('hint'),
  panel: $('panel'),
  pName: $('pName'),
  pMeta: $('pMeta'),
  pList: $('pList'),
  pOpts: $('pOpts'),
  pSearch: $('pSearch'),
  pClose: $('pClose'),
  slotSel: $('slotSel'),
  modeSel: $('modeSel'),
  baseBtn: $('baseBtn'),
  basePicker: $('basePicker'),
  exportBtn: $('exportBtn'),
  status: $('status'),
  selInfo: $('selInfo'),
  gameName: $('gameName'),
  rootSel: $('rootSel'),
  dlg: $('dlg'),
  dlgTarget: $('dlgTarget'),
  dlgFiles: $('dlgFiles'),
  dlgOk: $('dlgOk'),
  dlgCancel: $('dlgCancel'),
  extraPicker: $('extraPicker'),
};

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const nf = (v) => v.toLocaleString('zh-CN');
const isScript = (n) => /^\d{1,2}\.txt$/i.test(n);
const isDat = (n) => /\.dat$/i.test(n);

/* ================= 载入 ================= */

async function loadFiles(fileList) {
  const all = [...fileList];
  state.scripts = all.filter((f) => isScript(f.name));
  if (!state.scripts.length) return setStatus('没有剧本文件', true);

  const payload = [];
  for (const f of state.scripts) payload.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  const ordered = groupScriptFiles(payload);
  const dir = state.scripts[0].webkitRelativePath.split('/')[0] || '';

  const t0 = performance.now();
  const p = new OnsProject(ordered, { encoding: $('encSel').value });
  const ms = Math.round(performance.now() - t0);
  state.project = p;
  state.sel = null;
  state.baseSave = null;
  state.rootIdx = null;
  state.extras = [];
  els.graph.dataset.zoomed = '';

  // 顺带收下同目录的 save*.dat（做底板用）
  for (const f of all) if (isDat(f.name) && f.size < 8 << 20) await addExtra(f);

  state.gameLabel = dir || 'ONS';
  els.gameName.textContent = dir || 'ONS';
  els.hint.hidden = true;
  $('status').textContent = `${p.labels.length} 节点 · ${nf(p.texts.length)} 台词 · ${nf(p.lineCount)} 行 · ${ms}ms`;
  els.slotSel.innerHTML = '';
  for (let i = 1; i <= p.saveSlots; i++) els.slotSel.append(new Option(`槽位 ${i}`, String(i)));
  els.modeSel.innerHTML = `<option value="fresh">新档</option><option value="patch">底板</option>`;
  els.baseBtn.hidden = els.modeSel.value !== 'patch';

  fillRoots(p);
  syncActionsScroll();
  buildGraph();
  render();
  closePanel();
}

async function addExtra(file) {
  if (file.size > 64 << 20) return setStatus(`${file.name} 太大，跳过`, true);
  if (state.extras.some((e) => e.name === file.name)) return;
  state.extras.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
  if (isDat(file.name) && !state.baseSave) state.baseSave = { name: file.name, bytes: state.extras.at(-1).bytes };
}

function fillRoots(p) {
  const sel = els.rootSel;
  sel.innerHTML = '';
  const add = (idx, text) => sel.append(new Option(text, String(idx)));
  add(p.labelByName.get('start')?.index ?? 0, '全部');

  // 第一个选项（主线 / Append 等入口）
  const firstChoice = p.labels.find((l) => l.stats.lines === 0 && p.flowEdges(l.index).some((e) => e.kind === 'choice'));
  if (firstChoice) {
    const a = p.choiceAnalysis(firstChoice.index) ?? [];
    for (const o of a) add(o.option.target, o.option.text);
  }

  // 真正的线路分歧（独占内容占多数、体量够大），按角色去重
  const best = new Map();
  for (const l of p.labels) {
    for (const a of p.choiceAnalysis(l.index) ?? []) {
      const g = a.guess.main;
      if (!g) continue;
      const ratio = a.all.lines ? a.own.lines / a.all.lines : 0;
      if (a.own.lines < 1000 || ratio < 0.5) continue;
      const prev = best.get(g.name);
      if (!prev || g.share > prev.g.share) best.set(g.name, { a, g });
    }
  }
  for (const { a, g } of [...best.values()].sort((x, y) => y.g.share - x.g.share)) add(a.option.target, g.name);

  sel.value = String(p.labelByName.get('l_c00_01a')?.index ?? p.routeRoots()[0]?.label.index ?? 0);
  // 目标标签缺失时避免变成「无选中」的空白下拉
  if (!sel.value) sel.selectedIndex = 0;
}

els.rootSel.onchange = () => {
  state.rootIdx = +els.rootSel.value;
  buildGraph();
  els.graph.dataset.zoomed = '';
  render();
  closePanel();
};

/* ================= 线路图结构 ================= */

function buildGraph() {
  const p = state.project;
  state.nodeIndex.clear();
  let seq = 0;

  const seg = (startIdx, depth, parent, edgeText, path) => {
    const { chain, stop } = p.chainFrom(startIdx, { stopAtConverge: true });
    const stats = p.statsOfSet(new Set(chain));
    const guess = p.guessRoute(stats);
    const node = { id: seq++, chain, stop, depth, parent, edgeText, stats, guess, children: [], weak: null };
    state.nodeIndex.set(node.id, node);
    const tail = p.labels[stop.labelIndex ?? chain[chain.length - 1].index];
    const seen = new Set([...path, ...chain]);

    if (stop.kind === 'choice') {
      const analysis = p.choiceAnalysis(tail.index) ?? [];
      const strong = analysis.some((a) => a.own.lines >= 1000 && a.own.lines / Math.max(1, a.all.lines) >= 0.5);
      if (strong) {
        node.kind = 'branch';
        for (const a of analysis) {
          if (seen.has(a.option.target)) {
            node.children.push({ id: seq++, kind: 'loop', text: `↩ ${p.labels[a.option.target].name}`, depth: depth + 1, parent: node, edgeText: a.option.text, children: [], stats: a.all, guess: a.guess });
            continue;
          }
          const child = seg(a.option.target, depth + 1, node, a.option.text, seen);
          child.optionStats = a;
          node.children.push(child);
        }
      } else {
        node.kind = 'conv';
        node.weak = analysis;
        const conv = p.choiceConvergence(analysis);
        if (conv != null && !seen.has(conv)) node.children.push(seg(conv, depth + 1, node, null, seen));
      }
    } else if (stop.kind === 'converge') {
      node.kind = 'conv';
      if (!seen.has(tail.index)) node.children.push(seg(tail.index, depth + 1, node, null, seen));
    } else if (stop.kind === 'branch') {
      node.kind = 'branch';
      for (const e of p.flowEdges(tail.index).filter((x) => x.kind !== 'choice')) {
        if (seen.has(e.target)) continue;
        node.children.push(seg(e.target, depth + 1, node, `${e.kind} ▸`, seen));
      }
    } else {
      node.kind = 'end';
    }
    return node;
  };

  const preferred =
    state.rootIdx ?? p.labelByName.get('l_c00_01a')?.index ?? p.routeRoots()[0]?.label.index ?? p.labelByName.get('start')?.index ?? 0;
  state.root = seg(preferred, 0, null, null, new Set());
}

/* ================= SVG 布局与绘制 ================= */

function layoutTree(root) {
  let cursor = 0;
  const place = (n) => {
    n.y = n.depth * (NODE_H + V_GAP);
    if (!n.children.length) {
      n.x = cursor;
      cursor += NODE_W + H_GAP;
      return;
    }
    for (const c of n.children) place(c);
    const first = n.children[0];
    const last = n.children[n.children.length - 1];
    n.x = (first.x + last.x) / 2;
  };
  place(root);
  return cursor - H_GAP;
}

function hue(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

function render() {
  const p = state.project;
  if (!p) return;
  const svg = els.graph;
  svg.innerHTML = '';
  const totalW = layoutTree(state.root);

  const defs = document.createElementNS(SVGNS, 'defs');
  defs.innerHTML = `<marker id="arw" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#31465a"/></marker>`;
  svg.append(defs);

  const g = document.createElementNS(SVGNS, 'g');
  svg.append(g);

  const maxDepth = (function d(n) {
    return n.children.length ? 1 + Math.max(...n.children.map(d)) : 0;
  })(state.root);
  const W = totalW + PAD * 2;
  const H = (maxDepth + 1) * NODE_H + maxDepth * V_GAP + PAD * 2;
  const px = (n) => n.x + PAD;
  const py = (n) => n.y + PAD;

  const pills = [];
  for (const n of state.nodeIndex.values()) {
    n.children.forEach((c, i) => {
      const x1 = px(n) + NODE_W / 2;
      const y1 = py(n) + NODE_H;
      const x2 = px(c) + NODE_W / 2;
      const y2 = py(c);
      const my = y1 + (y2 - y1) * 0.52;
      const path = document.createElementNS(SVGNS, 'path');
      path.setAttribute('d', `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`);
      path.setAttribute('class', 'edge' + (c.edgeText ? ' isopt' : ''));
      path.setAttribute('marker-end', 'url(#arw)');
      g.append(path);
      if (c.edgeText) pills.push({ n, c, i, x: (x1 + x2) / 2, y: my });
    });
  }
  for (const pl of pills) drawOptionPill(g, pl);
  for (const n of state.nodeIndex.values()) drawNode(g, n, px, py);

  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.dataset.w = W;
  svg.dataset.h = H;
  if (!svg.dataset.zoomed) {
    const fit = Math.min(1, (els.canvas.clientWidth - 28) / W);
    state.zoom = Math.max(0.4, fit);
    svg.dataset.zoomed = '1';
  }
  applyZoom(false);
}

function applyZoom(keepCenter) {
  const svg = els.graph;
  const W = +svg.dataset.w || 1000;
  const H = +svg.dataset.h || 1000;
  const z = state.zoom;
  const oldW = svg.clientWidth || 1;
  const oldH = svg.clientHeight || 1;
  const cx = (els.canvas.scrollLeft + els.canvas.clientWidth / 2) / oldW;
  const cy = (els.canvas.scrollTop + els.canvas.clientHeight / 2) / oldH;
  svg.style.width = `${Math.round(W * z)}px`;
  svg.style.height = `${Math.round(H * z)}px`;
  if (keepCenter) {
    els.canvas.scrollLeft = cx * W * z - els.canvas.clientWidth / 2;
    els.canvas.scrollTop = cy * H * z - els.canvas.clientHeight / 2;
  }
}

function drawOptionPill(g, { n, c, i, x, y }) {
  const raw = c.edgeText.replace(/\s+/g, ' ').trim();
  const label = raw.length > 16 ? raw.slice(0, 16) + '…' : raw;
  const isChoice = n.kind === 'branch' && c.optionStats;
  const w = 26 + textW(label) + 12;
  const grp = document.createElementNS(SVGNS, 'g');
  grp.setAttribute('class', 'pill' + (isChoice ? ' choice' : ''));
  grp.setAttribute('transform', `translate(${Math.round(x - w / 2)},${Math.round(y - PILL_H / 2)})`);
  grp.innerHTML = `<rect width="${w}" height="${PILL_H}" rx="${PILL_H / 2}"></rect><circle cx="13" cy="${PILL_H / 2}" r="7"></circle><text class="num" x="13" y="${PILL_H / 2 + 3.6}" text-anchor="middle">${i + 1}</text><text class="lbl" x="25" y="${PILL_H / 2 + 4}">${esc(label)}</text>`;
  const t = document.createElementNS(SVGNS, 'title');
  const g2 = c.guess?.main;
  t.textContent = `${raw}\n${nf(c.stats?.lines ?? 0)} 句${g2 ? ` · 猜：${g2.name} ${(g2.share * 100).toFixed(0)}%` : ''}`;
  grp.prepend(t);
  grp.addEventListener('click', (e) => {
    e.stopPropagation();
    openNode(c.id);
  });
  g.append(grp);
}

/** 段落开头第一句台词，用来当节点标题 */
function firstLineOf(n) {
  const p = state.project;
  if (!n.chain) return null;
  for (const idx of n.chain) {
    for (const line of p.labels[idx].texts) {
      const t = p.texts[p.textIndexByLine.get(line)];
      if (t && t.text) return t;
    }
  }
  return null;
}

function drawNode(g, n, px, py) {
  const group = document.createElementNS(SVGNS, 'g');
  group.setAttribute('class', `node ${n.kind}`);
  group.dataset.id = n.id;
  if (state.activeNode === n.id) group.classList.add('active');
  group.setAttribute('transform', `translate(${px(n)},${py(n)})`);

  group.innerHTML += `<rect class="box" width="${NODE_W}" height="${NODE_H}" rx="11"></rect>`;

  const p = state.project;
  const first = p.labels[n.chain ? n.chain[0] : 0];
  const fl = firstLineOf(n);
  const raw = n.kind === 'loop' ? n.text : fl ? `${fl.name ? fl.name + '：' : ''}${fl.text}` : n.kind === 'end' ? '（无台词）' : '';
  const reserve = n.kind === 'end' || n.weak ? 50 : 24;
  const avail = NODE_W - 24 - reserve;
  let short = raw || (first ? first.name : '');
  if (textW(short) > avail) {
    while (short.length > 1 && textW(short + '…') > avail) short = short.slice(0, -1);
    short += '…';
  }

  const title = document.createElementNS(SVGNS, 'text');
  title.setAttribute('x', 12);
  title.setAttribute('y', 23);
  title.textContent = short;
  group.append(title);

  const sub = document.createElementNS(SVGNS, 'text');
  sub.setAttribute('x', 12);
  sub.setAttribute('y', 40);
  sub.setAttribute('class', 'sub');
  const lines = n.stats?.lines ?? 0;
  const g2 = n.guess?.main;
  const guessLabel = g2 ? `${g2.name.slice(0, 5)} ${(g2.share * 100).toFixed(0)}%` : n.weak ? '' : '';
  sub.textContent = `${nf(lines)} 句${guessLabel ? ' · ' + guessLabel : ''}`;
  group.append(sub);

  if (n.kind === 'end' || n.weak) {
    const tag = document.createElementNS(SVGNS, 'rect');
    tag.setAttribute('class', 'tag');
    tag.setAttribute('x', NODE_W - 44);
    tag.setAttribute('y', 9);
    tag.setAttribute('width', 34);
    tag.setAttribute('height', 15);
    tag.setAttribute('rx', 5);
    group.append(tag);
    const t = document.createElementNS(SVGNS, 'text');
    t.setAttribute('x', NODE_W - 27);
    t.setAttribute('y', 20);
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('class', 'tagt');
    t.textContent = n.kind === 'end' ? 'END' : `◇${n.weak.length}`;
    group.append(t);
  } else if (g2) {
    const bar = document.createElementNS(SVGNS, 'rect');
    bar.setAttribute('x', NODE_W - 6);
    bar.setAttribute('y', 11);
    bar.setAttribute('width', 3.5);
    bar.setAttribute('height', NODE_H - 22);
    bar.setAttribute('rx', 2);
    bar.setAttribute('fill', `hsl(${hue(g2.name)} 78% 72%)`);
    group.append(bar);
  }

  const tip = [];
  if (n.chain) tip.push(`*${first.name}${n.chain.length > 1 ? ` … *${p.labels[n.chain.at(-1)].name}` : ''}`);
  if (n.chain) tip.push(`${n.chain.length} 标签 · ${nf(lines)} 句`);
  if (g2) tip.push(`猜：${g2.name} 占对白 ${(g2.share * 100).toFixed(0)}%（全局 ×${g2.lift.toFixed(1)}）`);
  if (n.weak) tip.push(`选项：${n.weak.map((a) => a.option.text).join(' / ')}`);
  tip.push('点击查看对话');
  const ttl = document.createElementNS(SVGNS, 'title');
  ttl.textContent = tip.join('\n');
  group.prepend(ttl);

  group.addEventListener('click', (e) => {
    e.stopPropagation();
    openNode(n.id);
  });
  g.append(group);
}

/* 拖拽平移（滚动容器，仅鼠标；触屏走原生滚动）+ Ctrl 滚轮缩放 */
let drag = null;
els.canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  if (e.target.closest('.node') || e.target.closest('.pill') || e.target.closest('#zoom')) return;
  drag = { x: e.clientX, y: e.clientY, l: els.canvas.scrollLeft, t: els.canvas.scrollTop };
  els.canvas.classList.add('dragging');
});
els.canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  els.canvas.scrollLeft = drag.l - (e.clientX - drag.x);
  els.canvas.scrollTop = drag.t - (e.clientY - drag.y);
});
els.canvas.addEventListener('pointerup', () => {
  drag = null;
  els.canvas.classList.remove('dragging');
});
els.canvas.addEventListener('pointercancel', () => {
  drag = null;
  els.canvas.classList.remove('dragging');
});
els.canvas.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    state.zoom = Math.min(2, Math.max(0.4, state.zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
    applyZoom(true);
  },
  { passive: false },
);

$('zoom').onclick = (e) => {
  const z = e.target.dataset.z;
  if (!z) return;
  if (z === 'fit') {
    state.zoom = Math.min(1, (els.canvas.clientWidth - 28) / (+els.graph.dataset.w || 1));
  } else {
    state.zoom = Math.min(2, Math.max(0.4, state.zoom * (z === 'in' ? 1.15 : 0.87)));
  }
  applyZoom(z !== 'fit');
};


/* ================= 面板：对话列表 ================= */

function openNode(id) {
  const n = state.nodeIndex.get(id);
  if (!n || !n.chain) return;
  const p = state.project;
  state.activeNode = id;
  state.lines = [];
  for (const idx of n.chain) {
    for (const line of p.labels[idx].texts) {
      const t = p.texts[p.textIndexByLine.get(line)];
      if (t) state.lines.push({ line: t.line, name: t.name, text: t.text, label: p.labels[idx].name, kind: 'text' });
    }
  }
  const first = p.labels[n.chain[0]];
  const last = p.labels[n.chain[n.chain.length - 1]];
  els.pName.textContent = `*${first.name}`;
  els.pMeta.textContent = `${first.line}–${last.endLine - 1} · ${nf(n.stats.lines)} 句`;
  els.panel.hidden = false;
  document.body.classList.add('panel-open');
  $('search').value = '';
  els.pSearch.hidden = state.lines.length < 40;
  els.pSearch.value = '';
  els.sel = state.lines.length ? state.lines[0] : null;
  state.sel = els.sel;
  drawList();
  drawOptions(n);
  updateFooter();
  render();
}

function drawOptions(n) {
  const box = els.pOpts;
  box.innerHTML = '';
  const p = state.project;
  const kids = n.children.filter((c) => c.edgeText);
  if (!kids.length) return;
  kids.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'opt';
    const g = c.guess?.main;
    b.innerHTML = `<span class="n">${i + 1}</span>${esc(c.edgeText)}<span class="g">${g ? `${esc(g.name)} ${(g.share * 100).toFixed(0)}%` : `${nf(c.stats?.lines ?? 0)} 句`}</span>`;
    b.onclick = () => openNode(c.id);
    box.append(b);
  });
}

function closePanel() {
  els.panel.hidden = true;
  els.panel.style.transform = '';
  els.panel.style.opacity = '';
  els.panel.style.transition = '';
  document.body.classList.remove('panel-open');
  state.activeNode = null;
  state.lines = [];
  state.sel = null;
  els.pOpts.innerHTML = '';
  updateFooter();
  render();
}

function filteredLines() {
  const q = els.pSearch.value.trim().toLowerCase();
  if (!q) return state.lines;
  return state.lines.filter((l) => l.text.toLowerCase().includes(q) || l.name.toLowerCase().includes(q));
}

let current = [];
function drawList() {
  current = filteredLines();
  const el = els.pList;
  const pad = 8;
  const first = Math.max(0, Math.floor(el.scrollTop / ROW_H) - pad);
  const last = Math.min(current.length, Math.ceil((el.scrollTop + el.clientHeight) / ROW_H) + pad);
  const spacer = document.createElement('div');
  spacer.style.height = `${current.length * ROW_H}px`;
  const block = document.createElement('div');
  block.style.position = 'absolute';
  block.style.inset = '0 0 auto 0';
  const q = els.pSearch.value.trim();
  for (let i = first; i < last; i++) {
    const l = current[i];
    const d = document.createElement('div');
    d.className = 'ln' + (state.sel && state.sel.line === l.line ? ' sel' : '');
    d.style.top = `${i * ROW_H}px`;
    d.innerHTML = `<span class="num">${l.line}</span><span class="who">${esc(l.name)}</span><span class="txt">${hl(l.text, q)}</span>`;
    d.onclick = () => {
      state.sel = l;
      els.selInfo.textContent = `第 ${l.line} 行 · ${l.label}`;
      drawList();
      updateFooter();
    };
    block.append(d);
  }
  spacer.append(block);
  el.innerHTML = '';
  el.append(spacer);
  el.onscroll = (() => {
    let raf = 0;
    return () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(drawList);
    };
  })();
}

function hl(text, q) {
  const s = esc(text);
  if (!q) return s;
  const i = s.toLowerCase().indexOf(esc(q).toLowerCase());
  return i < 0 ? s : s.slice(0, i) + '<mark>' + s.slice(i, i + q.length) + '</mark>' + s.slice(i + q.length);
}

els.pSearch.oninput = () => {
  els.pList.scrollTop = 0;
  drawList();
};
els.pClose.onclick = closePanel;

/* 移动端：底部抽屉下拉关闭 */
const phead = document.querySelector('.phead');
let sheetDrag = null;
phead.addEventListener('pointerdown', (e) => {
  if (!mqMobile.matches || e.target.closest('.icon')) return;
  sheetDrag = { id: e.pointerId, y: e.clientY, dy: 0 };
  phead.setPointerCapture?.(e.pointerId);
  els.panel.style.transition = 'none';
});
phead.addEventListener('pointermove', (e) => {
  if (!sheetDrag || e.pointerId !== sheetDrag.id) return;
  sheetDrag.dy = Math.max(0, e.clientY - sheetDrag.y);
  els.panel.style.transform = `translateY(${sheetDrag.dy}px)`;
});
const endSheetDrag = () => {
  if (!sheetDrag) return;
  const { dy } = sheetDrag;
  sheetDrag = null;
  if (dy > 64) {
    // 滑过阈值：先滑出再收起
    els.panel.style.transition = 'transform 0.16s ease, opacity 0.16s ease';
    els.panel.style.transform = 'translateY(100%)';
    els.panel.style.opacity = '0';
    setTimeout(closePanel, 150);
  } else {
    els.panel.style.transition = 'transform 0.18s ease';
    els.panel.style.transform = '';
  }
};
phead.addEventListener('pointerup', endSheetDrag);
phead.addEventListener('pointercancel', endSheetDrag);

/* 横竖屏切换 / 窗口变化：同步行高与缩放 */
let resizeTimer = 0;
const syncMetrics = () => {
  const next = mqMobile.matches ? 56 : 46;
  if (next !== ROW_H) {
    ROW_H = next;
    if (state.lines.length) drawList();
  }
  syncActionsScroll();
  if (state.project) applyZoom(true);
};
mqMobile.addEventListener('change', syncMetrics);
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(syncMetrics, 160);
});

/* 手机端工具栏溢出时显示右侧渐隐提示 */
const actionsEl = document.querySelector('.actions');
function syncActionsScroll() {
  const over = actionsEl.scrollWidth - actionsEl.clientWidth;
  actionsEl.classList.toggle('can-scroll', over > 2);
  actionsEl.classList.toggle('at-end', over > 2 && actionsEl.scrollLeft >= over - 2);
}
actionsEl.addEventListener('scroll', syncActionsScroll, { passive: true });
syncActionsScroll();

els.modeSel.onchange = () => {
  els.baseBtn.hidden = els.modeSel.value !== 'patch';
  updateFooter();
};
els.basePicker.onchange = async (e) => {
  if (e.target.files[0]) {
    const f = e.target.files[0];
    await addExtra(f);
    state.baseSave = { name: f.name, bytes: state.extras.find((x) => x.name === f.name).bytes };
    updateFooter();
  }
};

function updateFooter() {
  const ok = !!state.sel && (els.modeSel.value === 'fresh' || !!state.baseSave);
  els.exportBtn.disabled = !ok;
  els.selInfo.textContent = state.sel ? `第 ${state.sel.line} 行 · ${state.sel.label}` : '';
}

/* ================= 导出 zip ================= */

els.exportBtn.onclick = () => {
  const p = state.project;
  const sel = state.sel;
  if (!p || !sel) return;
  const slot = +els.slotSel.value;
  const name = `save${slot}.dat`;
  let bytes;
  if (els.modeSel.value === 'patch') {
    if (!state.baseSave) return;
    bytes = patchSavePosition(state.baseSave.bytes, sel.line, 0);
  } else {
    bytes = buildSave({
      line: sel.line,
      version: 208,
      vars: p.config.global_border,
      arrayDims: p.arrayDims,
      screen: p.config.screen,
    });
  }
  const generated = { name, bytes, generated: true };

  els.dlgTarget.textContent = `${name} · 第 ${sel.line} 行 · ${nf(bytes.length)} B · 2.08`;
  const list = [generated, ...state.extras.filter((f) => f.name !== name)];
  els.dlgFiles.innerHTML = '';
  for (const f of list) {
    const row = document.createElement('label');
    row.className = 'fitem';
    row.innerHTML = `<input type="checkbox" checked value="${esc(f.name)}" /><span>${esc(f.name)}${f.generated ? ' *' : ''}</span><span class="sz">${nf(f.bytes.length)} B</span>`;
    row.dataset.name = f.name;
    els.dlgFiles.append(row);
  }
  els.dlg._files = list;
  els.dlg.showModal();
};

$('dlgCancel').onclick = () => els.dlg.close();
$('dlgOk').onclick = async () => {
  const chosen = new Set([...els.dlgFiles.querySelectorAll('input:checked')].map((i) => i.value));
  const files = els.dlg._files.filter((f) => chosen.has(f.name));
  if (!files.length) return;
  const blob = makeZip(files.map((f) => ({ name: f.name, data: f.bytes })));
  const slot = els.slotSel.value;
  const base = (state.gameLabel || 'ons').replace(/[\/:*?"<>|]/g, '_');
  const dl = `${base}-save${slot}.zip`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = dl;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  els.dlg.close();
  setStatus(`已导出 ${dl}（${files.length} 个文件）`);
};

els.extraPicker.onchange = async (e) => {
  for (const f of e.target.files) await addExtra(f);
  els.dlgFiles.innerHTML += '';
  // 刷新列表
  const currentNames = new Set([...els.dlgFiles.querySelectorAll('input')].map((i) => i.value));
  const list = els.dlg._files;
  for (const f of state.extras) {
    if (currentNames.has(f.name)) continue;
    list.push(f);
    const row = document.createElement('label');
    row.className = 'fitem';
    row.innerHTML = `<input type="checkbox" checked value="${esc(f.name)}" /><span>${esc(f.name)}</span><span class="sz">${nf(f.bytes.length)} B</span>`;
    els.dlgFiles.append(row);
  }
};

/* ================= 其它 ================= */

function setStatus(msg, warn) {
  els.status.textContent = msg;
  els.status.style.color = warn ? 'var(--warn, #fbbf24)' : '';
}

$('dirPicker').onchange = (e) => loadFiles(e.target.files);
$('filePicker').onchange = (e) => loadFiles(e.target.files);
$('encSel').onchange = () => state.scripts.length && loadFiles(state.scripts);


window.addEventListener('dragover', (e) => {
  e.preventDefault();
});
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  const items = [...(e.dataTransfer.items || [])];
  const files = [];
  const walk = (entry) =>
    new Promise((res) => {
      if (entry.isFile) entry.file((f) => { files.push(f); res(); }, res);
      else if (entry.isDirectory) {
        const rd = entry.createReader();
        const all = [];
        const read = () => rd.readEntries(async (ents) => {
          if (!ents.length) { for (const x of all) await walk(x); res(); return; }
          all.push(...ents);
          read();
        }, res);
        read();
      } else res();
    });
  for (const it of items) {
    const entry = it.webkitGetAsEntry?.();
    if (entry) await walk(entry);
  }
  const list = files.length ? files : [...(e.dataTransfer.files || [])];
  if (list.some((f) => isScript(f.name))) loadFiles(list);
  else for (const f of list) await addExtra(f);
});

let searchTimer = 0;
$('search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const q = $('search').value.trim();
    if (!q) {
      if (state.activeNode != null) openNode(state.activeNode);
      else closePanel();
      return;
    }
    openSearch(q);
  }, 130);
});

function openSearch(q) {
  const p = state.project;
  if (!p) return;
  const needle = q.toLowerCase();
  const lines = [];
  for (const t of p.texts) {
    if (!t.text.toLowerCase().includes(needle) && !t.name.toLowerCase().includes(needle)) continue;
    lines.push({ line: t.line, name: t.name, text: t.text, label: t.label, kind: 'text' });
    if (lines.length >= 5000) break;
  }
  state.lines = lines;
  state.sel = lines[0] ?? null;
  state.activeNode = null;
  els.pName.textContent = `搜索 "${q}"`;
  els.pMeta.textContent = `${lines.length}${lines.length >= 5000 ? '+' : ''} 条`;
  els.panel.hidden = false;
  document.body.classList.add('panel-open');
  els.pSearch.hidden = true;
  els.pOpts.innerHTML = '';
  drawList();
  updateFooter();
  render();
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.panel.hidden) closePanel();
});

// 背景樱花花瓣
(function petals() {
  const box = document.getElementById('petals');
  if (!box || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const n = 9;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('span');
    p.className = 'petal';
    const s = 7 + Math.random() * 8;
    p.style.left = `${Math.random() * 100}%`;
    p.style.width = `${s}px`;
    p.style.height = `${s}px`;
    p.style.animationDuration = `${18 + Math.random() * 18}s`;
    p.style.animationDelay = `${-Math.random() * 26}s`;
    p.style.opacity = `${0.18 + Math.random() * 0.28}`;
    box.append(p);
  }
})();

window.onsState = state;
