// Builds a small PDF the way Microsoft Word lays out an exam skills outline (scripts/lib/skills-outline.mjs): a
// title in large type, skill groups with weights, subgroups and tasks behind a bullet in a symbol font. The text
// is in a Flate-compressed content stream, one BT/ET block per line inside q/Q like Word writes it, and a line can
// set a character spacing that its Q must take back.

import { deflateSync } from "node:zlib";

// WinAnsi bytes: an en dash is 0x96 there.
const escape = (text) =>
  text.replace(/[\\()]/g, (c) => `\\${c}`).replace(/\u2013/g, "\\226");

/**
 * lines: [{ text, size?, x?, bullet?, charSpacing? }], top to bottom on one page. A line may also be split into
 * `runs` (strings) that are written as separate text objects next to each other, the way Word splits a line
 * where a space, a hyphen or a spell check boundary falls.
 */
export function outlinePdf(lines) {
  const content = [];
  let y = 740;
  for (const line of lines) {
    const size = line.size ?? 11;
    let x = line.x ?? (line.bullet ? 108 : 72);
    if (line.bullet) {
      content.push(
        `q BT /F2 ${size} Tf 1 0 0 1 ${x - 18} ${y} Tm (\\267) Tj ET Q`,
      );
    }
    for (const run of line.runs ?? [line.text]) {
      const spacing = line.charSpacing ? `${line.charSpacing} Tc ` : "";
      content.push(
        `q BT /F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm ${spacing}(${escape(run)}) Tj ET Q`,
      );
      // Helvetica's average width, close enough for the next run's position.
      x += run.length * size * 0.5;
    }
    y -= size * 1.6;
  }
  const stream = deflateSync(Buffer.from(content.join("\n"), "latin1"));
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 126 /Widths 7 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>",
    null,
    `[${Array.from({ length: 95 }, () => 500).join(" ")}]`,
  ];
  const parts = [Buffer.from("%PDF-1.7\n", "latin1")];
  const offsets = [];
  let length = parts[0].length;
  objects.forEach((body, i) => {
    offsets.push(length);
    const chunk =
      body === null
        ? Buffer.concat([
            Buffer.from(
              `${i + 1} 0 obj\n<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`,
              "latin1",
            ),
            stream,
            Buffer.from("\nendstream\nendobj\n", "latin1"),
          ])
        : Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, "latin1");
    parts.push(chunk);
    length += chunk.length;
  });
  const xref = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n `),
    `trailer << /Size ${objects.length + 1} /Root 1 0 R >>`,
    "startxref",
    String(length),
    "%%EOF",
  ].join("\n");
  parts.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(parts);
}

/** The lines of a small outline of `code`, in the layout of Microsoft's outlines. */
export function outlineLines(code, { extraTask = null } = {}) {
  return [
    {
      text: `Exam ${code}: Microsoft Word 2099 (Microsoft 365`,
      size: 28,
      x: 106,
      charSpacing: -0.446,
    },
    { text: "Apps) – Skills Measured", size: 28, x: 97 },
    {
      text: "Manage documents (20–25%)",
      size: 16,
      runs: ["Manage documents (20", "–", "25%)"],
    },
    { text: "Navigate within documents", size: 13 },
    { text: "Search for text", bullet: true },
    {
      text: "Show and hide formatting symbols and hidden text",
      bullet: true,
      runs: ["Show and hide formatting symbols and hid", "den text"],
    },
    { text: "Format documents", size: 13 },
    {
      text: "Modify built-in document properties",
      bullet: true,
      runs: ["Modify built", "-", "in document properties"],
    },
    ...(extraTask ? [{ text: extraTask, bullet: true }] : []),
    { text: "Manage tables and lists (75–80%)", size: 16 },
    { text: "Create tables", size: 13 },
    { text: "Convert text to tables", bullet: true },
    { text: "Switch rows and columns", bullet: true },
  ];
}
