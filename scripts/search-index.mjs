#!/usr/bin/env node
/**
 * Builds the index of the site's search from the built pages (`pnpm search:index`, a step of `pnpm build`).
 *
 * The same as `pagefind --site dist`, except that Pagefind reads every page with a space between two texts that stand
 * apart on it and with a name for every section (scripts/lib/search-text.mjs). The pages in dist/ are not changed.
 *
 * Usage: node scripts/search-index.mjs [folder of the built site, default dist]
 */
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { close, createIndex } from "pagefind";
import { readableForSearch } from "./lib/search-text.mjs";

/** Writes <distDir>/pagefind and returns the number of pages in it: the ones with a data-pagefind-body element. */
export async function buildSearchIndex(distDir) {
  const check = ({ errors, ...rest }, what) => {
    if (errors.length > 0) throw new Error(`${what}: ${errors.join("; ")}`);
    return rest;
  };
  try {
    const { index } = check(await createIndex(), "Pagefind did not start");
    let pages = 0;
    const files = await readdir(distDir, { recursive: true });
    for (const file of files.filter((name) => name.endsWith(".html")).sort()) {
      const html = await readFile(join(distDir, file), "utf8");
      if (!html.includes("data-pagefind-body")) continue;
      const sourcePath = file.replaceAll("\\", "/");
      check(
        await index.addHTMLFile({
          sourcePath,
          content: readableForSearch(html),
        }),
        sourcePath,
      );
      pages++;
    }
    if (pages === 0) throw new Error(`no page in ${distDir} is searched`);
    check(
      await index.writeFiles({ outputPath: join(distDir, "pagefind") }),
      "the index was not written",
    );
    return pages;
  } finally {
    await close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const distDir = resolve(process.argv[2] ?? "dist");
  console.log(`Search index: ${await buildSearchIndex(distDir)} pages.`);
}
