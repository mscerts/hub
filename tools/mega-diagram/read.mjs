// Makes the long descriptions (descriptions.json) readable: one string of up to 800 words becomes paragraphs, who
// the exam is for, the parts it tests with their weight, and what is good to know. Every word stays: only the comma or
// the "and" between two items of a list is replaced by the list itself. The page takes this module's own text
// (page.mjs), so it imports nothing and does not touch the page.

const SENTENCE_END = /^[.!?]["”)]?$/;

/** The sentences of a text. A full stop inside brackets ends none, and neither does one a small letter follows. */
function sentences(text) {
  const out = [];
  let from = 0;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth = Math.max(0, depth - 1);
    if (depth || text[i + 1] !== " " || !/[A-Z0-9"“(]/.test(text[i + 2] ?? ""))
      continue;
    if (!SENTENCE_END.test(text[i])) continue;
    out.push(text.slice(from, i + 1));
    from = i + 2;
  }
  out.push(text.slice(from));
  return out.map((item) => item.trim()).filter(Boolean);
}

const words = (text) => text.split(/\s+/).length;
const PARAGRAPH = 70; // words: about six lines of the details

/** Sentences as paragraphs of a length that is easy to read. */
function paragraphs(list) {
  const out = [];
  for (const sentence of list) {
    const last = out.at(-1);
    if (last && words(last) + words(sentence) <= PARAGRAPH)
      out[out.length - 1] = `${last} ${sentence}`;
    else out.push(sentence);
  }
  return out;
}

/** Cuts a text at every place outside brackets where `at` finds something: [piece, what was found, piece, …]. */
function cut(text, at) {
  const out = [];
  let from = 0;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth = Math.max(0, depth - 1);
    if (depth) continue;
    const found = at(text, i + 1);
    if (!found) continue;
    out.push(text.slice(from, i + 1), found);
    from = i + 1 + found.length;
    i = from - 1;
  }
  out.push(text.slice(from));
  return out;
}

/** "Containers (registries, scaling)" as a name and what is in it. Null for anything else. */
function named(item) {
  const from = item.indexOf(" (");
  if (from < 1 || !item.endsWith(")")) return null;
  // "a (b) for c (d)" has two brackets, and "x, y (z)" may be about y alone: neither is one name
  const inside = item.slice(from + 2, -1);
  let depth = 0;
  for (const char of inside) {
    if (char === "(") depth++;
    if (char === ")" && --depth < 0) return null;
  }
  const name = item.slice(0, from);
  return /[,;)]/.test(name) ? null : { name, detail: inside };
}

/**
 * A part as a list, where it is written as one: "name (what is in it), name (what is in it) and name (…)". An item
 * that is written differently keeps its own words as the detail of no name. Null for a part that is no such list.
 */
function groups(text) {
  const pieces = cut(text, (all, i) =>
    all[i - 1] === ")" ? all.slice(i).match(/^(?:, and |, | and )/)?.[0] : "",
  );
  const items = pieces
    .filter((_, i) => i % 2 === 0)
    .map((item) => item.replace(/\.$/, ""));
  const read = items.map((item) => named(item) ?? { name: "", detail: item });
  return read.filter(({ name }) => name).length < 2 ? null : read;
}

// "Implementing and managing storage (15-20%, 12 skills): …": a part of the exam, its weight and a note. An outline
// without weights gives only the note: "Preparing a trial balance (5 skills): …".
const PART =
  /(?<=^|[.!?)] )([A-Z](?:[^.:()]|\([^()%]*\)|\.(?=\S)|:(?= [a-z])){2,200}) \(([^()]*\d%[^()]*|\d+ skills?\b[^()]*)\): /g;
const AUDIENCE = /^(?:The|Its) audience\b/;
const WEIGHT = /^(?:about )?(\d+(?:[-–]\d+)?%)(?:, )?(.*)$/;

/**
 * @returns {{ about: string[], audience: string[], intro: string, parts: { name: string, weight: string,
 *   note: string, text: string, groups: { name: string, detail: string }[] | null }[], more: string[] }}
 */
export function readable(text) {
  const heads = [...text.matchAll(PART)];
  const first = heads[0]?.index ?? text.length;
  const before = sentences(text.slice(0, first));
  // the sentence that announces the parts: "It has four parts, 98 skills in all."
  const intro =
    heads.length && /\bparts?\b/.test(before.at(-1) ?? "") ? before.pop() : "";
  const who = before.findIndex((item) => AUDIENCE.test(item));
  const about = who < 0 ? before : before.slice(0, who);
  const audience = who < 0 ? [] : before.slice(who);
  let more = [];
  const parts = heads.map((head, i) => {
    const [all, name, inBrackets] = head;
    const [, weight, note] = inBrackets.match(WEIGHT) ?? [, "", inBrackets];
    let body = text
      .slice(head.index + all.length, heads[i + 1]?.index ?? text.length)
      .trim();
    if (i === heads.length - 1) {
      const [own, ...rest] = sentences(body);
      body = own;
      more = rest;
    }
    return { name, weight, note, text: body, groups: groups(body) };
  });
  // some texts name the audience only after the parts
  const late = audience.length
    ? -1
    : more.findIndex((item) => AUDIENCE.test(item));
  if (late >= 0) audience.push(...more.splice(late, 1));
  return {
    about: paragraphs(about),
    audience: paragraphs(audience),
    intro,
    parts,
    more: paragraphs(more),
  };
}
