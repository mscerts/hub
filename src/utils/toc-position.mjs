// The two sums of "On this page" (src/components/docs/client/toc.ts): which section the reader is in, and how far
// the list has to scroll to show its entry. Pure.

/**
 * The index of the section the reader is in: the last heading that has reached `line` (`tops` are the distances of
 * the headings from the top of the window, in the order of the page). Above the first heading it is the first
 * section. -1 without a heading.
 */
export function activeHeading(tops, line) {
  return tops.length
    ? Math.max(
        0,
        tops.findLastIndex((top) => top <= line),
      )
    : -1;
}

/**
 * Where a list that scrolls on its own has to be scrolled to, so that an entry is in its middle; null while the
 * entry is in the middle half already, so that the list does not move with every section. `list` and `entry` are
 * `{ top, height }` in the window, `scrolled` is how far the list is scrolled now.
 */
export function listScroll(list, entry, scrolled) {
  if (!list.height) return null;
  const middle = entry.top + entry.height / 2 - (list.top + list.height / 2);
  return Math.abs(middle) <= list.height / 4 ? null : scrolled + middle;
}
