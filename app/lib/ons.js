// ONS (ONScripter) script reader — faithful reimplementation of
// ScriptHandler::openScript / readScriptSub / labelScript line numbering.
export const COMMANDS = new Set(
  (`zenkakko yesnobox windoweffect windowchip windowback wavestop waveloop wave waittimer wait vsp2 vsp voicevol
versionstr usewheel useescspc underline trap transmode transbtn time textspeeddefault textspeed textshow texton textoff
texthide textgosub textcolor textclear textbtnwait texec tateyoko tan tal tablegoto systemcall sub strsph strsp stralias
stop sp_rgb_gradation spstr spreload splitstring split spi spclclk spbtn soundpressplgin skipoff skip sin showlangjp
showlangen shadedistance sevol setwindow3 setwindow2 setwindow setlayer setkinsoku setcursor selnum selgosub selectvoice
selectcolor selectbtnwait select savetime savescreenshot2 savescreenshot savepoint saveon saveoff savenumber savename
savegame2 savegame savefileexist savedir sar rubyon rubyoff roff rnd2 rnd rmode rmenu return resettimer reset repaint
quakey quakex quake puttext prnumclear prnum print pretextgosub playstop playonce play pagetag okcancelbox ofscpy ofscopy
numalias nsadir nsa notif nextcsel next mul msp2 msp mpegplay mp3vol mp3stop mp3save mp3loop mp3fadeout mp3fadein mp3 movl
movie movemousecursor mov9 mov8 mov7 mov6 mov5 mov4 mov3 mov10 mov monocro mode_saya mode_ext mod mid menu_window
menu_full menu_click_page menu_click_def menu_automode menusetwindow menuselectvoice menuselectcolor maxkaisoupage luasub
luacall lsph2sub lsph2add lsph2 lsph lsp2sub lsp2add lsp2 lsp lr_trap lrclick loopbgmstop loopbgm lookbacksp lookbackflush
lookbackcolor lookbackbutton logsp2 logsp locate loadgosub loadgame linepage2 linepage len ld layermessage langjp langen
labellog kinsoku jumpf jumpb kidokuskip kidokumode itoa2 itoa isskip ispage isfull isdown intlimit input indent inc if
humanz humanorder goto gosub globalon getzxc getvoicevol getversion gettimer gettext gettaglog gettag gettab getspsize
getsppos getspmode getsevol getscreenshot getsavestr getret getreg getreadlang getparam2 getparam getpageup getpage
getmp3vol getmousepos getmouseover getmclick getlogtext getlog getinsert getfunction getenter getcursorpos2 getcursorpos
getcursor getcselstr getcselnum getbtntimer getbgmvol game for filelog fileexist existspbtn exec_dll exbtn_d exbtn
erasetextwindow english end effectcut effectblank effect dwavestop dwaveplayloop dwaveplay dwaveloop dwaveload dwave
drawtext drawsp3 drawsp2 drawsp drawfill drawclear drawbg2 drawbg div dim delay defvoicevol defsub defsevol defmp3vol
definereset defaultspeed defaultfont dec date csp2 csp cselgoto cselbtn csel cos cmp clickvoice clickstr click cl chvol
checkpage checkkey cellcheckspbtn cellcheckexbtn cell caption btrans btnwait2 btnwait btntime2 btntime btndown btndef btn
btime bsp break br blt bgmvol bgmstop bgmonce bgmfadeout bgmfadein bgm bgcpy bgcopy bg bexec bdown bdef bcursor bclear
barclear bar avi autosaveoff automode_time automode autoclick atoi arc amsp2 amsp allspresume allsphide allsp2resume
allsp2hide addkinsoku add abssetcursor cselect2 cselect3 cselect4 cspmenu cspcsel endlog getldlocate dwsa nend setwin
vsp_btn0 vsp_btn1 vsp_name0 vsp_name1 vsp_csel0 vsp_csel1 textoff1 name2 namecl face lsps lspsr lspsy amsps amspsy wait2`).split(
    /\s+/,
  ),
);

const CANDIDATE_ENCODINGS = ['utf-8', 'gb18030', 'shift_jis', 'big5'];

const KANA_RE = /[぀-ヿ｡-ﾟ]/;

/** Pick a decoder: fatal UTF-8, then Shift-JIS (only when it really looks Japanese), then GB18030. */
export function detectEncoding(bytes) {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return 'utf-8';
  } catch {}
  try {
    const s = new TextDecoder('shift_jis', { fatal: true }).decode(bytes);
    if (KANA_RE.test(s)) return 'shift_jis';
  } catch {}
  for (const enc of ['gb18030', 'big5', 'shift_jis']) {
    try {
      new TextDecoder(enc, { fatal: true }).decode(bytes);
      return enc;
    } catch {}
  }
  // lossy fallback: fewest replacement characters wins
  let best = 'shift_jis',
    bestBad = Infinity;
  for (const enc of CANDIDATE_ENCODINGS) {
    const s = new TextDecoder(enc).decode(bytes);
    const bad = (s.match(/\ufffd/g) || []).length;
    if (bad < bestBad) {
      bestBad = bad;
      best = enc;
    }
  }
  return best;
}

/** readScriptSub(): CRLF -> LF, drop bare CR, then one extra LF per file. */
export function normalizeBytes(raw) {
  const out = new Uint8Array(raw.length + 1);
  let n = 0,
    cr = false;
  for (let i = 0; i < raw.length; i++) {
    const b = raw[i];
    if (cr && b !== 0x0a) {
      out[n++] = 0x0a;
      cr = false;
    }
    if (b === 0x0d) {
      cr = true;
      continue;
    }
    if (b === 0x0a) cr = false;
    out[n++] = b;
  }
  if (cr) out[n++] = 0x0a;
  out[n++] = 0x0a; // <- the extra newline every ONScripter script file gets
  return out.subarray(0, n);
}

export const SCRIPT_ORDER = (() => {
  const names = [];
  for (let i = 0; i < 100; i++) names.push(`${i}.txt`, `${String(i).padStart(2, '0')}.txt`);
  return names;
})();

/** files: [{name, bytes}] already filtered to the script files, any order. */
export function groupScriptFiles(files) {
  const map = new Map(files.map((f) => [f.name.toLowerCase(), f]));
  const picked = [];
  for (let i = 0; i < 100; i++) {
    for (const pat of [`${i}.txt`, `${String(i).padStart(2, '0')}.txt`]) {
      const f = map.get(pat);
      if (f) {
        picked.push({ ...f, name: pat });
        break;
      }
    }
  }
  return picked;
}

export class OnsProject {
  /** @param {{name:string, bytes:Uint8Array}[]} files script files in engine order */
  constructor(files, opts = {}) {
    this.files = [];
    this.encodingOverride = opts.encoding && opts.encoding !== 'auto' ? opts.encoding : null;
    let startLine = 0;
    this.lineCount = 0;
    for (const f of files) {
      const enc = this.encodingOverride ?? detectEncoding(f.bytes);
      const padded = normalizeBytes(f.bytes);
      const parts = new TextDecoder(enc).decode(padded).split('\n');
      parts.pop(); // phantom created by the trailing LF
      this.files.push({
        name: f.name,
        enc,
        bytes: f.bytes,
        padded,
        lines: parts,
        startLine,
        endLine: startLine + parts.length,
      });
      startLine += parts.length;
    }
    this.lineCount = startLine + 1; // + final empty line
    this._indexLabels();
    this._collectDefsubs();
    this._parseConfig();
    this._parseArrays();
    this._scanLines();
    this._parseFlow();
  }

  fileOf(line) {
    const fs_ = this.files;
    let lo = 0,
      hi = fs_.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (fs_[mid].startLine <= line) lo = mid;
      else hi = mid - 1;
    }
    return fs_[lo];
  }

  lineText(line) {
    const f = this.fileOf(line);
    const i = line - f.startLine;
    return i >= 0 && i < f.lines.length ? f.lines[i] : '';
  }

  _indexLabels() {
    this.labels = [];
    this.labelByName = new Map();
    for (const f of this.files) {
      for (let i = 0; i < f.lines.length; i++) {
        const ln = f.lines[i];
        let p = 0;
        while (p < ln.length && (ln[p] === ' ' || ln[p] === '\t')) p++;
        if (ln[p] !== '*') continue;
        while (ln[p + 1] === '*') p++;
        p++;
        while (p < ln.length && (ln[p] === ' ' || ln[p] === '\t')) p++;
        let name = '';
        while (p < ln.length) {
          const c = ln[p];
          if (!/[A-Za-z0-9_]/.test(c)) break;
          name += c.toLowerCase();
          p++;
        }
        const line = f.startLine + i;
        const entry = { name, line, file: f.name, index: this.labels.length, texts: [], edges: [] };
        this.labels.push(entry);
        if (!this.labelByName.has(name)) this.labelByName.set(name, entry);
      }
    }
    this.labels.sort((a, b) => a.line - b.line);
    this.labels.forEach((l, i) => (l.index = i));
    this.labels.forEach((l, i) => (l.endLine = i + 1 < this.labels.length ? this.labels[i + 1].line : this.lineCount));
  }

  /** current_label_info.start_line + current_line layout of the engine */
  labelAtLine(line) {
    let lo = 0,
      hi = this.labels.length - 1,
      best = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.labels[mid].line <= line) {
        best = this.labels[mid];
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return best;
  }

  _collectDefsubs() {
    this.defsubs = new Set();
    for (const f of this.files)
      for (const ln of f.lines) {
        const m = /^\s*defsub\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(ln);
        if (m) this.defsubs.add(m[1].toLowerCase());
      }
  }

  _parseConfig() {
    // ScriptHandler::readConfiguration()
    const buf = this.files.length ? this.files[0].padded : new Uint8Array(0);
    const cfg = { variable_range: 4096, global_border: 200, screen: [640, 480] };
    let p = 0;
    while (p < buf.length && buf[p] !== 0x3b) p++;
    p++;
    const isSpace = (c) => c === 0x20 || c === 0x09;
    const num = () => {
      let v = 0;
      while (p < buf.length && buf[p] >= 0x30 && buf[p] <= 0x39) v = v * 10 + (buf[p++] - 0x30);
      return v;
    };
    let configFlag = false;
    if (buf[p] === 0x24) {
      configFlag = true;
      p++;
    }
    const str = (n) => String.fromCharCode(...buf.subarray(p, p + n));
    for (;;) {
      while (p < buf.length && isSpace(buf[p])) p++;
      if (p >= buf.length || buf[p] === 0x0a || buf[p] === 0) break;
      if (str(4) === 'mode') {
        p += 4;
        const t = str(4);
        if (t.startsWith('800')) {
          cfg.screen = [800, 600];
          p += 3;
        } else if (t.startsWith('400')) {
          cfg.screen = [400, 300];
          p += 3;
        } else if (t.startsWith('320')) {
          cfg.screen = [320, 240];
          p += 3;
        } else if (t === 'w720') {
          cfg.screen = [1280, 720];
          p += 4;
        } else break;
      } else if (str(5) === 'value' || buf[p] === 0x67 || buf[p] === 0x47) {
        if (buf[p] === 0x67 || buf[p] === 0x47) p++;
        else p += 5;
        while (p < buf.length && isSpace(buf[p])) p++;
        cfg.global_border = num();
      } else if (buf[p] === 0x76 || buf[p] === 0x56) {
        p++;
        while (p < buf.length && isSpace(buf[p])) p++;
        cfg.variable_range = num();
      } else if (buf[p] === 0x73 || buf[p] === 0x53) {
        p++;
        cfg.screen = [num(), cfg.screen[1]];
        while (p < buf.length && (buf[p] === 0x2c || isSpace(buf[p]))) p++;
        cfg.screen[1] = num();
      } else if (buf[p] === 0x6c || buf[p] === 0x4c) {
        p++;
        while (p < buf.length && isSpace(buf[p])) p++;
        while (p < buf.length && buf[p] >= 0x30 && buf[p] <= 0x39) p++;
      } else if (buf[p] !== 0x2c) break;
      while (p < buf.length && isSpace(buf[p])) p++;
      if (!configFlag && buf[p] !== 0x2c) break;
      if (buf[p] === 0x2c) p++;
    }
    cfg.raw = new TextDecoder('ascii').decode(buf.subarray(0, Math.min(buf.length, 40))).split('\n')[0];
    this.config = cfg;
  }

  _parseArrays() {
    const dims = [];
    for (const f of this.files) {
      for (const ln of f.lines) {
        const m = /^\s*dim\s+\?\d+\s*((?:\[\s*\d*\s*\])+)/.exec(ln);
        if (!m) continue;
        // ScriptHandler::declareDim() stores array.dim[i] + 1 — `dim ?1[9]` is 10 elements
        let total = 1;
        for (const d of m[1].match(/\[\s*(\d*)\s*\]/g) || []) {
          const v = parseInt(d.replace(/[^\d]/g, ''), 10);
          total *= (Number.isFinite(v) ? v : 0) + 1;
        }
        dims.push(total);
      }
    }
    this.arrayDims = dims;
    let slots = 9;
    for (const f of this.files)
      for (const ln of f.lines) {
        const m = /^\s*savenumber\s+(\d+)/.exec(ln);
        if (m) {
          slots = +m[1];
          break;
        }
      }
    this.saveSlots = Math.max(1, Math.min(99, slots));
  }

  _scanLines() {
    this.texts = []; // searchable entries
    this.lineMeta = new Array(this.lineCount);
    let cur = null;
    const pushEdge = (label, edge) => {
      if (!label) return;
      label.edges.push(edge);
    };
    for (const f of this.files) {
      for (let i = 0; i < f.lines.length; i++) {
        const line = f.startLine + i;
        const raw = f.lines[i];
        const s = raw.trim();
        if (!s) {
          this.lineMeta[line] = { kind: 'blank' };
          continue;
        }
        if (s[0] === ';') {
          this.lineMeta[line] = { kind: 'comment' };
          continue;
        }
        if (s[0] === '*') {
          const label = this.labelByName.get(s.replace(/^\*+/, '').trim().split(/[^A-Za-z0-9_]/)[0].toLowerCase());
          if (label) cur = label;
          this.lineMeta[line] = { kind: 'label', label: label?.name };
          continue;
        }
        if (s[0] === '!') {
          this.lineMeta[line] = { kind: 'command', cmd: s.split(/\s/)[0] };
          continue;
        }
        const m = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(s);
        const tok = m ? m[1].toLowerCase() : '';
        if (m && (COMMANDS.has(tok) || this.defsubs.has(tok))) {
          const cmd = tok;
          this.lineMeta[line] = { kind: 'command', cmd };
          // branch / jump information
          const csel = /^(cselect2|select|menu_select|selgosub)\b/.exec(cmd);
          if (cmd === 'cselect2' || cmd === 'cselect3' || cmd === 'cselect4') {
            const opts = [];
            const re = /"([^"]*)"\s*,\s*"(\*[^"]*)"/g;
            let mm;
            while ((mm = re.exec(s))) opts.push({ text: mm[1], target: mm[2].slice(1).toLowerCase() });
            if (opts.length) pushEdge(cur, { line, kind: 'choice', options: opts });
          } else {
            const gre = /\b(goto|gosub|jumpf|jumpb|resumaru?tablegoto|cselgoto)\s+(\*?[A-Za-z0-9_]+)/g;
            let mm;
            while ((mm = gre.exec(s))) {
              if (mm[2][0] !== '*') continue;
              pushEdge(cur, {
                line,
                kind: mm[1].toLowerCase(),
                target: mm[2].slice(1).toLowerCase(),
              });
            }
            const lre = /"(\*[A-Za-z0-9_]+)"/g;
            while ((mm = lre.exec(s))) {
              pushEdge(cur, { line, kind: 'label-ref', target: mm[1].slice(1).toLowerCase() });
            }
          }
          continue;
        }
        // text line
        const tag = /^\[(\d+)\|([^|]*)\|([^\]]*)\]/.exec(s);
        const name = tag ? tag[2].trim() : '';
        const voice = tag ? tag[3].trim() : '';
        const text = tag ? s.slice(tag[0].length) : s;
        const entry = {
          line,
          file: f.name,
          name: name === '\u3000' ? '' : name,
          voice,
          text: text.trim(),
          raw: s,
          label: cur?.name ?? '',
        };
        this.texts.push(entry);
        this.lineMeta[line] = { kind: 'text', text: entry };
        if (cur) cur.texts.push(line);
      }
    }
    this.textIndexByLine = new Map(this.texts.map((t, i) => [t.line, i]));
  }

  /* ------------------------------------------------------------------ *
   * 控制流：把「标签」之间的 goto / 条件跳转 / cselect 选项 / 顺序落入
   * 解析成有向图，供线路图与「是谁的个人线」统计使用。
   * ------------------------------------------------------------------ */

  _parseFlow() {
    const target = (raw) => {
      if (!raw) return null;
      const name = raw.replace(/^\*+/, '').toLowerCase();
      return this.labelByName.get(name)?.index ?? null;
    };
    this.successors = new Map(); // labelIndex -> edges
    this.callTargets = new Set();
    this.inDegree = new Map();
    const dialogueTotals = new Map();
    let dialogueAll = 0;

    for (const l of this.labels) {
      // per-label text statistics (dialogue only, narration excluded)
      const per = { lines: 0, chars: 0, dialogue: new Map(), charsByName: new Map() };
      for (const line of l.texts) {
        const t = this.texts[this.textIndexByLine.get(line)];
        if (!t) continue;
        per.lines++;
        per.chars += t.text.length;
        const who = t.name || '';
        if (!who) continue;
        per.dialogue.set(who, (per.dialogue.get(who) ?? 0) + 1);
        per.charsByName.set(who, (per.charsByName.get(who) ?? 0) + t.text.length);
        dialogueTotals.set(who, (dialogueTotals.get(who) ?? 0) + 1);
        dialogueAll++;
      }
      l.stats = per;

      // control flow
      const edges = [];
      const strVars = new Map(); // $N -> "*label"
      let lastXfer = null;
      for (let line = l.line + 1; line < l.endLine; line++) {
        const raw = this.lineText(line);
        const s = raw.trim();
        if (!s || s[0] === ';' || s[0] === '*') continue;
        const isCond = /^if\b/i.test(s);

        const mv = /\bmov\s+\$(\d+)\s*,\s*"([^"]*)"/g;
        let mm;
        while ((mm = mv.exec(s))) if (mm[2][0] === '*') strVars.set(mm[1], mm[2]);

        const m = /^(cselect2|cselect3|cselect4|select|selgosub|menuselect)\b/i.exec(s);
        if (m && /^cselect/.test(m[1].toLowerCase())) {
          const opts = [];
          const re = /"([^"]*)"\s*,\s*"\s*(\*[A-Za-z0-9_]+)"/g;
          let o;
          while ((o = re.exec(s))) {
            const idx = target(o[2]);
            if (idx != null) opts.push({ text: o[1], target: idx, label: this.labels[idx].name });
          }
          if (opts.length) {
            edges.push({ kind: 'choice', line, options: opts });
            lastXfer = { kind: 'choice' };
          }
          continue;
        }

        const re = /\b(goto|jumpf|jumpb|gosub)\s+(\*?[A-Za-z0-9_]+|\$\d+)/gi;
        let g;
        while ((g = re.exec(s))) {
          const verb = g[1].toLowerCase();
          const operand = g[2];
          let idx = null;
          if (operand[0] === '$') {
            const ref = strVars.get(operand.slice(1));
            if (ref) idx = target(ref);
          } else idx = target(operand);
          if (idx == null) continue;
          if (verb === 'gosub') {
            edges.push({ kind: 'call', line, target: idx });
            this.callTargets.add(idx);
            continue;
          }
          if (isCond) {
            edges.push({ kind: 'cond', line, target: idx });
          } else {
            edges.push({ kind: verb, line, target: idx });
            lastXfer = { kind: verb, target: idx };
          }
        }
        if (/^(return|end|stop|reset)([^A-Za-z0-9_]|$)/i.test(s)) lastXfer = { kind: 'end' };
      }
      const next = this.labels[l.index + 1];
      if (!lastXfer && next && next.line >= l.endLine - 1) edges.push({ kind: 'fall', line: l.endLine, target: next.index });
      this.successors.set(l.index, edges);
      for (const e of edges) {
        if (e.kind === 'call') continue;
        this.inDegree.set(e.target, (this.inDegree.get(e.target) ?? 0) + 1);
      }
    }
    this.dialogueTotals = dialogueTotals;
    this.dialogueAll = dialogueAll;
  }

  /** successors that are part of the story flow (subroutine calls excluded) */
  flowEdges(labelIndex) {
    return (this.successors.get(labelIndex) ?? []).filter((e) => e.kind !== 'call');
  }

  /** 所有「选项指向的目标标签」——作为流程图起点候选 */
  routeRoots() {
    const seen = new Set();
    const out = [];
    for (const l of this.labels) {
      for (const e of this.flowEdges(l.index)) {
        if (e.kind !== 'choice') continue;
        for (const o of e.options) {
          if (seen.has(o.target)) continue;
          seen.add(o.target);
          out.push({ label: this.labels[o.target], text: o.text, from: l.name });
        }
      }
    }
    return out.sort((a, b) => a.label.line - b.label.line);
  }

  /** Every label reachable from a label (cycle safe). */
  reachSet(labelIndex) {
    const seen = new Set();
    const stack = [labelIndex];
    while (stack.length) {
      const idx = stack.pop();
      if (idx == null || seen.has(idx)) continue;
      seen.add(idx);
      for (const e of this.flowEdges(idx)) {
        if (e.kind === 'choice') for (const o of e.options) stack.push(o.target);
        else stack.push(e.target);
      }
    }
    return seen;
  }

  /** Aggregate per-label statistics for a set of labels. */
  statsOfSet(set) {
    const acc = { labels: 0, lines: 0, chars: 0, dialogue: new Map(), charsByName: new Map(), terminals: 0, labelSet: set };
    for (const idx of set) {
      const l = this.labels[idx];
      if (!l) continue;
      acc.labels++;
      acc.lines += l.stats.lines;
      acc.chars += l.stats.chars;
      for (const [k, v] of l.stats.dialogue) acc.dialogue.set(k, (acc.dialogue.get(k) ?? 0) + v);
      for (const [k, v] of l.stats.charsByName) acc.charsByName.set(k, (acc.charsByName.get(k) ?? 0) + v);
      if (!this.flowEdges(idx).length) acc.terminals++;
    }
    return acc;
  }

  /** Option-by-option analysis of a choice: exclusive content, full reach, convergence. */
  choiceAnalysis(labelIndex) {
    const edge = this.flowEdges(labelIndex).find((e) => e.kind === 'choice');
    if (!edge) return null;
    const sets = edge.options.map((o) => this.reachSet(o.target));
    return edge.options.map((o, i) => {
      const own = new Set([...sets[i]].filter((x) => !sets.some((s, j) => j !== i && s.has(x))));
      const ownStats = this.statsOfSet(own);
      const allStats = this.statsOfSet(sets[i]);
      const guessStats = ownStats.lines >= 30 ? ownStats : allStats;
      return {
        option: o,
        own: ownStats,
        all: allStats,
        guess: this.guessRoute(guessStats),
        shared: sets.some((s, j) => j !== i && sets[j].has(o.target)),
      };
    });
  }

  /** 选项之后最先汇合到的标签（所有选项都能到达、且行号最小的那个） */
  choiceConvergence(analysis) {
    if (!analysis?.length) return null;
    let common = null;
    for (const a of analysis) {
      const set = a.all.labelSet;
      common = common ? new Set([...common].filter((x) => set.has(x))) : new Set(set);
    }
    if (!common?.size) return null;
    const targets = new Set(analysis.map((a) => a.option.target));
    let best = null;
    for (const idx of common) {
      if (targets.has(idx)) continue;
      if (best == null || this.labels[idx].line < this.labels[best].line) best = idx;
    }
    return best;
  }

  /** Aggregate statistics of everything reachable from a label (each label counted once). */
  statsOf(labelIndex) {
    const seen = new Set();
    const acc = { labels: 0, lines: 0, chars: 0, dialogue: new Map(), charsByName: new Map(), terminals: 0 };
    const stack = [labelIndex];
    while (stack.length) {
      const idx = stack.pop();
      if (idx == null || seen.has(idx)) continue;
      seen.add(idx);
      const l = this.labels[idx];
      if (!l) continue;
      acc.labels++;
      acc.lines += l.stats.lines;
      acc.chars += l.stats.chars;
      for (const [k, v] of l.stats.dialogue) acc.dialogue.set(k, (acc.dialogue.get(k) ?? 0) + v);
      for (const [k, v] of l.stats.charsByName) acc.charsByName.set(k, (acc.charsByName.get(k) ?? 0) + v);
      const edges = this.flowEdges(idx);
      if (!edges.length) acc.terminals++;
      for (const e of edges) {
        if (e.kind === 'choice') for (const o of e.options) stack.push(o.target);
        else stack.push(e.target);
      }
    }
    acc.labelSet = seen;
    return acc;
  }

  /**
   * 猜测这条分支是谁的个人线：
   * 以「对白行数占比」相对全局的提升度（lift）为权重，兼顾体量，
   * 避免主角/旁白这种到处都出现的角色霸榜。
   */
  guessRoute(stats, topN = 3) {
    const total = [...stats.dialogue.values()].reduce((a, b) => a + b, 0);
    if (!total) return { main: null, candidates: [] };
    const minLines = Math.max(12, Math.round(total * 0.03));
    const cands = [];
    for (const [name, lines] of stats.dialogue) {
      if (lines < minLines) continue;
      const share = lines / total;
      const globalShare = (this.dialogueTotals.get(name) ?? 0) / Math.max(1, this.dialogueAll);
      const lift = globalShare > 0 ? share / globalShare : 0;
      const score = lift * Math.sqrt(lines);
      cands.push({ name, lines, share, lift, score, chars: stats.charsByName.get(name) ?? 0 });
    }
    cands.sort((a, b) => b.score - a.score);
    if (!cands.length) return { main: null, candidates: [], confidence: 0 };
    // 只有「显著高于全局占比 + 体量够 + 明眼压过第二名」才敢认领这条线
    const rivals = cands.filter((c) => c.lift >= 1.4 && c.share >= 0.12 && c.lines >= 25);
    const top = rivals[0] ?? null;
    const rival = rivals[1] ?? null;
    const confidence = top ? top.score / (top.score + (rival?.score ?? 0)) : 0;
    const dominant = top && (!rival || top.score > rival.score * 1.2);
    const main = dominant ? { ...top, confidence } : null;
    return { main, candidates: cands.slice(0, topN), confidence, rival: rival ?? null };
  }

  /**
   * 从一个标签往下走：把单出口的连续段落折叠成一条链，
   * 直到遇到分支/选项/结束。返回链上标签与末端节点。
   */
  chainFrom(labelIndex, opts = {}, limit = 400) {
    const stopAtConverge = opts.stopAtConverge !== false;
    const chain = [];
    const seen = new Set();
    let idx = labelIndex;
    let stop = { kind: 'terminal', labelIndex: null };
    while (idx != null && !seen.has(idx) && chain.length < limit) {
      seen.add(idx);
      chain.push(idx);
      const edges = this.flowEdges(idx);
      if (!edges.length) {
        stop = { kind: 'terminal', labelIndex: idx };
        break;
      }
      const plain = edges.filter((e) => e.kind === 'fall' || e.kind === 'goto');
      if (edges.some((e) => e.kind === 'choice')) {
        stop = { kind: 'choice', labelIndex: idx };
        break;
      }
      if (plain.length !== 1) {
        stop = { kind: 'branch', labelIndex: idx };
        break;
      }
      const nxt = plain[0].target;
      if (seen.has(nxt)) {
        // 自跳/回环：如果这里还有条件跳转（如菜单按钮），把它当分支展开
        const conds = this.flowEdges(idx).filter((e) => e.kind === 'cond');
        stop = conds.length ? { kind: 'branch', labelIndex: idx } : { kind: 'loop', labelIndex: nxt };
        break;
      }
      if (stopAtConverge && (this.inDegree.get(nxt) ?? 0) > 1) {
        // 汇合点：别的分支也会到这里
        stop = { kind: 'converge', labelIndex: nxt };
        break;
      }
      idx = nxt;
    }
    if (chain.length >= limit) stop = { kind: 'limit', labelIndex: stop.labelIndex };
    return { chain, stop };
  }
}

/** Simulated save position for a chosen (label, line): engine stores line + ':' skip count. */
export function positionForLine(project, line, colons = 0) {
  return { line, colon: colons, label: project.labelAtLine(line) };
}
