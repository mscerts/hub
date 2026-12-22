// Dragging with the mouse moves a box that is bigger than its room (the certification poster, and the diagram
// of its next steps) instead of selecting the text under the pointer.

/** What keeps its own press: a drag never starts on one of these. */
const CONTROLS = "a, button, input, select, label, summary, textarea";

export function dragToScroll(
  area: HTMLElement,
  {
    box = () => area,
    can,
    moving,
  }: {
    /** The box that scrolls, when it is not the area itself. */
    box?: () => HTMLElement;
    /** Whether there is anything to scroll. */
    can: () => boolean;
    /** Called when a drag starts to move the box (true) and when it has ended (false). */
    moving: (on: boolean) => void;
  },
) {
  let drag: {
    x: number;
    y: number;
    left: number;
    top: number;
    moved: boolean;
  } | null = null;
  const finish = () => {
    const moved = drag?.moved;
    drag = null;
    if (!moved) return;
    // The click that ends a drag does nothing. It comes right after the release or not at all (when the
    // button was released outside the window), so any later click is the visitor's own.
    const swallow = (event: MouseEvent) => {
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener("click", swallow, { capture: true });
    setTimeout(() => {
      window.removeEventListener("click", swallow, { capture: true });
      moving(false);
    }, 0);
  };
  area.addEventListener("pointerdown", (event) => {
    if (
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      !can() ||
      (event.target as HTMLElement).closest(CONTROLS)
    )
      return;
    const { scrollLeft: left, scrollTop: top } = box();
    drag = { x: event.clientX, y: event.clientY, left, top, moved: false };
  });
  area.addEventListener("selectstart", (event) => {
    if (drag) event.preventDefault();
  });
  window.addEventListener("pointermove", (event) => {
    if (!drag) return;
    // Released where the page could not see it.
    if (!(event.buttons & 1)) return finish();
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      window.getSelection()?.removeAllRanges();
      moving(true);
    }
    event.preventDefault();
    const scroller = box();
    scroller.scrollLeft = drag.left - dx;
    scroller.scrollTop = drag.top - dy;
  });
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
}
