/** What the tools have in common: how an answer is written, and how a page is found by what an assistant calls it. */
import type { ToolResult } from "../protocol.ts";
import type { ContentBundle } from "../types.ts";

/** The folders of the exam pages, which are also the categories of the exams and the courses. */
export const EXAM_CATEGORIES = [
  "azure",
  "aibusiness",
  "github",
  "microsoft365",
  "office",
  "security",
  "power",
  "dynamics",
] as const;

export const docUrl = (slug: string): string =>
  `https://msfthub.com/certs/${slug}/`;

export const json = (data: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data) }],
});

export const notFound = (message: string): ToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

/** The last part of an address, in small letters and digits: "certs/labs/azure/az-104/", "AZ 104" -> "az104". */
const nameOf = (address: string): string =>
  (address.trim().replace(/\/+$/, "").split("/").pop() ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** The page that is meant: by its slug or address, or by the last part of it in any spelling. */
export function findPage<Page extends { slug: string }>(
  pages: Page[],
  wanted: string,
): Page | undefined {
  const name = nameOf(wanted);
  return name ? pages.find((page) => nameOf(page.slug) === name) : undefined;
}

/** The short answer about an exam that has no page of its own any more, whichever tool is asked for it. */
export function aboutFormerExam(
  bundle: ContentBundle,
  wanted: string,
): ToolResult | undefined {
  const name = nameOf(wanted);
  const exam = bundle.formerExams.find((former) => nameOf(former.exam) === name);
  return exam && json(exam);
}
