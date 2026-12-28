/** Small readers for the Markdown that src/utils/markdown/serializeMdx.ts of the site writes. */

/** A title without the backslashes that Markdown needs in it: "C\#" is "C#". */
export const plainTitle = (markdown: string): string =>
  markdown.replace(/\\([^A-Za-z0-9\s])/g, "$1").trim();

export interface Part {
  title: string;
  /** The part with its heading. */
  text: string;
}

/** Cuts a text at its headings of one level: what stands above the first of them, and the parts they open. */
export function cutAt(
  level: number,
  text: string,
): { before: string; parts: Part[] } {
  const mark = `${"#".repeat(level)} `;
  const pieces = text.split(new RegExp(`^(?=${mark})`, "m"));
  const before = pieces[0]?.startsWith(mark) ? "" : (pieces.shift() ?? "");
  return {
    before: before.trim(),
    parts: pieces.map((piece) => ({
      title: plainTitle(piece.slice(mark.length).split("\n", 1)[0] ?? ""),
      text: piece.trim(),
    })),
  };
}

/** The titles of the link cards in a text: the lines of a list that begin with a link. */
export const linkTitles = (text: string): string[] =>
  [...text.matchAll(/^[*-] \[((?:[^\]\\]|\\.)+)\]\(/gm)].map(
    ([, title = ""]) => plainTitle(title),
  );
