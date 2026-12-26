// The social preview image of the Certification Poster page (1200 x 630, what LinkedIn, Teams and other
// apps show for a shared link): the poster in miniature, drawn from the same layout as the page
// (buildPoster in cert-poster.mjs), so it changes with the poster. Returned as SVG; the page's endpoint
// (src/pages/certs/guide/certification-poster/social.png.ts) turns it into a PNG.

export const SOCIAL_WIDTH = 1200;
export const SOCIAL_HEIGHT = 630;

// The colours of the poster's exam bars, by type of certification (CertificationPoster.astro).
const BAR = {
  technical: "#1f2937",
  business: "#b4009e",
  github: "#7f52d9",
  mos: "#c43e1c",
};
const GROUP = { cloud: "#0f6cbd", "business-solutions": "#b4009e" };
const FONT = 'font-family="Segoe UI, Helvetica, Arial, sans-serif"';

/** A tile's label: its exam, or how many there are ("3 exams"; their codes have no room). */
const labelOf = (cert) =>
  cert.exams.length > 1
    ? `${cert.exams.length} exams`
    : (cert.exams[0]?.code ?? "");

const kindOf = (cert) =>
  cert.area === "office"
    ? "mos"
    : cert.area === "github" || cert.title.startsWith("GitHub")
      ? "github"
      : cert.tier === "business"
        ? "business"
        : "technical";

const escape = (text) =>
  String(text).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

/**
 * The poster in miniature: a band per solution area, a column per product family, a row per type, one
 * small tile per certification with its exam code.
 * @param {ReturnType<typeof import("./cert-poster.mjs").buildPoster>} poster
 * @param {{ day?: string }} [options] the day the poster was built, for the footer
 */
export function socialSvg(poster, { day } = {}) {
  const W = SOCIAL_WIDTH;
  const H = SOCIAL_HEIGHT;
  const left = 40;
  const top = 150;
  const labelWidth = 104;
  const right = W - 32;
  const bottom = H - 46;
  const columns = poster.columns;
  const rows = poster.rows;
  const colWidth = (right - left - labelWidth) / columns.length;
  const tileStep = 16; // a tile and the gap under it
  // Each row as high as its tallest column (with the tiles across two columns under it), and the room
  // left shared out evenly.
  const needOf = (row) => {
    const height = (id) =>
      Math.max(
        0,
        ...(poster.cells[`${row.id}|${id}`] ?? []).map((s) => s.length),
      );
    let need = Math.max(1, ...columns.map((column) => height(column.id)));
    const across = new Map();
    for (const bridge of poster.bridges.filter((b) => b.row === row.id)) {
      const key = `${bridge.left}|${bridge.right}`;
      const start =
        across.get(key) ?? Math.max(height(bridge.left), height(bridge.right));
      across.set(key, start + bridge.certs.length);
      need = Math.max(need, start + bridge.certs.length);
    }
    return need;
  };
  const needs = rows.map(needOf);
  const spare =
    (bottom -
      top -
      needs.reduce((sum, need) => sum + need * tileStep + 16, 0)) /
    rows.length;
  const heights = needs.map(
    (need) => need * tileStep + 16 + Math.max(0, spare),
  );
  const rowTop = heights.map((_, index) =>
    heights.slice(0, index).reduce((sum, h) => sum + h, top),
  );
  const tileHeight = 13;
  const gap = 3;
  const parts = [];
  parts.push(
    `<rect width="${W}" height="${H}" fill="#eef2f6"/>`,
    `<text x="${left}" y="62" ${FONT} font-size="38" font-weight="700" fill="#0f172a">Microsoft Certification Poster</text>`,
    `<text x="${left}" y="96" ${FONT} font-size="19" fill="#334155">Every certification with study materials on the hub: prerequisites, next steps and your own plan</text>`,
  );
  // Solution area bands over their columns, and each column's name (on two lines when long).
  let x = left + labelWidth;
  for (const column of columns) {
    const colour = GROUP[column.group];
    if (colour)
      parts.push(
        `<rect x="${x + 1}" y="${top - 42}" width="${colWidth - 2}" height="5" rx="2.5" fill="${colour}"/>`,
      );
    const words = column.name.split(" ");
    const lines =
      column.name.length > 13 && words.length > 1
        ? [
            words.slice(0, Math.ceil(words.length / 2)).join(" "),
            words.slice(Math.ceil(words.length / 2)).join(" "),
          ]
        : [column.name];
    lines.forEach((line, index) =>
      parts.push(
        `<text x="${x + 4}" y="${top - 22 + index * 12}" ${FONT} font-size="10.5" font-weight="600" fill="#334155">${escape(line)}</text>`,
      ),
    );
    x += colWidth;
  }
  const tile = (cert, tx, ty, width) => {
    parts.push(
      `<rect x="${tx}" y="${ty}" width="${width - 3}" height="${tileHeight}" rx="2.5" fill="#ffffff" stroke="#cbd5e1"/>`,
      `<rect x="${tx}" y="${ty}" width="4" height="${tileHeight}" rx="1.5" fill="${BAR[kindOf(cert)]}"/>`,
    );
    if (width > 40)
      parts.push(
        `<text x="${tx + 7}" y="${ty + 10}" ${FONT} font-size="8.5" font-weight="600" fill="#0f172a">${escape(labelOf(cert))}</text>`,
      );
  };
  const columnIndex = new Map(
    columns.map((column, index) => [column.id, index]),
  );
  rows.forEach((row, rowIndex) => {
    const y = rowTop[rowIndex];
    const rowHeight = heights[rowIndex];
    parts.push(
      `<rect x="${left}" y="${y}" width="${right - left}" height="${rowHeight - 4}" rx="8" fill="${rowIndex % 2 ? "#e2e8f0" : "#f8fafc"}"/>`,
      `<text x="${left + 10}" y="${y + 20}" ${FONT} font-size="13" font-weight="600" fill="#334155">${escape(row.name ?? row.id)}</text>`,
    );
    const fits = Math.floor((rowHeight - 10) / tileStep);
    const used = new Map();
    columns.forEach((column, colIndex) => {
      const stacks = poster.cells[`${row.id}|${column.id}`] ?? [];
      const width = (colWidth - 8) / Math.max(1, stacks.length);
      used.set(column.id, Math.max(0, ...stacks.map((stack) => stack.length)));
      stacks.forEach((stack, stackIndex) => {
        const cx =
          left + labelWidth + colIndex * colWidth + 4 + stackIndex * width;
        stack
          .slice(0, fits)
          .forEach((cert, index) =>
            tile(cert, cx, y + 6 + index * (tileHeight + gap), width),
          );
      });
    });
    // A certification of two neighbouring columns sits across the line between them, under the
    // taller of the two, as on the page.
    const below = new Map();
    for (const bridge of poster.bridges.filter((b) => b.row === row.id)) {
      const at = columnIndex.get(bridge.left);
      if (at === undefined) continue;
      const key = `${bridge.left}|${bridge.right}`;
      const start =
        below.get(key) ??
        Math.max(used.get(bridge.left) ?? 0, used.get(bridge.right) ?? 0);
      const lineX = left + labelWidth + (at + 1) * colWidth;
      bridge.certs.forEach((cert, index) => {
        const slot = start + index;
        if (slot < fits)
          tile(
            cert,
            lineX - colWidth / 2 + 4,
            y + 6 + slot * (tileHeight + gap),
            colWidth - 8,
          );
      });
      below.set(key, start + bridge.certs.length);
    }
  });
  const count =
    Object.values(poster.cells).flat(2).filter(Boolean).length +
    poster.bridges.reduce((sum, bridge) => sum + bridge.certs.length, 0);
  parts.push(
    `<text x="${left}" y="${H - 18}" ${FONT} font-size="16" font-weight="600" fill="#0f172a">msfthub.com/certs/guide/certification-poster/</text>`,
    `<text x="${right}" y="${H - 18}" text-anchor="end" ${FONT} font-size="14" fill="#475569">${count} certifications${day ? ` · ${escape(day)}` : ""}</text>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}
