import {
  cleanBookmarkTitle,
  normalizeBookmarkPath,
  SAVED_EXAMS_NEWS,
  savedExams,
} from "./bookmarks-format.mjs";

export { cleanBookmarkTitle, normalizeBookmarkPath };

export interface BookmarkEntry {
  path: string;
  title: string;
  addedAt: number;
}

const STORAGE_KEY = "msfthub_bookmarks_v1";
const MAX_BOOKMARKS = 50;

/** Tells other parts of the page that the saved pages have changed. */
export const BOOKMARKS_CHANGED = "msfthub:bookmarks";

export function readBookmarks(): BookmarkEntry[] {
  try {
    return readStoredBookmarks();
  } catch {
    return [];
  }
}

function readStoredBookmarks(): BookmarkEntry[] {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is BookmarkEntry =>
          Boolean(item) &&
          typeof item.path === "string" &&
          item.path.startsWith("/") &&
          typeof item.title === "string",
      )
      .slice(0, MAX_BOOKMARKS);
  } catch {
    return [];
  }
}

function toggleCurrentBookmark(
  path: string,
  title: string,
  current: BookmarkEntry[],
): string {
  const normalized = normalizeBookmarkPath(path);
  const exists = current.some((entry) => entry.path === normalized);
  if (!exists && current.length >= MAX_BOOKMARKS) {
    return `You’ve reached ${MAX_BOOKMARKS} bookmarks. Remove one to save this page.`;
  }
  const next = exists
    ? current.filter((entry) => entry.path !== normalized)
    : [
        {
          path: normalized,
          title: cleanBookmarkTitle(title),
          addedAt: Date.now(),
        },
        ...current,
      ];
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return "";
}

let initialized = false;

export function initBookmarksUI(): void {
  if (initialized || typeof document === "undefined") return;
  initialized = true;

  const currentPath = normalizeBookmarkPath(window.location.pathname);
  const getCurrentTitle = (): string => {
    const h1 = document.querySelector("main h1")?.textContent?.trim();
    return cleanBookmarkTitle(h1 || document.title);
  };

  const feedbackByButton = new Map<HTMLButtonElement, HTMLElement>();
  document
    .querySelectorAll<HTMLButtonElement>("[data-bookmark-page-btn]")
    .forEach((button) => {
      const feedback = document.createElement("p");
      feedback.setAttribute("role", "status");
      feedback.className =
        "basis-full text-xs text-red-700 empty:absolute dark:text-red-300";
      const list = button
        .closest("[data-bookmarks-menu]")
        ?.querySelector("[data-bookmarks-list]");
      if (list) list.before(feedback);
      else button.after(feedback);
      feedbackByButton.set(button, feedback);
    });
  const report = (button: HTMLButtonElement, message: string) => {
    feedbackByButton.forEach((feedback, trigger) => {
      feedback.textContent = trigger === button ? message : "";
    });
  };

  const renderAll = () => {
    const items = readBookmarks();
    const isSaved = items.some((item) => item.path === currentPath);

    document
      .querySelectorAll<HTMLElement>("[data-bookmarks-count]")
      .forEach((badge) => {
        badge.textContent = String(items.length);
        badge.hidden = items.length === 0;
      });

    document
      .querySelectorAll<HTMLButtonElement>("[data-bookmarks-menu-toggle]")
      .forEach((btn) => {
        btn.classList.toggle("text-blue-700", isSaved);
        btn.classList.toggle("dark:text-blue-300", isSaved);
      });

    document
      .querySelectorAll<HTMLButtonElement>("[data-bookmark-page-btn]")
      .forEach((btn) => {
        btn.setAttribute("aria-pressed", String(isSaved));
        const label = btn.querySelector<HTMLElement>(
          "[data-bookmark-page-label]",
        );
        if (label) {
          label.textContent =
            btn.dataset.bookmarkVariant === "menu"
              ? isSaved
                ? "Saved — remove this page"
                : "Bookmark this page"
              : isSaved
                ? "Saved"
                : "Save";
        }
      });

    document
      .querySelectorAll<HTMLElement>("[data-bookmarks-list]")
      .forEach((container) => {
        container.replaceChildren();
        if (items.length === 0) {
          const empty = document.createElement("p");
          empty.className =
            "px-3 py-3 text-xs text-neutral-600 dark:text-neutral-400";
          empty.textContent =
            "No saved pages yet. Bookmark exams, courses, labs, or vouchers for quick access.";
          container.appendChild(empty);
          return;
        }

        for (const [index, entry] of items.entries()) {
          const row = document.createElement("div");
          row.className =
            "group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 transition hover:bg-neutral-100 dark:hover:bg-neutral-800";

          const link = document.createElement("a");
          link.href = entry.path;
          link.className =
            "min-w-0 flex-1 no-underline focus-visible:ring-2 focus-visible:ring-orange-700 focus-visible:outline-none dark:focus-visible:ring-orange-300";

          const titleEl = document.createElement("span");
          titleEl.className =
            "block truncate text-sm font-semibold text-neutral-800 group-hover:text-blue-700 dark:text-neutral-200 dark:group-hover:text-blue-300";
          titleEl.textContent = entry.title;

          const pathEl = document.createElement("span");
          pathEl.className =
            "block truncate text-[0.7rem] text-neutral-600 dark:text-neutral-400";
          pathEl.textContent = entry.path;

          link.append(titleEl, pathEl);

          const removeBtn = document.createElement("button");
          removeBtn.type = "button";
          removeBtn.className =
            "inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition hover:bg-neutral-200 hover:text-neutral-800 focus-visible:ring-2 focus-visible:ring-orange-700 focus-visible:outline-none dark:hover:bg-neutral-700 dark:hover:text-white dark:focus-visible:ring-orange-300";
          removeBtn.setAttribute(
            "aria-label",
            `Remove bookmark for ${entry.title}`,
          );
          removeBtn.title = "Remove bookmark";
          removeBtn.textContent = "×";
          removeBtn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            const menuAction = container
              .closest("[data-bookmarks-menu]")
              ?.querySelector<HTMLButtonElement>("[data-bookmark-page-btn]");
            try {
              const next = readStoredBookmarks().filter(
                (item) => item.path !== entry.path,
              );
              window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
            } catch {
              if (menuAction)
                report(menuAction, "Couldn’t remove this bookmark.");
              return;
            }
            const restoreFocus = document.activeElement === removeBtn;
            if (menuAction) report(menuAction, "");
            renderAll();
            if (restoreFocus) {
              const remaining =
                container.querySelectorAll<HTMLButtonElement>("button");
              (
                remaining[Math.min(index, remaining.length - 1)] ?? menuAction
              )?.focus();
            }
          });

          row.append(link, removeBtn);
          container.appendChild(row);
        }

        if (savedExams(items).length) {
          const news = document.createElement("a");
          news.href = SAVED_EXAMS_NEWS;
          news.className =
            "mt-1 block border-t border-neutral-200 px-2.5 pt-2.5 pb-1 text-xs font-semibold text-blue-800 no-underline hover:underline focus-visible:ring-2 focus-visible:ring-orange-700 focus-visible:outline-none dark:border-neutral-700 dark:text-blue-300 dark:focus-visible:ring-orange-300";
          news.textContent = "News about your saved exams";
          container.appendChild(news);
        }
      });
    document.dispatchEvent(new Event(BOOKMARKS_CHANGED));
  };

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const toggleBtn = event.target.closest<HTMLButtonElement>(
      "[data-bookmark-page-btn]",
    );
    if (!toggleBtn) return;
    event.preventDefault();
    let message: string;
    try {
      message = toggleCurrentBookmark(
        currentPath,
        getCurrentTitle(),
        readStoredBookmarks(),
      );
    } catch {
      message =
        toggleBtn.getAttribute("aria-pressed") === "true"
          ? "Couldn’t remove this bookmark."
          : "Couldn’t save this bookmark.";
    }
    report(toggleBtn, message);
    if (!message) renderAll();
  });

  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) renderAll();
  });

  renderAll();
}
