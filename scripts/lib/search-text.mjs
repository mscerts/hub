/**
 * A page the way the site's search should read it: with a space between two texts that stand apart on the page. Pure;
 * scripts/search-index.mjs uses it.
 *
 * Pagefind joins two texts into one word unless the HTML has white space between them, a paragraph, a list item, a
 * heading, a <div>, a <section> or a <td> begins or ends there, or an element with an id begins. Astro removes the line
 * breaks between elements, so the title and the description of a card, two cards, two <th> of a table and two buttons
 * came out as one word ("SolutionsValidate", "WhatResult") on 257 of the 291 pages until December 29, 2026. The pages
 * themselves stay as they are.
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

export function keepTextsApart(html) {
  const offsets = [];
  let before = ""; // the text that the next one would be joined to
  let apart = false;
  let afterLink = false;
  const text = ({ value, sourceCodeLocation }) => {
    if (
      before &&
      !/^\s/.test(value) &&
      (apart || (ENDS_A_WORD.test(before) && STARTS_A_WORD.test(value)))
    )
      offsets.push(sourceCodeLocation.startOffset);
    before = /\s$/.test(value) ? "" : value;
    apart = afterLink = false;
  };
  const visit = (node, searched) => {
    if (node.nodeName === "#text") return searched && text(node);
    if (LEFT_OUT.has(node.tagName) || has(node, "data-pagefind-ignore")) return;
    const block = !INLINE.has(node.tagName);
    const link = node.tagName === "a";
    if (block || (link && afterLink)) apart = true;
    for (const child of node.childNodes ?? [])
      visit(child, searched || has(node, "data-pagefind-body"));
    if (block) apart = true;
    if (link) afterLink = true;
  };
  visit(parse(html, { sourceCodeLocationInfo: true }), false);
  let from = 0;
  let out = "";
  for (const offset of offsets) {
    out += `${html.slice(from, offset)} `;
    from = offset;
  }
  return out + html.slice(from);
}
