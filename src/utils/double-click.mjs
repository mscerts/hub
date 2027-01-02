// People double-click on links and buttons. When the first click has already changed what lies under the pointer
// (the next question of the roadmap, a list that was drawn anew), the second one would press something the visitor
// has not even seen. So a click that follows another one at once and at the same place counts only on the control
// that the first one hit.

/** How near (px) and how soon (ms, a phone's own double tap) a click comes after another one to belong to it. */
const NEAR = 24;
const SOON = 350;

/**
 * What a click presses. A label and its box are one control: a click on the label gives the box a click of its own.
 * @param {Element | null} target
 */
const controlOf = (target) =>
  target?.closest("label") ??
  target?.closest("a, button, summary, input, select") ??
  null;

/**
 * Decides click by click whether it counts. The browser's own count of a double click (`detail`) goes by the
 * speed the visitor has set for it, but a phone may not count taps at all, so the time counts as well.
 * @returns {(control: unknown, click: { detail: number, clientX: number, clientY: number, timeStamp: number }) => boolean}
 */
export function clickSeries() {
  /** @type {{ control: unknown, x: number, y: number, time: number } | null} */
  let first = null;
  return (control, { detail, clientX: x, clientY: y, timeStamp: time }) => {
    // From the keyboard or a script, which have no place (Firefox still counts Enter on a link as a first click).
    if (detail === 0 || (x === 0 && y === 0)) return true;
    const follows =
      first !== null &&
      Math.hypot(x - first.x, y - first.y) <= NEAR &&
      (detail > 1 || time - first.time < SOON);
    if (first && follows) {
      first.time = time;
      return control === first.control;
    }
    first = { control, x, y, time };
    return true;
  };
}

/**
 * Takes the clicks that do not count out of a part of the page, before its own listeners see them.
 * @param {HTMLElement} root
 */
export function ignoreStrayClicks(root) {
  const counts = clickSeries();
  root.addEventListener(
    "click",
    (event) => {
      if (
        counts(controlOf(/** @type {Element | null} */ (event.target)), event)
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
}
