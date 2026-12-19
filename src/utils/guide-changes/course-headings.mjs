// "On this page" of a course page whose headings are plain HTML. A course page with two versions (or a reworded-only
// course with marked tasks) writes its headings as HTML with ids of its own (scripts/lib/course-render.mjs
// htmlHeadings), because a markdown heading in two tabs would be listed twice and cannot carry a mark; Astro lists
// only markdown headings, so the list is read from the page's source here. The list is the first tab's, the one
// that is shown first (links to a heading in the other tab open that tab, docs/course-next.md).
import { daysUntil } from "../guide-change-date.mjs";

const HEADING = /<h([2-4]) id="([^"]+)">(.*?)<\/h\1>/g;
const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"' };

/** The words of a heading: its marks (the badges) are not part of the entry in the list. */
const textOf = (html) =>
  html
    .replace(/<span class="course-(?:mark|was)[^"]*">.*?<\/span>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot);/g, (entity) => ENTITIES[entity])
    .replace(/\s+/g, " ")
    .trim();

/**
 * The headings for the table of contents of a course page written with HTML headings, or null when the page has
 * none (an ordinary course page lists its markdown headings). \`now\` decides which tab is the first one: from the
 * effective day on a page with an upcoming course shows that course alone.
 */
export function courseHeadings(body, now = new Date()) {
  const all = [...String(body ?? "").matchAll(HEADING)].map((m) => ({
    depth: Number(m[1]),
    slug: m[2],
    text: textOf(m[3]),
  }));
  if (!all.length) return null;
  const effective =
    /<CourseVersions[^>]*\beffective="(\d{4}-\d{2}-\d{2})"/.exec(body)?.[1];
  let prefix = "";
  if (effective)
    prefix = daysUntil(effective, now) <= 0 ? "upcoming-" : "current-";
  else if (/<CourseVersions[^>]*\bpreviousLabel=/.test(body))
    prefix = "current-";
  return all.filter((heading) => heading.slug.startsWith(prefix));
}
