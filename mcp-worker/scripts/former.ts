/**
 * What the server says about an exam that has no page of its own any more and about an offer that nobody can claim now:
 * short facts and the address of our page, where "not found" would make it look as if there had never been one.
 */
import { EXAM_AREAS } from "../../scripts/lib/areas.mjs";
import type { ClosedOffer, DocPage, FormerExam } from "../src/types.ts";

export const SITE = "https://msfthub.com";

/** A page with its text as Markdown. */
export type PageText = Pick<DocPage, "slug" | "title" | "body"> & {
  description?: string;
};

const AREAS = EXAM_AREAS.join("|");
const codeOfPage = (slug: string): string | undefined =>
  new RegExp(`^(?:${AREAS})/([a-z]{2,3}-\\d{3,4})$`)
    .exec(slug)?.[1]
    ?.toUpperCase();

/**
 * The first paragraph of a text, without the mark of the box it may stand in. On an archived exam and on a paused or
 * expired offer it says what happened and when.
 */
export function firstParagraph(markdown: string): string {
  return (
    markdown
      .replace(/^> ?/gm, "")
      .split(/\n{2,}/)
      .map((block) => block.replace(/\s+/g, " ").trim())
      .find((block) => block && !/^(?:#|\*\*[A-Z]+:\*\*$)/.test(block)) ?? ""
  );
}

/** "retired June 30, 2026" in the description of an archived exam page -> "2026-06-30". */
function dayInDescription(description = ""): string | undefined {
  const day = /\bretired ([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(description)?.[1];
  const time = day ? Date.parse(`${day} UTC`) : NaN;
  return Number.isNaN(time)
    ? undefined
    : new Date(time).toISOString().slice(0, 10);
}

/**
 * The exam codes whose former address leads to the page of another exam ("PL-400": "aibusiness/ab-400"), from the
 * redirects in the text of astro.config.mjs.
 */
export function movedExams(config: string): Map<string, string> {
  const redirect = new RegExp(
    `"/(?:certs/)?(?:${AREAS})/([a-z]{2,3}-\\d{3,4})/?":\\s*"/certs/((?:${AREAS})/([a-z]{2,3}-\\d{3,4}))/"`,
    "g",
  );
  return new Map(
    [...config.matchAll(redirect)]
      .filter(([, from, , to]) => from !== to)
      .map(([, from = "", page = ""]) => [from.toUpperCase(), page]),
  );
}

/**
 * Every exam without a page of its own that we know something about: the exams in the archive, those whose address
 * leads to another exam, and those in Microsoft's table of recently retired exams.
 */
export function formerExams({
  docs,
  archive,
  moved,
  retiredRows,
  retiringExams,
}: {
  /** The pages in force. */
  docs: PageText[];
  archive: PageText[];
  moved: Map<string, string>;
  /** The rows of retirement-schedule.json. */
  retiredRows: {
    kind: string;
    status: string;
    code?: string;
    name?: string;
    date?: string;
  }[];
  /** The exams of retiring-exams.json. */
  retiringExams: {
    code: string;
    retirementDate?: string;
    replacementCode?: string;
  }[];
}): FormerExam[] {
  const live = new Set(docs.map((page) => codeOfPage(page.slug)));
  const archived = new Map(
    archive.map((page) => [codeOfPage(page.slug) ?? page.slug, page]),
  );
  const rows = new Map(
    retiredRows
      .filter((row) => row.kind === "exam" && row.status === "retired")
      .map((row) => [row.code ?? "", row]),
  );
  const codes = new Set([
    ...archive.flatMap((page) => codeOfPage(page.slug) ?? []),
    ...moved.keys(),
    ...rows.keys(),
  ]);
  return [...codes]
    .filter((code) => code && !live.has(code))
    .sort()
    .map((exam) => {
      const row = rows.get(exam);
      const page = archived.get(exam);
      const successor = page ? undefined : moved.get(exam);
      const next = docs.find((entry) => entry.slug === successor);
      const recorded = retiringExams.find((entry) => entry.code === exam);
      const retirementDate =
        row?.date ??
        recorded?.retirementDate ??
        dayInDescription(page?.description);
      const replacedBy =
        recorded?.replacementCode ??
        (successor ? codeOfPage(successor) : undefined);
      // the page of a renamed exam says so in its first lines
      const told = next ? firstParagraph(next.body) : "";
      const about = page
        ? firstParagraph(page.body)
        : !successor
          ? "We have no page for this exam."
          : told.includes(exam)
            ? told
            : `We have no page for this exam any more. Its former address leads to ${replacedBy}.`;
      const labs = archived.get(`labs/${page?.slug}`);
      return {
        exam,
        ...(page?.description ? { description: page.description } : {}),
        ...(row?.name ? { certification: row.name } : {}),
        status: retirementDate ? "Retired" : "No longer listed",
        ...(retirementDate ? { retirementDate } : {}),
        ...(replacedBy ? { replacedBy } : {}),
        about,
        ...(page
          ? { url: `${SITE}/certs/archive/${page.slug}/` }
          : successor
            ? { url: `${SITE}/certs/${successor}/` }
            : {}),
        ...(labs ? { labsUrl: `${SITE}/certs/archive/${labs.slug}/` } : {}),
      };
    });
}

/** The offers that nobody can claim now: paused ones (`docs`, a page without a category) and expired ones (`archive`). */
export function closedOffers(
  docs: PageText[],
  archive: PageText[],
): ClosedOffer[] {
  const offer = (page: PageText, folder: string): ClosedOffer => ({
    slug: page.slug,
    title: page.title,
    status: "Not available now",
    about: firstParagraph(page.body),
    url: `${SITE}/certs/${folder}${page.slug}/`,
  });
  const vouchers = (page: PageText) => page.slug.startsWith("vouchers/");
  return [
    ...docs.filter(vouchers).map((page) => offer(page, "")),
    ...archive.filter(vouchers).map((page) => offer(page, "archive/")),
  ];
}
