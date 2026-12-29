/**
 * The pictures of the content pages. A page names a picture of public/ (`<img src="/summary.png" alt="..."/>`), and
 * the built page shows WebP copies of it instead: as wide as the text column on a normal and on a high-resolution
 * screen, with the size of the picture, so that nothing jumps, and loaded only when the reader gets near it. The
 * plugin rehype-content-pictures.mjs writes the tags and src/pages/pictures/ makes the copies. The picture itself
 * keeps its address, which other sites and the Markdown copies link.
 */
import { createHash } from "node:crypto";
import { globSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { basename, extname, resolve } from "node:path";
import sharp from "sharp";

/** The text column of a docs page is 816 CSS pixels wide at most (DocsShell.astro). */
export const COLUMN_WIDTH = 816;
const COPY_WIDTHS = [COLUMN_WIDTH, 2 * COLUMN_WIDTH];
/** A change of these settings gives every copy a new name, because browsers keep the copies for a year. */
const WEBP = { quality: 82, smartSubsample: true };

/**
 * @typedef {{ width: number, name: string, path: string }} Copy
 * @typedef {{ src: string, width: number, height: number, copies: Copy[] }} Picture
 */

const LOCAL_PICTURE = /^\/(?!\/)[\w./-]+\.(?:png|jpe?g)$/i;
/** @type {Map<string, Promise<Picture | null>>} */
const known = new Map();

/** @param {string} src @returns {Promise<Picture | null>} */
async function readPicture(src) {
  let source;
  try {
    source = await readFile(resolve("public", `.${src}`));
  } catch {
    return null;
  }
  const { width, height } = await sharp(source).metadata();
  const digest = createHash("sha256")
    .update(source)
    .update(JSON.stringify(WEBP))
    .digest("hex")
    .slice(0, 10);
  const name = basename(src, extname(src)).toLowerCase();
  const widths = [...new Set(COPY_WIDTHS.map((copy) => Math.min(copy, width)))];
  return {
    src,
    width,
    height,
    copies: widths.map((copy) => ({
      width: copy,
      name: `${name}-${digest}-${copy}`,
      path: `/pictures/${name}-${digest}-${copy}.webp`,
    })),
  };
}

/**
 * Size and copies of a picture of public/, or null for any other address (another site, an SVG, a missing file).
 * @param {unknown} src
 * @returns {Promise<Picture | null>}
 */
export async function contentPicture(src) {
  if (typeof src !== "string" || !LOCAL_PICTURE.test(src) || src.includes(".."))
    return null;
  const picture = known.get(src) ?? readPicture(src);
  known.set(src, picture);
  return picture;
}

/**
 * Every picture of public/ that a content page names, whether as a tag or in Markdown.
 * @returns {Promise<Picture[]>}
 */
export async function contentPictures(folder = "src/content") {
  const named = new Set();
  for (const file of globSync(`${folder}/**/*.{md,mdx}`)) {
    const text = await readFile(file, "utf8");
    for (const [, tag, link] of text.matchAll(
      /<img\b[^>]*?\ssrc=["']([^"']+)["']|!\[[^\]]*\]\(([^)\s]+)/g,
    ))
      named.add(tag ?? link);
  }
  const pictures = await Promise.all([...named].sort().map(contentPicture));
  return pictures.filter((picture) => picture !== null);
}

/** The WebP copy of a picture at one width. @param {string} src @param {number} width */
export function renderCopy(src, width) {
  return sharp(resolve("public", `.${src}`))
    .resize({ width })
    .webp(WEBP)
    .toBuffer();
}

/**
 * Gives the copies of a list by their place in it. The build asks for one after the other; the next ones are made
 * meanwhile, which takes a third of the time.
 * @param {{ src: string, width: number }[]} list
 */
export function copyMaker(
  list,
  ahead = availableParallelism(),
  render = renderCopy,
) {
  /** @type {Map<number, Promise<Buffer>>} */
  const work = new Map();
  /** @param {number} index @returns {Promise<Buffer>} */
  return async (index) => {
    for (const [place, { src, width }] of list
      .slice(index, index + ahead)
      .entries()) {
      if (work.has(index + place)) continue;
      const copy = render(src, width);
      copy.catch(() => {}); // The build stops when it asks for this copy, not before.
      work.set(index + place, copy);
    }
    const copy = work.get(index);
    work.delete(index);
    if (!copy) throw new Error(`There is no picture ${index}.`);
    return copy;
  };
}
