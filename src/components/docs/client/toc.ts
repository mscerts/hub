// "On this page": marks the section the reader is in and keeps its entry in view in the list, also where the
// list scrolls on its own. An entry whose section is in a closed tab opens that tab. A course page with two
// versions hands over the headings of the version that is open (`setTocHeadings`, CourseVersions.astro).
import { activeHeading, listScroll } from "@utils/toc-position.mjs";

type Entry = { link: HTMLAnchorElement; element: HTMLElement };

/** A page that has not scrolled for this long has arrived. */
const SCROLL_SETTLED_MS = 200;

const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where a link to this section puts it: below the page's sticky bars. */
const landing = (element: HTMLElement | undefined) => {
  if (!element) return 0;
  const padding = getComputedStyle(document.documentElement).scrollPaddingTop;
  const margin = getComputedStyle(element).scrollMarginTop;
  // "auto" is no number
  return (parseFloat(padding) || 0) + (parseFloat(margin) || 0) + 2;
};

/** Whether a section is on the page now, and not in a closed tab or dropdown. */
const isShown = (element: HTMLElement) =>
  element.checkVisibility?.() ?? element.getClientRects().length > 0;

/** The words of a heading, without the badges of a course version and the button that copies its link. */
const textOf = (heading: HTMLElement) => {
  const copy = heading.cloneNode(true) as HTMLElement;
  copy
    .querySelectorAll(".course-mark, .course-was, .heading-anchor")
    .forEach((extra) => extra.remove());
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
};

const lists = new Set<(headings: HTMLElement[]) => void>();
let handedOver: HTMLElement[] | null = null;

/** Lists these headings instead of the ones the page was built with. */
export function setTocHeadings(headings: HTMLElement[]): void {
  handedOver = headings;
  lists.forEach((list) => list(headings));
}

function initToc(root: HTMLElement) {
  const list = root.querySelector<HTMLElement>("ul");
  const item = list?.querySelector("li");
  if (!list || !item) return;
  const blank = item.cloneNode(true) as HTMLElement;
  const scroller = root.closest<HTMLElement>("[data-docs-toc-scroll]");

  const mobileDetails = root.closest<HTMLDetailsElement>(".docs-mobile-toc");
  const summary = mobileDetails?.querySelector<HTMLElement>("summary");
  const currentLabel = mobileDetails?.querySelector<HTMLElement>(
    "[data-docs-toc-current]",
  );
  const noSection = currentLabel?.textContent ?? "";

  let entries: Entry[] = [];
  let active: Entry | undefined;
  // the entry that was clicked: it stays marked until the reader scrolls on, also when its section is so far
  // down that it can't reach the line
  let pinned: Entry | undefined;
  let release: ReturnType<typeof setTimeout> | undefined;
  const pin = (entry = pinned) => {
    pinned = entry;
    clearTimeout(release);
    release = setTimeout(() => {
      pinned = undefined;
    }, SCROLL_SETTLED_MS);
  };

  /** Scrolls the list, and only the list, to the marked entry; not while the pointer is over it. */
  const followReader = (behavior: ScrollBehavior = "smooth") => {
    if (!scroller || !active || scroller.matches(":hover")) return;
    const top = listScroll(
      scroller.getBoundingClientRect(),
      active.link.getBoundingClientRect(),
      scroller.scrollTop,
    );
    if (top !== null)
      scroller.scrollTo({ top, behavior: reducedMotion() ? "auto" : behavior });
  };

  const placeRail = () => {
    const y = active
      ? active.link.offsetTop + active.link.offsetHeight / 2
      : 0;
    root.style.setProperty("--toc-active-y", `${y}px`);
  };

  const setActive = (entry: Entry | undefined) => {
    if (entry === active) return;
    if (active) {
      delete active.link.dataset.docsTocActive;
      active.link.removeAttribute("aria-current");
    }
    active = entry;
    if (active) {
      active.link.dataset.docsTocActive = "true";
      active.link.setAttribute("aria-current", "location");
    }
    if (currentLabel)
      currentLabel.textContent = active?.link.textContent?.trim() || noSection;
    placeRail();
    followReader();
  };

  const resolveActive = () => {
    if (pinned) {
      setActive(pinned);
      return;
    }
    const shown = entries.filter(({ element }) => isShown(element));
    const index = activeHeading(
      shown.map(({ element }) => element.getBoundingClientRect().top),
      Math.max(window.innerHeight * 0.22, landing(shown[0]?.element)),
    );
    setActive(shown[index]);
  };

  const readEntries = () => {
    entries = Array.from(
      list.querySelectorAll<HTMLAnchorElement>("[data-docs-toc-link]"),
    ).flatMap((link) => {
      const element = document.getElementById(link.dataset.docsTocSlug ?? "");
      return element ? [{ link, element }] : [];
    });
    pinned = undefined;
    setActive(undefined);
    resolveActive();
  };

  const listHeadings = (headings: HTMLElement[]) => {
    list.replaceChildren(
      ...headings.map((heading) => {
        const entry = blank.cloneNode(true) as HTMLElement;
        const link = entry.querySelector<HTMLAnchorElement>("a")!;
        link.setAttribute("href", `#${heading.id}`);
        link.dataset.docsTocSlug = heading.id;
        link.dataset.docsTocDepth = heading.tagName.slice(1);
        link.textContent = textOf(heading);
        return entry;
      }),
    );
    readEntries();
  };

  if (mobileDetails) {
    const closeMobile = () => {
      mobileDetails.open = false;
    };
    document.addEventListener("pointerdown", (event) => {
      if (event.target instanceof Node && !mobileDetails.contains(event.target))
        closeMobile();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !mobileDetails.open) return;
      closeMobile();
      event.preventDefault();
      summary?.focus({ preventScroll: true });
    });
    mobileDetails.addEventListener("toggle", () => {
      if (mobileDetails.open) followReader("auto");
    });
  }

  list.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest<HTMLElement>(
      "[data-docs-toc-link]",
    );
    const entry = entries.find((candidate) => candidate.link === link);
    if (
      !entry ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    )
      return;
    event.preventDefault();
    if (mobileDetails) {
      const focusWasInside = mobileDetails.contains(document.activeElement);
      mobileDetails.open = false;
      if (focusWasInside) summary?.focus({ preventScroll: true });
    }
    const { id } = entry.element;
    pin(entry);
    setActive(entry);
    if (!isShown(entry.element)) {
      // like a direct link to the section: the tabs open for the new address
      location.hash = id;
      return;
    }
    entry.element.scrollIntoView({
      behavior: reducedMotion() ? "auto" : "smooth",
    });
    history.pushState(null, "", `#${id}`);
  });

  let frame = 0;
  const update = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      resolveActive();
    });
  };
  window.addEventListener(
    "scroll",
    () => {
      if (pinned) pin();
      else update();
    },
    { passive: true },
  );
  window.addEventListener("resize", () => {
    placeRail();
    update();
  });
  // another tab or dropdown is open now
  const content = document.querySelector(".docs-content");
  if (content) new ResizeObserver(update).observe(content);
  scroller?.addEventListener("pointerleave", () => followReader());

  lists.add(listHeadings);
  if (handedOver) listHeadings(handedOver);
  else readEntries();
}

export default function initializeToc(): void {
  document.querySelectorAll<HTMLElement>("[data-docs-toc]").forEach(initToc);
}
