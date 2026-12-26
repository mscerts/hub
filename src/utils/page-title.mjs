// The title of a page in search results and browser tabs (<title>).

/** "AZ-104: Microsoft Azure Administrator Study Materials", as src/utils/social/cards.mjs titles the pages of an exam. */
const NAMES_THE_EXAM = /^[A-Z]{2,3}-\d{3,4}: /;

/**
 * The exam, lab, course and Study Guide Changes pages of an exam say its official name, so that somebody who searches
 * for "Azure Administrator" sees what the page is about: the title they show themselves only has the code. They end in
 * the short name of the site, because a search engine shows about 60 characters.
 * @param {string} title The page's own title, "AZ-104 Study Materials".
 * @param {string} [shared] The page's title in shared links (the social card's).
 */
export function pageTitle(title, shared) {
  return shared && NAMES_THE_EXAM.test(shared)
    ? `${shared} | MSFTHub`
    : `${title} | Microsoft Certification Hub`;
}
