// ONScripter save file writer / patcher.
// Layouts follow ONScripter's ScriptParser::saveSaveFile2 / loadSaveFile2.
const MAGIC = 'ONS';
const MAX_SPRITE_NUM = 1000;
const MAX_SPRITE2_NUM = 256;
const MAX_PARAM_NUM = 100;

class Writer {
  constructor() {
    this.b = [];
  }
  i32(v) {
    v |= 0;
    this.b.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff);
    return this;
  }
  u8(v) {
    this.b.push(v & 0xff);
    return this;
  }
  str(s) {
    if (s) {
      const bytes = typeof s === 'string' ? new TextEncoder().encode(s) : s; // ascii expected
      for (const x of bytes) this.b.push(x);
    }
    this.b.push(0);
    return this;
  }
  bytes() {
    return new Uint8Array(this.b);
  }
}

export const SAVE_VERSIONS = [208, 207, 206, 205, 204, 203, 202, 201, 200];
// 2.08 is what OnscripterYuri (Tyranor's ONS core) itself writes.

/**
 * Build a complete save file.
 * @param {object} o
 * @param {number} o.line  script line (engine global line index) of the next command
 * @param {number} [o.colon] number of ':' chunks to skip on that line
 * @param {number} [o.version] save format version (200 = readable by every 2.x engine)
 * @param {number} [o.vars] global_variable_border (from `;$...G<n>`)
 * @param {number[]} [o.arrayDims] element counts of `dim ?N[...]` arrays
 * @param {Map<number,number>|object} [o.varValues] variable number -> int
 * @param {string} [o.bg] background image name (leave empty for black screen)
 */
export function buildSave(o = {}) {
  const version = o.version ?? 208;
  const major = Math.floor(version / 100);
  const minor = version % 100;
  const nvars = o.vars ?? 200;
  const dims = o.arrayDims ?? [];
  const varValues = o.varValues instanceof Map ? o.varValues : new Map(Object.entries(o.varValues ?? {}).map(([k, v]) => [+k, v]));
  const w = new Writer();
  const tr = o.trace ?? null;

  w.b.push(...new TextEncoder().encode(MAGIC));
  w.u8(major);
  w.u8(minor);

  w.i32(version >= 208 ? 2 : 1); // text engine marker
  w.i32(0); // bold
  w.i32(0); // shadow
  w.i32(0);
  w.i32(0); // rmode
  w.i32(255).i32(255).i32(255); // font color
  w.str(''); // cursor 0
  w.str(''); // cursor 1
  w.i32(0).i32(0).str(''); // window effect
  const screen = o.screen ?? [800, 600];
  const winTop = o.windowTop ?? [35, 350];
  // sentence_font layout: top_xy, num_xy, font_size_xy, pitch_xy
  w.i32(winTop[0]).i32(winTop[1]);
  w.i32(35).i32(3);
  w.i32(19).i32(19);
  w.i32(19).i32(19);
  w.u8(0).u8(0).u8(0); // window color (B,G,R)
  w.u8(0x00); // transparent
  w.i32(0); // wait time
  // sentence_font_info box: x, y, right, bottom, image
  w.i32(winTop[0]).i32(winTop[1]).i32(screen[0] - 40).i32(screen[1] - 10);
  w.str(o.windowImage ?? '');
  w.i32(1).i32(1); // cursor abs flags
  w.i32(0).i32(0).i32(0).i32(0);
  w.str(o.bg ?? 'black'); // background ('black' is handled without loading a file)
  const tachi = o.tachi ?? ['', '', ''];
  for (let i = 0; i < 3; i++) w.str(tachi[i] ?? '');
  const tachiPos = o.tachiPos ?? [
    [0, 0],
    [0, 0],
    [0, 0],
  ];
  for (let i = 0; i < 3; i++) w.i32(tachiPos[i][0]);
  for (let i = 0; i < 3; i++) w.i32(tachiPos[i][1]);
  w.i32(0).i32(0).i32(0);
  if (version >= 203) w.i32(-1).i32(-1).i32(-1);

  for (let i = 0; i < MAX_SPRITE_NUM; i++) {
    w.str('');
    w.i32(0).i32(0).i32(0).i32(0);
    if (version >= 203) w.i32(0);
  }

  for (let i = 0; i < nvars; i++) {
    w.i32(varValues.get(i) ?? 0);
    w.str('');
  }

  if (tr) tr.vars = w.b.length;
  w.i32(0); // nest info count
  w.i32(0).i32(0).i32(0).i32(0).i32(0); // monocro flag + 3 colors + nega
  w.str(''); // midi
  w.str(''); // wave
  w.i32(-1); // cd track
  w.i32(0).i32(0).i32(0).i32(0).i32(0); // loop flags + mp3save
  w.str(''); // music
  w.i32(0).i32(1);

  for (let i = 0; i < MAX_PARAM_NUM; i++) w.i32(0).i32(0).i32(0).i32(0).i32(0).i32(0).i32(0);
  for (let i = 0; i < MAX_PARAM_NUM; i++) w.i32(0).i32(0).i32(0).i32(0).i32(0).i32(0);
  w.i32(1).i32(0).i32(1);
  if (tr) tr.preSort = w.b.length;
  w.str(''); // btndef
  if (version >= 202) for (const d of dims) for (let i = 0; i < d; i++) w.i32(0);
  w.i32(0);
  w.u8(0).u8(0).u8(0).u8(0);
  w.str('').str(''); // loop bgm
  if (version >= 201) {
    w.i32(0).i32(0).i32(0).str('');
  }
  if (version >= 204) {
    w.i32(0);
    for (let i = 0; i < MAX_SPRITE2_NUM; i++) {
      w.str('');
      w.i32(0).i32(0).i32(100).i32(100).i32(0).i32(0).i32(0).i32(0);
    }
    w.i32(0).i32(0);
    if (version >= 205) w.i32(1);
    w.i32(0).i32(0).i32(0).i32(0);
    if (version >= 205) w.u8(0);
  }
  if (version >= 206) {
    // loader reads 5 ints: 0, w/4, w/2, 3w/4, underline
    w.i32(0).i32(Math.floor(screen[0] / 4)).i32(Math.floor(screen[0] / 2));
    w.i32(Math.floor((screen[0] * 3) / 4)).i32(o.underline ?? 0);
  }
  w.i32(0); // number of lookback pages
  if (version >= 205) w.i32(0); // page tags
  else if (version >= 204) w.i32(0).i32(0);
  if (tr) tr.pages = w.b.length;
  w.i32(o.line | 0);
  w.i32(o.colon | 0);
  return w.bytes();
}

/** Read version + stored position from an existing save file. */
export function readSaveInfo(bytes) {
  if (bytes.length < 13 || String.fromCharCode(...bytes.subarray(0, 3)) !== MAGIC) return null;
  const ver = bytes[3] * 100 + bytes[4];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const line = dv.getInt32(bytes.length - 8, true);
  const colon = dv.getInt32(bytes.length - 4, true);
  return { version: ver, line, colon, size: bytes.length };
}

/** Replace only the stored position (last two int32) — format independent. */
export function patchSavePosition(bytes, line, colon = 0) {
  const out = new Uint8Array(bytes);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setInt32(out.length - 8, line | 0, true);
  dv.setInt32(out.length - 4, colon | 0, true);
  return out;
}
