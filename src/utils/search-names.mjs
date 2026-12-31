// The names of an exam that its page hardly mentions, for the site's search (Pagefind): the official exam name and the
// certification the exam is for. The heading of an exam page only says "AZ-104 Study Materials", so without these names
// a visitor who searches for "Azure Administrator" doesn't find the page. DocsShell.astro puts them into the page as
// Pagefind metadata, and scripts/verify-public-routes.mjs fails a build that leaves the exam name out.

/**
 * @typedef {object} SearchNames
 * @property {string} code "AZ-104": a search for the code lists the exam page before the other pages with the code in their title.
 * @property {string} title What the search shows as the page's title: "AZ-104 Study Materials: Microsoft Azure Administrator".
 * @property {string} [certification] "Microsoft Certified: Azure Administrator Associate".
 */

/**
 * The names the search knows the page of an exam by.
 * @param {string} code The exam code, "AZ-104".
 * @param {{ title: string, examName?: string }} page The page's title and the official exam name.
 * @param {{ title: string, exams: string[] }[]} certifications `certifications` of src/data_files/learn-exams.json.
 * @returns {SearchNames}
 */
export function searchNames(code, { title, examName }, certifications) {
  const certification = certifications
    .filter(({ exams }) => exams.includes(code))
    .map((entry) => entry.title)
    .join(", ");
  return {
    code,
    title: examName ? `${title}: ${examName}` : title,
    ...(certification ? { certification } : {}),
  };
}
