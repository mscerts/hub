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
