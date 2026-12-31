export const searchRanking = {
  pageLength: 0.1,
  termFrequency: 0.1,
  termSaturation: 2,
  termSimilarity: 9,
  diacriticSimilarity: 0.8,
};

/**
 * How much of its score a page keeps that is only a record: a retired exam, an expired or paused offer (DocsShell.astro
 * marks it for the index with data-pagefind-filter). The words of a title decide most of a score, and Pagefind has no
 * weight for the title of a single page, so without this the expired beta vouchers of an exam stood above its own page.
 * Low enough that such a page follows every page that still counts and really is about the question, high enough that a
 * retired exam's own page stays first for its code, because the others only mention the code.
 */
const PAST_WEIGHT = 0.15;

/** The filter that finds the pages which are only a record. */
export const pastPages = { past: "yes" };

/**
 * The results in the order the search box lists them.
 * @param results What Pagefind found, best first.
 * @param past The ids of those that are only a record.
 */
export function rankResults<T extends { id: string; score: number }>(
  results: T[],
  past: ReadonlySet<string>,
): T[] {
  const score = (result: T) =>
    past.has(result.id) ? result.score * PAST_WEIGHT : result.score;
  return [...results].sort((a, b) => score(b) - score(a));
}

/** A section of a page that was found: the part from one heading to the next, with the places of the question's words. */
interface Section {
  title?: string;
  url?: string;
  weighted_locations?: Array<{ location: number; weight: number }>;
}

// words of a question that are in every section and say nothing about where the answer is
const FILLER = new Set(
  "a an and are at be can do does for from how i in is it my of on or the to what when where which who with you your".split(
    " ",
  ),
);

/** A word without its punctuation, accents and capitals: "AZ-104," and "az104" are the same one. */
const plain = (word: string) =>
  word
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .toLowerCase();

/**
 * The word of the question that a word of the page was found for. Pagefind does not say it, but it finds words with the
 * same beginning ("policies" for "policy", and the "area" of "exam-area"), so it is the one with the longest in common.
 */
function askedWord(found: string, question: string[]): string | undefined {
  let best: string | undefined;
  let longest = 0;
  for (const part of [found, ...found.split(/[^\p{L}\p{N}]+/u)].map(plain))
    for (const word of question) {
      let same = 0;
      while (same < word.length && word[same] === part[same]) same++;
      if (same > longest) [best, longest] = [word, same];
    }
  return best;
}

/**
 * The sections of a page that fit the question best, for the links under its result: those with the most different words
 * of the question, among them those that have the words in a heading, which weighs more than the text below it. A word
 * that is in the page's title ("AZ-104") counts only when there is no other one, because the whole page is about it.
 * Pagefind gives the sections in the order of the page, and the part above the first heading as one of them: its link is
 * the one of the page itself, so it is left out. Of the sections with the same name ("Fundamentals", which every area of a
 * course has) only the best one is listed.
 */
export function bestSections<T extends Section>(
  page: { raw_content?: string; sub_results?: T[]; meta?: { title?: string } },
  question: string,
  limit = 3,
): T[] {
  const text = (page.raw_content ?? "").split(/[^\S\uFEFF]+/); // the way Pagefind counts the places
  const title = (page.meta?.title ?? "").split(/\s+/).map(plain);
  const all = question.split(/\s+/).map(plain).filter(Boolean);
  const telling = all.filter((word) => !FILLER.has(word));
  const inside = telling.filter(
    (word) => !title.some((of) => of.startsWith(word.replace(/s$/, ""))),
  );
  const asked = [inside, telling, all].find((words) => words.length > 0) ?? [];
  return (page.sub_results ?? [])
    .filter(({ title, url }) => title && url?.includes("#"))
    .map((section) => {
      const places = section.weighted_locations ?? [];
      const heaviest = new Map<string, number>();
      for (const { location, weight } of places) {
        const word = askedWord(text[location] ?? "", asked);
        if (word) heaviest.set(word, Math.max(weight, heaviest.get(word) ?? 0));
      }
      const weight = [...heaviest.values()].reduce((sum, one) => sum + one, 0);
      return { section, fit: [heaviest.size, weight, places.length] };
    })
    .sort(({ fit: a }, { fit: b }) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])
    .map(({ section }) => section)
    .filter(
      ({ title }, i, all) => all.findIndex((of) => of.title === title) === i,
    )
    .slice(0, limit);
}
