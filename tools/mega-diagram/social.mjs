// The picture that a shared link to the Mega Diagram shows (1200 x 630, in Teams, LinkedIn, Discord and other apps):
// the diagram in miniature, as it opens, with the same places and lines as the page (view.mjs). Returned as SVG; the
// site's endpoint (src/pages/certs/mega-diagram/social.png.ts) turns it into a PNG.
import {
  indexModel,
  placeTiles,
  routeLines,
  shownBy,
  startView,
} from "./view.mjs";

export const SOCIAL_WIDTH = 1200;
export const SOCIAL_HEIGHT = 630;

// The page's own colours (template.html).
const PAGE = {
  background: "#0a0f1d",
  band: "#111830",
  tile: "#151e3a",
  text: "#e6ebff",
  muted: "#93a0c9",
};
const TYPE = {
  fundamentals: "#34d399",
  associate: "#60a5fa",
  expert: "#c084fc",
  specialty: "#fb923c",
  business: "#2dd4bf",
};
const LINE = { next: "#4f9dff", later: "#a78bfa", replace: "#f87171" };
const FONT = 'font-family="Segoe UI, Helvetica, Arial, sans-serif"';
const SPACE = { left: 148, right: 1168, top: 166, bottom: 578 }; // where the tiles go
const TILE_HEIGHT = 150; // what a tile measures on the diagram when it only shows its exam

const escape = (text) =>
  String(text).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const round = (n) => Math.round(n * 10) / 10;

/** A name on one or two lines. */
function twoLines(name) {
  const words = name.split(" ");
  const half = Math.ceil(words.length / 2);
  return name.length > 13 && words.length > 1
    ? [words.slice(0, half).join(" "), words.slice(half).join(" ")]
    : [name];
}

export function socialSvg(model) {
  const index = indexModel(model);
  const { ids, lines } = shownBy(index, startView());
  const { left, right, top, bottom } = SPACE;
  const placed = placeTiles(index, ids, () => TILE_HEIGHT, {
    w: right - left,
    h: bottom - top,
  });
  const tiles = [...placed.tiles.values()];
  const from = {
    x: Math.min(...tiles.map((t) => t.x)),
    y: Math.min(...tiles.map((t) => t.y)),
  };
  const to = {
    x: Math.max(...tiles.map((t) => t.x + t.w)),
    y: Math.max(...tiles.map((t) => t.y + t.h)),
  };
  // The diagram fills the picture, so across and down have a scale of their own.
  const across = (right - left) / (to.x - from.x);
  const down = (bottom - top) / (to.y - from.y);
  const X = (x) => round(left + (x - from.x) * across);
  const Y = (y) => round(top + (y - from.y) * down);
  const text = (x, y, size, words, fill = PAGE.text, more = "") =>
    `<text x="${x}" y="${y}" ${FONT} font-size="${size}" fill="${fill}"${more}>${escape(words)}</text>`;
  const bold = ' font-weight="700"';
  const middle = ' text-anchor="middle"';

  const parts = [
    `<rect width="${SOCIAL_WIDTH}" height="${SOCIAL_HEIGHT}" fill="${PAGE.background}"/>`,
  ];
  for (const area of placed.areas) {
    const x = X(area.x);
    const width = round(area.width * across);
    parts.push(
      `<rect x="${x}" y="${top - 12}" width="${width}" height="${bottom - top + 24}" rx="8" fill="${PAGE.band}"/>`,
    );
    twoLines(area.name).forEach((line, i, { length }) =>
      parts.push(
        text(
          round(x + width / 2),
          top - 22 - (length - 1 - i) * 13,
          11.5,
          line,
          PAGE.muted,
          middle + bold,
        ),
      ),
    );
  }
  for (const { way, d } of routeLines(lines, placed.tiles)) {
    const look =
      way.kind === "replace" ? "replace" : way.kind <= "2" ? "next" : "later";
    const path = d.replace(
      /([-\d.]+),([-\d.]+)/g,
      (_, x, y) => `${X(+x)},${Y(+y)}`,
    );
    parts.push(
      `<path d="${path}" fill="none" stroke="${LINE[look]}" stroke-width="1.3" stroke-opacity="${look === "later" ? 0.4 : 0.7}"/>`,
    );
  }
  for (const type of placed.types) {
    const y = Y(
      Math.min(
        ...tiles
          .filter((t) => t.row === placed.types.indexOf(type))
          .map((t) => t.y),
      ),
    );
    parts.push(text(40, y + 14, 14, type.name, TYPE[type.id], bold));
  }
  for (const node of index.nodes) {
    const tile = placed.tiles.get(node.id);
    if (!tile) continue;
    const x = X(tile.x);
    const y = Y(tile.y);
    const width = round(tile.w * across);
    const height = round(tile.h * down);
    const { length } = node.exams;
    const label = length > 1 ? `${length} exams` : node.exams[0];
    const size = Math.min(12, round((width - 6) / (label.length * 0.6)));
    parts.push(
      `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="4" fill="${PAGE.tile}" stroke="${TYPE[node.type]}" stroke-width="1.2"${node.retired ? ' opacity="0.6"' : ""}/>`,
      text(
        round(x + width / 2),
        round(y + height / 2 + size * 0.36),
        size,
        label,
        node.retired ? PAGE.muted : PAGE.text,
        middle + bold,
      ),
    );
  }
  const day = new Date(model.generatedAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
  const foot = SOCIAL_HEIGHT - 18;
  parts.push(
    text(40, 62, 38, "Mega Diagram", PAGE.text, bold),
    text(
      40,
      96,
      19,
      "Every Microsoft certification on the hub: what it covers and how it connects to the others",
      PAGE.muted,
    ),
    text(40, foot, 16, "msfthub.com/certs/mega-diagram/", PAGE.text, bold),
    text(
      right,
      foot,
      14,
      `${ids.size} certifications · ${lines.length} lines · ${day}`,
      PAGE.muted,
      ' text-anchor="end"',
    ),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SOCIAL_WIDTH}" height="${SOCIAL_HEIGHT}" viewBox="0 0 ${SOCIAL_WIDTH} ${SOCIAL_HEIGHT}">${parts.join("")}</svg>`;
}
