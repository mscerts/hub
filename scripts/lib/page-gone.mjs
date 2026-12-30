/**
 * What the own page of a course or an Applied Skill says when Microsoft's list no longer names it. The list alone
 * proves nothing: MS-102T00 was missing from it on November 1, 2026, a month before Microsoft retired it.
 *   "gone"     the address answers 404, or leads to another page of Learn (a retired course leads to the list of all
 *              courses, one for teachers to the educator center)
 *   "there"    the page still answers
 *   "unknown"  no usable answer
 * `status` and `url` (after all redirects) are the answer to a request for `address`. Used by the Learn Course
 * Tracker, the Learn Content Watch and the Applied Skills Monitor.
 */
export function pageState({ status, url }, address) {
  if (status === 404 || status === 410) return "gone";
  const asked = new URL(address);
  const answered = URL.parse(url ?? "");
  if (status !== 200 || answered?.host !== asked.host) return "unknown";
  // Learn puts the language in front of an address without one
  const page = ({ pathname }) =>
    pathname.toLowerCase().replace(/^\/[a-z]{2}-[a-z]{2}(?=\/)|\/$/g, "");
  return page(answered) === page(asked) ? "there" : "gone";
}
