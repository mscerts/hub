// The content pages as Astro's collections hold them (id, frontmatter, body), read from the files, for tests of code
// that gets a collection from a page.
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseFrontmatter } from "@astrojs/markdown-remark";

const content = resolve(import.meta.dirname, "../../../src/content");
const DAYS = ["voucherStarts", "voucherEnds", "reviewBy"];

/** The entries of src/content/<name>/, without drafts; a voucher's days are Dates, as the schema makes them. */
export function docsCollection(name) {
  const dir = join(content, name);
  return readdirSync(dir, { recursive: true })
    .map((file) => String(file).replaceAll("\\", "/"))
    .filter((file) => /\.mdx?$/.test(file))
    .sort()
    .map((file) => {
      const { frontmatter: data, content: body } = parseFrontmatter(
        readFileSync(join(dir, file), "utf8"),
      );
      for (const key of DAYS)
        if (typeof data[key] === "string") data[key] = new Date(data[key]);
      return { id: file.replace(/\.mdx?$/, "").toLowerCase(), data, body };
    })
    .filter((entry) => entry.data.draft !== true);
}
