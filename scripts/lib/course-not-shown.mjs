/**
 * Pages that a course never shows, whatever they say. Pure: no I/O.
 *
 *   classic        the old way of doing something, or a page that Microsoft marks as ended (course-classic.mjs)
 *   faq            a FAQ page of the documentation: questions about everything, no teaching of a skill
 *   localization   documentation for one country or region (`/localfunctionality/`, `/localizations/` except
 *                  `/localizations/global/`): the exams are the same everywhere
 *
 * The generator drops such a page before it is judged (course-candidates.mjs, hardFilter). The last two rules are of
 * 2026-12-10, when most courses existed, and 123 pages of 21 courses stayed until 2026-12-30. So the other places ask
 * here too: the gates reject one that was judged earlier, the builder leaves out one that was accepted, the title
 * update does not take over a title that would make one, and a course file that has one is not valid.
 */
import { isClassic } from "./course-classic.mjs";

const WHAT = Object.freeze({
  classic: "classic or ended material",
  faq: "a FAQ page",
  localization: "a page for one country or region",
});

/** Country- or region-specific localization documentation (excluding global localization guides). */
export function isCountryLocalization(path) {
  return /\/(localfunctionality|localizations)\/(?!global\/)/i.test(
    String(path ?? ""),
  );
}

/** A page of frequently asked questions, by its address or its title. */
export function isFaqPage(path, title) {
  return (
    /(^|[-/])faqs?([-/.]|$)/i.test(String(path ?? "")) ||
    /\b(faq|faqs|frequently asked questions)\b/i.test(String(title ?? ""))
  );
}

/**
 * Why a course does not show a page (`{ kind, title, path }` of a module, unit or documentation page): null when it
 * may, else { reason, what }: `reason` is one of the three words above and `what` says it in a sentence ("... is a FAQ
 * page"). Only documentation pages are FAQ or country pages.
 */
export function notShown({ kind, title, path } = {}) {
  const reason = isClassic({ title, path })
    ? "classic"
    : kind !== "docs"
      ? null
      : isCountryLocalization(path)
        ? "localization"
        : isFaqPage(path, title)
          ? "faq"
          : null;
  return reason && { reason, what: WHAT[reason] };
}
