/**
 * The characters behind the references in HTML and XML text (`&amp;`, `&#8217;`, `&#x2019;`): one version for every
 * script that reads a page or a feed.
 *
 * - Each reference is decoded once: `&amp;lt;` is the text `&lt;` and not `<`.
 * - A name that is not in the table stays as it is written.
 * - A number that is no character is dropped. A copy of this function used to stop its monitor on one.
 * - `&nbsp;` becomes an ordinary space, because the scripts compare texts.
 *
 * Pure. The tests are in tests/scripts/lib-entities.test.mjs.
 */
const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  times: "×",
  laquo: "«",
  raquo: "»",
  // Invisible or space-like characters, written as code points on purpose (they cannot be told apart in a source file)
  shy: String.fromCharCode(0xad),
  zwnj: String.fromCharCode(0x200c),
  zwj: String.fromCharCode(0x200d),
  ensp: String.fromCharCode(0x2002),
  emsp: String.fromCharCode(0x2003),
  thinsp: String.fromCharCode(0x2009),
  hairsp: String.fromCharCode(0x200a),
  lrm: String.fromCharCode(0x200e),
  rlm: String.fromCharCode(0x200f),
};

/** The character with this number, or "" when there is none: 0, half of a surrogate pair, a number that is too large. */
const character = (code) =>
  code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
    ? String.fromCodePoint(code)
    : "";

/** The text with its character references decoded; "" for no text at all. */
export function decodeEntities(text) {
  return String(text ?? "").replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|([a-z][a-z0-9]*));/gi,
    (whole, dec, hex, name) => {
      if (dec) return character(Number(dec));
      if (hex) return character(parseInt(hex, 16));
      // hasOwn: "&constructor;" must stay text, not become Object's constructor
      const key = name.toLowerCase();
      return Object.hasOwn(ENTITIES, key) ? ENTITIES[key] : whole;
    },
  );
}
