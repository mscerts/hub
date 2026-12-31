// The entries of the two index pages that build themselves: the vouchers of a category (VoucherList.astro on
// /certs/vouchers/) and the lab pages of an area (LabList.astro on /certs/labs/). The pages and their Markdown copies
// (src/utils/markdown/serializeMdx.ts) read the same entries, so the copies cannot fall behind.
import { isUpcomingVoucher } from "./voucher-upcoming.mjs";

/**
 * @typedef {{ id: string, data: { title: string, description?: string, examName?: string, voucherCategory?: string,
 *   voucherStarts?: Date, voucherEnds?: Date } }} DocEntry
 * An entry of the `docs` collection, as far as the lists read it.
 */

/** What the pages and the copies say when a list has no entry. */
export const NO_VOUCHERS = "No vouchers currently available in this category.";
export const NO_LABS = "No lab collections available in this category.";

/** Shorter words for the voucher cards: a summary in place of the page's description, and the facts shown as chips. */
const VOUCHER_CARDS = {
  "vouchers/datadays": {
    summary: "Request a voucher for a featured data or analytics exam.",
    chips: ["100% or 50%", "Select exams"],
  },
  "vouchers/partnerweek": {
    summary:
      "Register for a partner training week, then pass its practice test to earn a voucher.",
    chips: ["Partner employees"],
  },
  "vouchers/levelup": {
    summary:
      "Pass a free certification prep test through Microsoft Partner LevelUp.",
    chips: ["100% off", "Eligible partners", "While supplies last"],
  },
  "vouchers/southafricaaiskills": {
    summary:
      "Choose from eight courses in the YES × Microsoft AI Skills Initiative.",
    chips: ["100% off", "South Africa"],
  },
  "vouchers/microsoftesi": {
    summary:
      "Check for a discount through your organization's Microsoft skilling program.",
    chips: ["50% off", "Eligible organizations"],
  },
  "vouchers/microsoftxcoursera": {
    summary: "Complete a qualifying Microsoft program on Coursera.",
    chips: ["50% off", "Course completion"],
  },
  "vouchers/microsoftxdatacamp": {
    summary:
      "Complete a Microsoft certification track on DataCamp as a paying subscriber.",
    chips: ["50% off", "Related exams"],
  },
  "vouchers/studentdiscount": {
    summary:
      "Save on Microsoft certification exams after verifying your student status.",
    chips: ["30% Fundamentals", "45% role-based", "Verified students"],
  },
  "vouchers/educators": {
    summary:
      "Request a voucher for the exam of the course you teach, or book as a certified trainer.",
    chips: ["Free or discounted", "Teachers", "Trainers"],
  },
  "vouchers/betaexams": {
    summary:
      "Find out how Microsoft beta exam offers work and where to find codes.",
    chips: ["Beta exams", "Limited availability"],
  },
  "vouchers/mindhubreplayvoucherbundles": {
    summary: "Buy an exam voucher bundle that includes a second attempt.",
    chips: ["Paid bundle", "Retake included"],
  },
};

const formatDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * The vouchers of a category (`voucherCategory` in a page's frontmatter), by title.
 * @param {DocEntry[]} docs The `docs` collection.
 * @param {string} category "100%", "50%" or "Special".
 * @param {Date} [now]
 */
export function voucherEntries(docs, category, now = new Date()) {
  return docs
    .filter((doc) => doc.data.voucherCategory === category)
    .sort((a, b) => a.data.title.localeCompare(b.data.title))
    .map(({ id, data }) => {
      /** @type {{ summary: string, chips: string[] } | undefined} */
      const card =
        VOUCHER_CARDS[/** @type {keyof typeof VOUCHER_CARDS} */ (id)];
      const upcoming = isUpcomingVoucher(data.voucherStarts, now);
      const dateChip =
        upcoming && data.voucherStarts
          ? `Starts ${formatDate.format(data.voucherStarts)}`
          : data.voucherEnds
            ? `Deadline: ${formatDate.format(data.voucherEnds)}`
            : null;
      return {
        title: data.title,
        href: `/certs/${id}/`,
        summary: card?.summary ?? data.description,
        upcoming,
        chips: [
          ...(card?.chips ?? []).slice(0, dateChip ? 2 : 3),
          ...(dateChip ? [dateChip] : []),
        ],
      };
    });
}

/**
 * The lab pages of an area (labs/<area>/<code>, not the index or template pages under labs/), by exam code, titled
 * with the official name of the exam: "AZ-104: Microsoft Azure Administrator".
 * @param {DocEntry[]} docs The `docs` collection.
 * @param {string} category The area: "azure", "github", ...
 */
export function labEntries(docs, category) {
  return docs
    .filter(
      ({ id }) =>
        id.startsWith(`labs/${category}/`) && /\/[a-z]{2,3}-\d{3}$/i.test(id),
    )
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(({ id, data }) => {
      const examCode = id.split("/").pop()?.toUpperCase() ?? "";
      const description = data.description ?? "";
      const examName =
        docs.find((doc) => doc.id === `${category}/${examCode.toLowerCase()}`)
          ?.data.examName ||
        // older pages: "Lab exercises for CODE: Name. Includes..."
        description.match(/for [A-Z]+-\d+:\s*(.+?)\.\s*Includes/)?.[1] ||
        description.match(/[A-Z]+-\d+:\s*(.+?)\./)?.[1];
      return {
        title: examName ? `${examCode}: ${examName}` : data.title,
        href: `/certs/${id}/`,
      };
    });
}
