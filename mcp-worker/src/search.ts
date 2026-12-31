/**
 * The search over the exam pages (msfthub_search_exams): word by word and in any order, best match first. A query
 * such as "Teams administrator" or "SC200" is not in any page as one piece of text, so each word is looked up in the
 * exam's code, its official name, the name of its certification, its description and the titles of its resources.
 * A word that few exams have ("kubernetes") counts more than one that most have ("azure"). The code of an exam that
 * has no page any more finds the exams that still list its material (AZ-204: AI-200).
 */
import { linkTitles } from "./markdown.ts";
import type { DocPage } from "./types.ts";

/** At most this many exams are returned. */
export const MAX_RESULTS = 10;
/** An exam with less than this share of the best exam's points is left out: it only has a common word of the query. */
const MIN_SHARE = 0.3;
/** Longer questions are cut: the words after these add nothing but work. */
const MAX_WORDS = 20;
/** An exam whose name has the words of the query next to each other goes before one that only has them all. */
const PHRASE_BONUS = 1.25;

/** Words that say nothing about which exam is meant. */
const FILLERS = new Set(
  (
    "a about an and any are as at be by can cert certificate certification certifications certified do does exam " +
    "exams for free from get guide how i in is it learn learning materials me microsoft my need of on or prep " +
    "prepare resources should someone study take that the to want what which who with"
  ).split(" "),
);

/** How people shorten product names. */
const SHORT_FORMS: Record<string, string[]> = {
  d365: ["dynamics", "365"],
  k8s: ["kubernetes"],
  m365: ["365"],
  "ms-365": ["365"],
  o365: ["365"],
};

/** What a word is worth where it is found. An exam that the query names by its code always comes first. */
const POINTS = {
  code: 1000,
  partOfCode: 10,
  name: 8,
  description: 3,
  resource: 1,
};

/** The words of a text. An exam code is one word, however it is written: "SC-200", "sc 200" or "sc200". */
export const wordsOf = (text = ""): string[] =>
  [
    ...text
      .toLowerCase()
      .matchAll(/\b([a-z]{2})[\s-]?(\d{3,4})\b|[a-z0-9]+/g),
  ].map(([word, letters, digits]) => (letters ? `${letters}-${digits}` : word));

const isTelling = (word: string): boolean => !FILLERS.has(word);

/**
 * How well a word of the query fits a word of a page, 0 to 1: the same word, the start of it ("network",
 * "networking"), or another form of it ("administrator", "administering"). Numbers and codes only fit exactly.
 */
function fit(word: string, other: string): number {
  if (word === other) return 1;
  if (word[0] !== other[0] || word.length < 3 || other.length < 3) return 0;
  if (/\d/.test(word + other)) return 0;
  let same = 1;
  while (same < word.length && word[same] === other[same]) same++;
  if (same === word.length) return 0.8;
  return same >= 4 && same >= 0.6 * Math.max(word.length, other.length)
    ? 0.7
    : 0;
}

interface SearchIndex {
  /** The exams, each with its official name and the name of its certification as words with a space between them. */
  exams: { doc: DocPage; names: string }[];
  /** Every word of the pages: the exams that have it (by number), with the most it is worth there. */
  words: Map<string, Map<number, number>>;
}

function buildIndex(docs: DocPage[]): SearchIndex {
  const words: SearchIndex["words"] = new Map();
  const exams = docs.map((doc, i) => {
    const add = (list: string[], points: number): void => {
      for (const word of list) {
        const places = words.get(word) ?? new Map<number, number>();
        places.set(i, Math.max(places.get(i) ?? 0, points));
        words.set(word, places);
      }
    };
    const code = doc.slug.split("/").pop() ?? "";
    const names = [...wordsOf(doc.examName), ...wordsOf(doc.certification)];
    add([code], POINTS.code);
    add(code.split("-"), POINTS.partOfCode);
    add(names, POINTS.name);
    add(wordsOf(doc.description), POINTS.description);
    for (const title of linkTitles(doc.body))
      add(wordsOf(title), POINTS.resource);
    return { doc, names: ` ${names.filter(isTelling).join(" ")} ` };
  });
  return { exams, words };
}

/**
 * A search over these exam pages: `(query) => DocPage[]`, best first. Nothing comes back for a query without a word
 * that tells exams apart ("Microsoft certification"). The pages are read once, at the first search.
 */
export function examSearch(docs: DocPage[]): (query: string) => DocPage[] {
  let index: SearchIndex | undefined;
  return (query) => {
    index ??= buildIndex(docs);
    const { exams, words } = index;
    const wanted = [
      ...new Set(
        wordsOf(query)
          .flatMap((word) => SHORT_FORMS[word] ?? [word])
          .filter(isTelling),
      ),
    ].slice(0, MAX_WORDS);

    const points = exams.map(() => 0);
    for (const word of wanted) {
      // the best place the word stands in counts, not the number of places
      const worth = exams.map(() => 0);
      for (const [other, places] of words) {
        const share = fit(word, other);
        if (share === 0) continue;
        for (const [i, value] of places)
          worth[i] = Math.max(worth[i] ?? 0, value * share);
      }
      const having = worth.filter((value) => value > 0).length;
      const rarity = Math.log(1 + exams.length / Math.max(1, having));
      worth.forEach((value, i) => {
        points[i] = (points[i] ?? 0) + value * rarity;
      });
    }

    const phrase = wanted.length > 1 ? ` ${wanted.join(" ")} ` : undefined;
    const ranked = exams.map(({ doc, names }, i) => ({
      doc,
      points:
        (points[i] ?? 0) *
        (phrase && names.includes(phrase) ? PHRASE_BONUS : 1),
    }));
    const best = Math.max(0, ...ranked.map((entry) => entry.points));
    return ranked
      .filter((entry) => entry.points > 0 && entry.points >= MIN_SHARE * best)
      .sort((a, b) => b.points - a.points)
      .slice(0, MAX_RESULTS)
      .map((entry) => entry.doc);
  };
}
