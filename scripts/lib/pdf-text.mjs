// Dependency-free text reader for simple PDF files, the kind Microsoft Word saves (the exam skills outlines of the
// Microsoft Office Specialist exams, read by scripts/lib/skills-outline.mjs). It is not a general PDF library: it
// reads Flate-compressed and plain streams, object streams, the page tree, Type0 (two-byte) and simple (one-byte)
// fonts with their ToUnicode maps and widths, and the text operators of a content stream. Encrypted files, images
// and other filters are not supported; a page it cannot read gives no lines rather than wrong ones.

import { inflateSync, constants } from "node:zlib";

const BULLET = "•";

// ---------------------------------------------------------------------------
// Object syntax
// ---------------------------------------------------------------------------
const WHITE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIM = new Set("()<>[]{}/%".split("").map((c) => c.charCodeAt(0)));

/** Tokens and values of PDF syntax read from a latin1 string, from position `pos`. */
class Lexer {
  constructor(text, pos = 0) {
    this.s = text;
    this.i = pos;
  }

  skip() {
    const s = this.s;
    while (this.i < s.length) {
      const c = s.charCodeAt(this.i);
      if (WHITE.has(c)) this.i++;
      else if (c === 0x25) {
        while (this.i < s.length && !/[\r\n]/.test(s[this.i])) this.i++;
      } else break;
    }
  }

  /** The next token: { t: "num" | "name" | "str" | "hex" | "op" | "[" | "]" | "<<" | ">>" | "eof", v }. */
  token() {
    this.skip();
    const s = this.s;
    if (this.i >= s.length) return { t: "eof" };
    const c = s[this.i];
    if (c === "[" || c === "]") {
      this.i++;
      return { t: c };
    }
    if (c === "<" && s[this.i + 1] === "<") {
      this.i += 2;
      return { t: "<<" };
    }
    if (c === ">" && s[this.i + 1] === ">") {
      this.i += 2;
      return { t: ">>" };
    }
    if (c === "<") {
      const end = s.indexOf(">", this.i);
      const hex = s
        .slice(this.i + 1, end < 0 ? s.length : end)
        .replace(/\s+/g, "");
      this.i = end < 0 ? s.length : end + 1;
      return { t: "hex", v: hex.length % 2 ? `${hex}0` : hex };
    }
    if (c === "(") return { t: "str", v: this.literal() };
    if (c === "/") {
      let j = this.i + 1;
      while (
        j < s.length &&
        !WHITE.has(s.charCodeAt(j)) &&
        !DELIM.has(s.charCodeAt(j))
      )
        j++;
      const name = s
        .slice(this.i + 1, j)
        .replace(/#([0-9a-fA-F]{2})/g, (_, h) =>
          String.fromCharCode(parseInt(h, 16)),
        );
      this.i = j;
      return { t: "name", v: name };
    }
    let j = this.i;
    while (
      j < s.length &&
      !WHITE.has(s.charCodeAt(j)) &&
      !DELIM.has(s.charCodeAt(j))
    )
      j++;
    if (j === this.i) {
      // A stray delimiter (a ")" or "}"): step over it.
      this.i++;
      return this.token();
    }
    const word = s.slice(this.i, j);
    this.i = j;
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word))
      return { t: "num", v: Number(word) };
    return { t: "op", v: word };
  }

  /** A literal string (the bytes as a latin1 string), with its escapes and balanced parentheses. */
  literal() {
    const s = this.s;
    let depth = 0;
    let out = "";
    this.i++;
    while (this.i < s.length) {
      const c = s[this.i++];
      if (c === "\\") {
        const n = s[this.i++];
        const map = {
          n: "\n",
          r: "\r",
          t: "\t",
          b: "\b",
          f: "\f",
          "(": "(",
          ")": ")",
          "\\": "\\",
        };
        if (n in map) out += map[n];
        else if (/[0-7]/.test(n)) {
          let oct = n;
          while (oct.length < 3 && /[0-7]/.test(s[this.i])) oct += s[this.i++];
          out += String.fromCharCode(parseInt(oct, 8) & 0xff);
        } else if (n === "\r") {
          if (s[this.i] === "\n") this.i++;
        } else if (n !== "\n") out += n;
      } else if (c === "(") {
        depth++;
        out += c;
      } else if (c === ")") {
        if (depth === 0) break;
        depth--;
        out += c;
      } else out += c;
    }
    return out;
  }

  /** A whole value: a number, name, string, array, dictionary or reference ({ ref }). */
  value(first = this.token()) {
    switch (first.t) {
      case "[": {
        const items = [];
        for (
          let tok = this.token();
          tok.t !== "]" && tok.t !== "eof";
          tok = this.token()
        )
          items.push(this.value(tok));
        return items;
      }
      case "<<": {
        const dict = {};
        for (
          let tok = this.token();
          tok.t !== ">>" && tok.t !== "eof";
          tok = this.token()
        ) {
          if (tok.t === "name") dict[tok.v] = this.value();
        }
        return dict;
      }
      case "num": {
        // "12 0 R" is a reference.
        const save = this.i;
        const second = this.token();
        if (second.t === "num") {
          const third = this.token();
          if (third.t === "op" && third.v === "R") return { ref: first.v };
        }
        this.i = save;
        return first.v;
      }
      case "name":
        return { name: first.v };
      case "str":
        return { str: first.v };
      case "hex":
        return { str: hexToLatin1(first.v) };
      case "op":
        return first.v === "true" ? true : first.v === "false" ? false : null;
      default:
        return null;
    }
  }
}

function hexToLatin1(hex) {
  let out = "";
  for (let i = 0; i < hex.length; i += 2)
    out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

// ---------------------------------------------------------------------------
// Objects and streams
// ---------------------------------------------------------------------------
function decodeStream(dict, bytes) {
  const filter = dict.Filter;
  const filters = Array.isArray(filter) ? filter : filter ? [filter] : [];
  let data = bytes;
  for (const f of filters) {
    if (f?.name !== "FlateDecode") return null;
    try {
      data = inflateSync(data, { finishFlush: constants.Z_SYNC_FLUSH });
    } catch {
      return null;
    }
  }
  return data;
}

/** Every object of the file: Map(number -> { value, stream? }), the objects of object streams included. */
function readObjects(buf) {
  const text = buf.toString("latin1");
  const objects = new Map();
  const head = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = head.exec(text))) {
    const num = Number(m[1]);
    const start = m.index + m[0].length;
    const lexer = new Lexer(text, start);
    const value = lexer.value();
    const entry = { value };
    lexer.skip();
    if (
      text.startsWith("stream", lexer.i) &&
      value &&
      typeof value === "object"
    ) {
      let dataStart = lexer.i + "stream".length;
      if (text[dataStart] === "\r") dataStart++;
      if (text[dataStart] === "\n") dataStart++;
      const length = typeof value.Length === "number" ? value.Length : -1;
      let dataEnd =
        length >= 0 &&
        /^\s*endstream/.test(
          text.slice(dataStart + length, dataStart + length + 20),
        )
          ? dataStart + length
          : text.indexOf("endstream", dataStart);
      if (dataEnd < 0) dataEnd = text.length;
      entry.stream = decodeStream(value, buf.subarray(dataStart, dataEnd));
      head.lastIndex = dataEnd;
    } else head.lastIndex = lexer.i;
    objects.set(num, entry);
  }
  for (const entry of [...objects.values()]) {
    if (entry.value?.Type?.name !== "ObjStm" || !entry.stream) continue;
    const data = entry.stream.toString("latin1");
    const first = entry.value.First;
    const header = new Lexer(data.slice(0, first));
    for (let k = 0; k < entry.value.N; k++) {
      const num = header.token();
      const offset = header.token();
      if (num.t !== "num" || offset.t !== "num") break;
      if (!objects.has(num.v))
        objects.set(num.v, {
          value: new Lexer(data, first + offset.v).value(),
        });
    }
  }
  return objects;
}

// ---------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------
function utf16be(hex) {
  let out = "";
  for (let i = 0; i + 4 <= hex.length; i += 4)
    out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
  return out;
}

/** The code -> text map of a ToUnicode CMap. */
export function parseToUnicode(text) {
  const map = new Map();
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1].matchAll(
      /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g,
    )) {
      map.set(parseInt(pair[1], 16), utf16be(pair[2]));
    }
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const lexer = new Lexer(block[1]);
    for (;;) {
      const lo = lexer.token();
      if (lo.t !== "hex") break;
      const hi = lexer.token();
      const dst = lexer.value();
      const from = parseInt(lo.v, 16);
      const to = parseInt(hi.v, 16);
      if (Array.isArray(dst)) {
        dst.forEach((item, k) => {
          if (item?.str !== undefined)
            map.set(from + k, latin1ToUtf16(item.str));
        });
      } else if (dst?.str !== undefined) {
        const base = latin1ToUtf16(dst.str);
        for (let code = from; code <= to && code - from < 65536; code++) {
          const last = base.charCodeAt(base.length - 1) + (code - from);
          map.set(code, base.slice(0, -1) + String.fromCharCode(last));
        }
      }
    }
  }
  return map;
}

// A hex string read by the Lexer is a latin1 string of bytes; ToUnicode targets are UTF-16BE.
function latin1ToUtf16(bytes) {
  let out = "";
  for (let i = 0; i + 1 < bytes.length; i += 2)
    out += String.fromCharCode(
      (bytes.charCodeAt(i) << 8) | bytes.charCodeAt(i + 1),
    );
  return out;
}

// Windows-1252 bytes that latin1 reads differently.
const CP1252 = {
  0x91: "‘",
  0x92: "’",
  0x93: "“",
  0x94: "”",
  0x95: BULLET,
  0x96: "–",
  0x97: "—",
};

function makeFont(get, ref) {
  const dict = get(ref) ?? {};
  const baseFont = dict.BaseFont?.name ?? "";
  const twoByte = dict.Subtype?.name === "Type0";
  const toUnicode = dict.ToUnicode ? get.stream(dict.ToUnicode) : null;
  const map = toUnicode ? parseToUnicode(toUnicode.toString("latin1")) : null;
  const widths = new Map();
  let defaultWidth = 500;
  if (twoByte) {
    const descendant = get((get(dict.DescendantFonts) ?? [])[0]) ?? {};
    defaultWidth = typeof descendant.DW === "number" ? descendant.DW : 1000;
    const w = get(descendant.W) ?? [];
    for (let i = 0; i < w.length;) {
      const first = w[i];
      const next = get(w[i + 1]);
      if (Array.isArray(next)) {
        next.forEach((width, k) => widths.set(first + k, width));
        i += 2;
      } else {
        for (let code = first; code <= next; code++) widths.set(code, w[i + 2]);
        i += 3;
      }
    }
  } else {
    const list = get(dict.Widths) ?? [];
    const first = typeof dict.FirstChar === "number" ? dict.FirstChar : 0;
    list.forEach((width, k) => widths.set(first + k, width));
  }
  const symbol = /Symbol|Wingdings/i.test(baseFont);
  return {
    twoByte,
    /** The codes of a string operand. */
    codes(bytes) {
      const codes = [];
      if (twoByte)
        for (let i = 0; i + 1 < bytes.length; i += 2)
          codes.push((bytes.charCodeAt(i) << 8) | bytes.charCodeAt(i + 1));
      else
        for (let i = 0; i < bytes.length; i++) codes.push(bytes.charCodeAt(i));
      return codes;
    },
    text(code) {
      // Symbol fonts set list bullets; whatever their glyph, the line starts with a list item.
      if (symbol) return BULLET;
      const mapped = map?.get(code);
      if (mapped !== undefined) return mapped;
      if (twoByte) return "";
      return CP1252[code] ?? String.fromCharCode(code);
    },
    width(code) {
      return (widths.get(code) ?? defaultWidth) / 1000;
    },
  };
}

// ---------------------------------------------------------------------------
// Content streams
// ---------------------------------------------------------------------------
const multiply = (m, n) => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];
const IDENTITY = [1, 0, 0, 1, 0, 0];

/** The text runs of one content stream: [{ x, y, end, size, text }] in page space. */
function textRuns(content, fontOf) {
  const lexer = new Lexer(content);
  const runs = [];
  const stack = [];
  let ctm = IDENTITY;
  let tm = IDENTITY;
  let tlm = IDENTITY;
  let font = null;
  let size = 0;
  let charSpacing = 0;
  let wordSpacing = 0;
  let scale = 1;
  let leading = 0;
  let operands = [];

  const show = (items) => {
    if (!font) return;
    const start = multiply(tm, ctm);
    let text = "";
    let advance = 0;
    for (const item of items) {
      if (typeof item === "number") {
        advance -= (item / 1000) * size * scale;
        continue;
      }
      for (const code of font.codes(item)) {
        const glyph = font.text(code);
        text += glyph;
        advance +=
          (font.width(code) * size +
            charSpacing +
            (code === 32 && !font.twoByte ? wordSpacing : 0)) *
          scale;
      }
    }
    tm = multiply([1, 0, 0, 1, advance, 0], tm);
    if (!text) return;
    const fontSize = Math.abs(size * Math.hypot(start[2], start[3])) || size;
    runs.push({
      x: start[4],
      y: start[5],
      end: multiply(tm, ctm)[4],
      size: fontSize,
      text,
    });
  };

  for (let tok = lexer.token(); tok.t !== "eof"; tok = lexer.token()) {
    if (tok.t !== "op") {
      if (tok.t === "[") operands.push(lexer.value(tok));
      else if (tok.t === "<<") lexer.value(tok);
      else if (tok.t === "num") operands.push(tok.v);
      else if (tok.t === "name") operands.push({ name: tok.v });
      else if (tok.t === "str") operands.push(tok.v);
      else if (tok.t === "hex") operands.push(hexToLatin1(tok.v));
      continue;
    }
    const op = tok.v;
    const o = operands;
    operands = [];
    switch (op) {
      // The text state (font, spacing, scaling, leading) belongs to the graphics state that q saves and Q restores.
      case "q":
        stack.push({
          ctm,
          font,
          size,
          charSpacing,
          wordSpacing,
          scale,
          leading,
        });
        break;
      case "Q": {
        const saved = stack.pop();
        if (saved)
          ({ ctm, font, size, charSpacing, wordSpacing, scale, leading } =
            saved);
        else ctm = IDENTITY;
        break;
      }
      case "cm":
        if (o.length === 6) ctm = multiply(o, ctm);
        break;
      case "BT":
        tm = tlm = IDENTITY;
        break;
      case "Tf":
        font = fontOf(o[0]?.name);
        size = typeof o[1] === "number" ? o[1] : size;
        break;
      case "Tc":
        charSpacing = o[0] ?? 0;
        break;
      case "Tw":
        wordSpacing = o[0] ?? 0;
        break;
      case "Tz":
        scale = (o[0] ?? 100) / 100;
        break;
      case "TL":
        leading = o[0] ?? 0;
        break;
      case "Tm":
        if (o.length === 6) tm = tlm = o;
        break;
      case "Td":
      case "TD":
        if (op === "TD") leading = -(o[1] ?? 0);
        tm = tlm = multiply([1, 0, 0, 1, o[0] ?? 0, o[1] ?? 0], tlm);
        break;
      case "T*":
        tm = tlm = multiply([1, 0, 0, 1, 0, -leading], tlm);
        break;
      case "Tj":
        if (typeof o[0] === "string") show([o[0]]);
        break;
      case "'":
      case '"':
        tm = tlm = multiply([1, 0, 0, 1, 0, -leading], tlm);
        if (op === '"') {
          wordSpacing = o[0] ?? wordSpacing;
          charSpacing = o[1] ?? charSpacing;
        }
        if (typeof o.at(-1) === "string") show([o.at(-1)]);
        break;
      case "TJ":
        if (Array.isArray(o[0]))
          show(o[0].map((item) => (item?.str !== undefined ? item.str : item)));
        break;
      default:
        break;
    }
  }
  return runs;
}

// ---------------------------------------------------------------------------
// Pages and lines
// ---------------------------------------------------------------------------
/**
 * The text lines of a PDF file, page by page and top to bottom: [{ page, x, y, size, text, bullet }]. A run in a
 * symbol font (a list bullet) is written as "• " in the text; `bullet` says whether the line starts with one.
 */
export function pdfLines(buf) {
  const objects = readObjects(Buffer.isBuffer(buf) ? buf : Buffer.from(buf));
  const get = (value) =>
    value && typeof value === "object" && "ref" in value
      ? objects.get(value.ref)?.value
      : value;
  get.stream = (value) =>
    value && typeof value === "object" && "ref" in value
      ? objects.get(value.ref)?.stream
      : null;

  const catalog = [...objects.values()].find(
    (entry) => entry.value?.Type?.name === "Catalog",
  )?.value;
  const pages = [];
  const walk = (node, inherited, seen = new Set()) => {
    const dict = get(node);
    if (!dict || seen.has(dict)) return;
    seen.add(dict);
    const resources = dict.Resources ?? inherited;
    if (dict.Type?.name === "Page" || (!dict.Kids && dict.Contents))
      pages.push({ dict, resources });
    else for (const kid of get(dict.Kids) ?? []) walk(kid, resources, seen);
  };
  if (catalog) walk(catalog.Pages, null);

  const lines = [];
  pages.forEach(({ dict, resources }, index) => {
    const fontDict = get(get(resources)?.Font) ?? {};
    const fonts = new Map();
    const fontOf = (name) => {
      if (!name || !fontDict[name]) return null;
      if (!fonts.has(name)) fonts.set(name, makeFont(get, fontDict[name]));
      return fonts.get(name);
    };
    const contents = Array.isArray(get(dict.Contents))
      ? get(dict.Contents)
      : [dict.Contents];
    const content = contents
      .map((ref) => get.stream(ref))
      .filter(Boolean)
      .map((data) => data.toString("latin1"))
      .join("\n");
    const runs = textRuns(content, fontOf);
    lines.push(...groupLines(runs, index + 1));
  });
  return lines;
}

function groupLines(runs, page) {
  const rows = [];
  for (const run of runs) {
    // A run of spaces is kept: Word writes the space between two words as its own run at times.
    if (!run.text) continue;
    const row = rows.find(
      (r) => Math.abs(r.y - run.y) <= Math.max(2, run.size * 0.3),
    );
    if (row) row.runs.push(run);
    else rows.push({ y: run.y, runs: [run] });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows
    .filter((row) => row.runs.some((run) => run.text.trim()))
    .map((row) => {
      const sorted = row.runs
        .map((run, k) => ({ ...run, k }))
        .sort((a, b) => a.x - b.x || a.k - b.k);
      let text = "";
      let end = null;
      for (const run of sorted) {
        // Word writes the spaces between words, so a gap only separates text that a tab or a column puts apart
        // (the widths are estimates: kerning around a hyphen or a dash leaves a few points that are not a space).
        const gap = end === null ? 0 : run.x - end;
        if (
          end !== null &&
          gap > run.size * 1.5 &&
          !/\s$/.test(text) &&
          !/^\s/.test(run.text)
        )
          text += " ";
        text += run.text === BULLET ? `${BULLET} ` : run.text;
        end = Math.max(end ?? run.end, run.end);
      }
      const clean = text.replace(/\s+/g, " ").trim();
      return {
        page,
        x: sorted[0].x,
        y: row.y,
        size: Math.max(...sorted.map((run) => run.size)),
        text: clean,
        bullet: clean.startsWith(BULLET),
      };
    });
}

export { BULLET };
