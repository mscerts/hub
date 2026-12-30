/**
 * Pure URL and title helpers for client-side saved bookmarks.
 */

/**
 * @param {string} pathname
 * @returns {string}
 */
export function normalizeBookmarkPath(pathname) {
  const clean = (pathname || "/").split("?")[0]?.split("#")[0] || "/";
  if (clean === "/") return "/";
  return clean.endsWith("/") ? clean : `${clean}/`;
}

/**
 * @param {string} rawTitle
 * @returns {string}
 */
export function cleanBookmarkTitle(rawTitle) {
  const trimmed = String(rawTitle ?? "")
    .replace(/\s*[|–-]\s*Microsoft Certification Hub\s*$/i, "")
    .replace(/\s*[|–-]\s*MSFTHub\s*$/i, "")
    .trim();
  return trimmed || "Microsoft Certification Hub";
}

/**
 * The exam that a page belongs to, in small letters: its own page, its lab page, its course or its study guide changes
 * ("/certs/azure/az-104/", "/certs/labs/azure/az-104/", "/certs/courses/az-104/"). Every other page: undefined.
 * @param {string} pathname
 * @returns {string | undefined}
 */
export const examOfPath = (pathname) =>
  /^\/certs\/(?:[a-z0-9]+\/)+([a-z]{2,3}-\d{3,4})\/$/.exec(
    normalizeBookmarkPath(pathname),
  )?.[1];

/**
 * The exams of a reader's saved pages.
 * @param {{ path: string }[]} bookmarks
 */
export const savedExams = (bookmarks) =>
  [
    ...new Set(bookmarks.flatMap(({ path }) => examOfPath(path) ?? [])),
  ].sort();

/** The News page with the news about the saved exams (SAVED in news-view.mjs). */
export const SAVED_EXAMS_NEWS = "/news/?exam=saved";
