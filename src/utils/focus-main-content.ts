/**
 * Gives the focus to the main content, the target of the skip link, and leaves the page where it is. For a button that
 * is gone after it was pressed: without this the focus falls back to the start of the page, or to an element that the
 * browser then scrolls to.
 */
export function focusMainContent(): void {
  const skipLink = document.querySelector<HTMLAnchorElement>(".skip-to-main");
  const target =
    skipLink && document.getElementById(skipLink.hash.replace(/^#/, ""));
  target?.focus({ preventScroll: true });
}
