// Structural reader for ONScripter saves — a transcription of
// ONScripter::loadSaveFile2() (OnscripterYuri / ogapee), used to inspect
// existing saves and to self-check generated ones.

export const MAX_SPRITE_NUM = 1000;
export const MAX_SPRITE2_NUM = 256;
export const MAX_PARAM_NUM = 100;

class Cursor {
  constructor(bytes) {
    this.d = bytes;
    this.p = 0;
  }
  i32() {
    if (this.p + 4 > this.d.length) throw new Error(`save truncated at ${this.p}`);
    const v = (this.d[this.p] | (this.d[this.p + 1] << 8) | (this.d[this.p + 2] << 16) | (this.d[this.p + 3] << 24)) | 0;
    this.p += 4;
    return v;
  }
  u8() {
    if (this.p + 1 > this.d.length) throw new Error(`save truncated at ${this.p}`);
    return this.d[this.p++];
  }
  str() {
    const start = this.p;
    while (this.p < this.d.length && this.d[this.p] !== 0) this.p++;
    if (this.p >= this.d.length) throw new Error(`unterminated string at ${start}`);
    const s = this.d.subarray(start, this.p);
    this.p++;
    return s;
  }
  get bytes() {
    return this.d;
  }
}

const dec = new TextDecoder('shift_jis');

export function readSaveStructure(bytes, opts = {}) {
  const nvars = opts.nvars ?? 1000;
  const dims = opts.arrayDims ?? [];
  const pad = opts.pad ?? {};
  const c = new Cursor(bytes);
  if (String.fromCharCode(...bytes.subarray(0, 3)) !== 'ONS') throw new Error('not an ONScripter save (bad magic)');
  c.p = 3;
  const version = c.u8() * 100 + c.u8();
  const trace = {};
  const mark = (k) => {
    trace[k] = c.p;
    if (opts.debug) console.log('  [read]', k, c.p);
  };

  const out = { version, trace };
  c.i32(); // text engine marker
  out.bold = c.i32() === 1;
  out.shadow = c.i32() === 1;
  c.i32();
  out.rmode = c.i32() === 1;
  out.color = [c.i32(), c.i32(), c.i32()];
  out.cursor = [c.str(), c.str()];
  out.winEffect = c.i32();
  out.winDuration = c.i32();
  out.winImage = c.str();
  out.font = {
    top: [c.i32(), c.i32()],
    num: [c.i32(), c.i32()],
    size: [c.i32(), c.i32()],
    pitch: [c.i32(), c.i32()],
  };
  out.winColor = [c.u8(), c.u8(), c.u8()];
  out.transparent = c.u8() === 0;
  out.waitTime = c.i32();
  out.fontBox = [c.i32(), c.i32(), c.i32(), c.i32()];
  out.fontImage = c.str();
  out.cursorAbs = [c.i32() === 1, c.i32() === 1];
  out.cursorPos = [c.i32(), c.i32(), c.i32(), c.i32()];
  out.bg = c.str();
  out.tachi = [c.str(), c.str(), c.str()];
  out.tachiX = [c.i32(), c.i32(), c.i32()];
  out.tachiY = [c.i32(), c.i32(), c.i32()];
  c.i32();
  c.i32();
  c.i32();
  if (version >= 203) {
    c.i32();
    c.i32();
    c.i32();
  }
  mark('sprites');
  out.sprites = [];
  for (let i = 0; i < MAX_SPRITE_NUM; i++) {
    const name = c.str();
    const x = c.i32();
    const y = c.i32();
    const visible = c.i32() === 1;
    const cell = c.i32();
    const trans = version >= 203 ? c.i32() : 0;
    if (name.length || x || y || cell) out.sprites.push({ i, name, x, y, visible, cell, trans });
  }
  mark('vars');
  out.vars = [];
  for (let i = 0; i < nvars; i++) {
    const num = c.i32();
    const str = c.str();
    if (num || str.length) out.vars.push({ i, num, str });
  }
  const nest = c.i32();
  if (nest !== 0) throw new Error(`unsupported nest info (${nest})`);
  out.monocro = c.i32();
  out.monocroColor = [c.i32(), c.i32(), c.i32()];
  out.nega = c.i32();
  out.midi = c.str();
  out.wave = c.str();
  out.cd = c.i32();
  out.loopFlags = [c.i32(), c.i32(), c.i32(), c.i32(), c.i32()];
  out.music = c.str();
  out.eraseTextWindow = c.i32();
  c.i32();
  mark('bars');
  for (let i = 0; i < MAX_PARAM_NUM; i++) {
    const j = c.i32();
    if (j) throw new Error('bar info present — not supported');
    for (let k = 0; k < 6; k++) c.i32();
  }
  for (let i = 0; i < MAX_PARAM_NUM; i++) {
    const j = c.i32();
    if (j) throw new Error('prnum info present — not supported');
    for (let k = 0; k < 5; k++) c.i32();
  }
  c.i32();
  c.i32();
  c.i32();
  out.btndef = c.str();
  mark('arrays');
  out.arrays = [];
  if (version >= 202) {
    for (const d of dims) {
      const arr = [];
      for (let i = 0; i < d; i++) arr.push(c.i32());
      out.arrays.push(arr);
    }
  }
  c.i32();
  out.chars = [c.u8(), c.u8(), c.u8(), c.u8()];
  out.loopBgm = [c.str(), c.str()];
  if (version >= 201) {
    out.rubyOn = c.i32() === 1;
    out.rubySize = [c.i32(), c.i32()];
    out.rubyFont = c.str();
    if (pad.ruby) c.p += pad.ruby;
  }
  if (version >= 204) {
    c.i32();
    out.sprite2 = [];
    for (let i = 0; i < MAX_SPRITE2_NUM; i++) {
      const name = c.str();
      const vals = [c.i32(), c.i32(), c.i32(), c.i32(), c.i32(), c.i32(), c.i32(), c.i32()];
      if (name.length || vals.some((v) => v)) out.sprite2.push({ i, name, vals });
    }
    c.i32();
    c.i32();
    if (version >= 205) c.i32();
    for (let i = 0; i < 4; i++) c.i32();
    if (version >= 205) c.u8();
    if (pad.s2tail) c.p += pad.s2tail;
  }
  if (version >= 206) {
    out.screen206 = [c.i32(), c.i32(), c.i32(), c.i32()];
    out.underline = c.i32();
    if (pad.pre206) c.p += pad.pre206;
  }
  mark('pages');
  const npages = c.i32();
  out.pages = [];
  for (let i = 0; i < npages; i++) {
    const start = c.p;
    while (c.p < c.d.length && c.d[c.p] !== 0) c.p++;
    if (c.p >= c.d.length) throw new Error(`unterminated page at ${start}`);
    const page = c.d.subarray(start, c.p);
    c.p++;
    if (version === 203) c.u8();
    out.pages.push(page);
  }
  if (version >= 205) {
    const ntags = c.i32();
    out.tags = [];
    for (let i = 0; i < ntags; i++) out.tags.push(c.str());
  } else if (version >= 204) {
    out.pageExtra = [c.i32(), c.i32()];
  }
  mark('position');
  out.line = c.i32();
  out.colon = c.i32();
  out.end = c.p;
  out.size = bytes.length;
  out.trailing = bytes.length - c.p;
  out.pagesText = out.pages.map((p) => dec.decode(p));
  out.tagText = (out.tags ?? []).map((t) => dec.decode(t));
  return out;
}

/**
 * Read a save, auto-detecting the extra bytes that some modified Windows builds
 * (e.g. the KIDFansClub "CN Safety Crypt" 2.09 engine) append to the tail.
 */
export function readSaveAny(bytes, opts = {}) {
  const attempts = [{}, { s2tail: 4, pre206: 2 }, { ruby: 2, s2tail: 4, pre206: 2 }, { ruby: 4, s2tail: 4, pre206: 2 }];
  let lastErr;
  for (const pad of attempts) {
    try {
      const s = readSaveStructure(bytes, { ...opts, pad });
      if (s.trailing === 0) return s;
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr) throw lastErr;
  return readSaveStructure(bytes, opts);
}

/** Cheap header/tail probe (no structural walk). */
export function readSaveInfo(bytes) {
  if (bytes.length < 13 || String.fromCharCode(bytes[0], bytes[1], bytes[2]) !== 'ONS') return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    version: bytes[3] * 100 + bytes[4],
    line: dv.getInt32(bytes.length - 8, true),
    colon: dv.getInt32(bytes.length - 4, true),
    size: bytes.length,
  };
}
