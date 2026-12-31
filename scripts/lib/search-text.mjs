/**
 * A page the way the site's search should read it: with a space between two texts that stand apart on the page, and with
 * a name for every section. Pure; scripts/search-index.mjs uses it.
 *
 * Pagefind joins two texts into one word unless the HTML has white space between them, a paragraph, a list item, a
 * heading, a <div>, a <section> or a <td> begins or ends there, or an element with an id begins. Astro removes the line
 * breaks between elements, so the title and the description of a card, two cards, two <th> of a table and two buttons
 * came out as one word ("SolutionsValidate", "WhatResult") on 257 of the 291 pages until December 29, 2026.
 *
 * A section is named after its heading, without the words that stand in an <ins> or a <del> there. So the changed skill
 * areas of the Study Guide Changes pages were called "and ( )", and what was found in a new or a removed one was listed
 * under the area above it. The index now reads the new words of a heading as plain text; the old ones stay in the <del>,
 * where they are found without being part of the name, and a removed area is called "Removed: ...". The marks of a
 * changed skill on a course page ("Reworded from January 11, 2027", "Was: ...") become a <del> for the same reason: "On
 * this page" leaves them out of the names as well (src/components/docs/client/toc.ts).
 *
 * A section lasts until the next heading with an id. A tab with headings of its own (the "Current" and "History" tabs of
 * a Study Guide Changes page) is therefore a section too, named after the tab: without that, its text was listed under
 * the last heading of the tab before it.
 *
 * The pages themselves stay as they are.
 */
import { parse } from "parse5";

// what stands inside a line of text; between two of these only a new word is kept apart, so that <code>pod</code>s and
// <b>AZ</b>-104 stay one word. Two links are always two texts: a card can be called "sys.views"
const INLINE = new Set(
  "a abbr b bdi bdo cite code data del dfn em font i ins kbd mark q s samp small span strong sub sup time u var wbr".split(
    " ",
  ),
);
// what Pagefind 1.6 leaves out
const LEFT_OUT = new Set(
  "head style script noscript label form svg footer nav iframe template".split(
    " ",
  ),
);
const ENDS_A_WORD = /[\p{L}\p{N})\]%.:?!”"]$/u;
const STARTS_A_WORD = /^[\p{Lu}\p{N}(["“]/u;

const has = (node, name) => node.attrs?.some((attr) => attr.name === name);

const classes = (node) =>
  node.attrs?.find((attr) => attr.name === "class")?.value.split(/\s+/) ?? [];
/** What a heading has besides its name: the words that are gone, and the marks of a changed skill. */
const besideTheName = (node) =>
  node.tagName === "del" ||
  classes(node).some((name) => name === "course-mark" || name === "course-was");
const nameOf = (node) =>
  besideTheName(node)
    ? ""
    : (node.value ?? "") + (node.childNodes ?? []).map(nameOf).join("");

/** What the index reads in place of some tags of a heading, as `[from, to, text]` of the page's HTML. */
function nameOfSection(heading) {
  const edits = [];
  const removed = !/[\p{L}\p{N}]/u.test(nameOf(heading));
  const read = (node, tag, before = "") => {
    const { startTag, endTag } = node.sourceCodeLocation;
    edits.push(
      [startTag.startOffset, startTag.endOffset, `<${tag}>${before}`],
      [endTag.startOffset, endTag.endOffset, `</${tag}>`],
    );
  };
  const visit = (parent) =>
    parent.childNodes?.forEach((node, i) => {
      if (removed && node.tagName === "del")
        read(node, "span", edits.length === 0 ? "Removed: " : "");
      else if (node.tagName === "ins") read(node, "span");
      else if (node.tagName !== "del")
        besideTheName(node) ? read(node, "del") : visit(node);
      else {
        // "(<del>10%</del> <ins>20%</ins>)" is "(20%)": the space between the two belongs to the old words
        const [space, next] = parent.childNodes.slice(i + 1, i + 3);
        if (next?.tagName === "ins" && /^\s+$/.test(space.value ?? ""))
          edits.push([
            node.sourceCodeLocation.endTag.startOffset,
            space.sourceCodeLocation.endOffset,
            `${space.value}</del>`,
          ]);
      }
    });
  visit(heading);
  return edits;
}

const HEADING = /^h[1-6]$/;
const holds = (node, matches) =>
  (node.childNodes ?? []).some(
    (child) => matches(child) || holds(child, matches),
  );

/** The edits that make every tab but the first a section, when the tabs have headings (Tabs.astro, render-tabs.mjs). */
function sectionPerTab(wrapper) {
  const label = (node) => has(node, "data-docs-tab-fallback");
  const panels = wrapper.childNodes.filter((node) =>
    has(node, "data-docs-tabs-content"),
  );
  const own = (node) => HEADING.test(node.tagName) && !label(node);
  if (!panels.some((panel) => holds(panel, own))) return [];
  return panels.slice(1).flatMap((panel) => {
    const heading = panel.childNodes.find(label);
    const id = panel.attrs.find((attr) => attr.name === "id")?.value;
    if (!heading || !id) return [];
    const end = heading.sourceCodeLocation.startTag.endOffset - 1;
    return [[end, end, ` id="${id}"`]];
  });
}

export function readableForSearch(html) {
  const edits = [];
  let before = ""; // the text that the next one would be joined to
  let apart = false;
  let afterLink = false;
  const text = ({ value, sourceCodeLocation }) => {
    if (
      before &&
      !/^\s/.test(value) &&
      (apart || (ENDS_A_WORD.test(before) && STARTS_A_WORD.test(value)))
    )
      edits.push([
        sourceCodeLocation.startOffset,
        sourceCodeLocation.startOffset,
        " ",
      ]);
    before = /\s$/.test(value) ? "" : value;
    apart = afterLink = false;
  };
  const visit = (node, searched) => {
    if (node.nodeName === "#text") return searched && text(node);
    if (LEFT_OUT.has(node.tagName) || has(node, "data-pagefind-ignore")) return;
    if (searched && HEADING.test(node.tagName) && has(node, "id"))
      edits.push(...nameOfSection(node));
    if (searched && has(node, "data-docs-tabs-content-wrapper"))
      edits.push(...sectionPerTab(node));
    const block = !INLINE.has(node.tagName);
    const link = node.tagName === "a";
    if (block || (link && afterLink)) apart = true;
    for (const child of node.childNodes ?? [])
      visit(child, searched || has(node, "data-pagefind-body"));
    if (block) apart = true;
    if (link) afterLink = true;
  };
  visit(parse(html, { sourceCodeLocationInfo: true }), false);
  let done = 0;
  let out = "";
  for (const [from, to, text] of edits.sort((a, b) => a[0] - b[0])) {
    out += html.slice(done, from) + text;
    done = to;
  }
  return out + html.slice(done);
}
