import type { RegisteredTool } from "../protocol.ts";
import { MAX_RESULTS, examSearch, wordsOf } from "../search.ts";
import { skillsChange, skillsChangeOn } from "../skills-change.ts";
import type { ContentBundle, DocPage } from "../types.ts";
import {
  EXAM_CATEGORIES,
  aboutFormerExam,
  docUrl,
  findPage,
  json,
  notFound,
} from "./shared.ts";

const LIFECYCLE_HELP =
  "'status' says where an exam stands: New, Beta, Upcoming, Potential (Microsoft has not confirmed it), " +
  "At risk, Retiring or Retired; an exam without it is generally available. " +
  "'retirementDate' and 'replacedBy' come with an exam that retires or has retired. ";

export const LIST_HELP =
  LIFECYCLE_HELP +
  "'skillsChangeOn' is the day from which an exam measures other skills; msfthub_get_exam says what changes.";

function isExamCategory(cat: string): boolean {
  return (EXAM_CATEGORIES as readonly string[]).includes(cat);
}

/** What the exam list and the search say about one exam. */
function summary(d: DocPage) {
  return {
    slug: d.slug,
    title: d.title,
    ...(d.examName ? { examName: d.examName } : {}),
    ...(d.certification ? { certification: d.certification } : {}),
    description: d.description,
    category: d.category,
    ...lifecycle(d),
    ...skillsChangeOn(d),
    url: docUrl(d.slug),
  };
}

/** The exam's badge, retirement date and replacement, as far as it has them. */
function lifecycle(d: DocPage) {
  return {
    ...(d.status ? { status: d.status } : {}),
    ...(d.retirementDate ? { retirementDate: d.retirementDate } : {}),
    ...(d.replacedBy ? { replacedBy: d.replacedBy } : {}),
  };
}

export function examTools(bundle: ContentBundle): RegisteredTool[] {
  const exams = bundle.docs.filter((d) => isExamCategory(d.category));
  const search = examSearch(exams);
  return [
    // ── msfthub_list_exams ───────────────────────────────────────────────────
    {
      definition: {
        name: "msfthub_list_exams",
        title: "List Microsoft exams",
        description:
          "List Microsoft certification exam study pages on msfthub. " +
          "Filter by category to narrow results. " +
          "An exam that has retired or was renamed is not in the list: msfthub_get_exam says what became of it. " +
          LIST_HELP,
        inputSchema: {
          type: "object",
          properties: {
            category: {
              type: "string",
              enum: [...EXAM_CATEGORIES],
              description:
                "Filter by category: azure | aibusiness | github | microsoft365 | office | security | power | dynamics",
            },
          },
        },
      },
      handler({ category }) {
        return json(
          exams
            .filter((d) => !category || d.category === category)
            .map(summary),
        );
      },
    },

    // ── msfthub_get_exam ─────────────────────────────────────────────────────
    {
      definition: {
        name: "msfthub_get_exam",
        title: "Study materials of an exam",
        description:
          "Get all study resources for a specific Microsoft certification exam: " +
          "'content' is the page as Markdown, with the links under the type they belong to (text, videos, tests, paid, misc). " +
          "Pass the exam code, e.g. 'AZ-900', 'SC-300', 'DP-900'. " +
          "'certification' is what you earn, 'examTime' how long the exam takes and 'validity' how long the certification is valid; " +
          "each is left out when Microsoft does not state it. " +
          "For an exam that has retired or was renamed, the answer is what became of it and where to read on. " +
          LIFECYCLE_HELP +
          "'skillsChange' says when the skills the exam measures change, or changed in the last 30 days, and what Microsoft changed; 'reworded' has the old and new words when only a few skills were reworded.",
        inputSchema: {
          type: "object",
          properties: {
            slug: {
              type: "string",
              description: "Exam code, e.g. 'AZ-900', 'SC-300', 'GH-200'",
            },
          },
          required: ["slug"],
        },
      },
      handler({ slug }) {
        const doc = findPage(exams, String(slug));
        if (!doc)
          return (
            aboutFormerExam(bundle, String(slug)) ??
            notFound(
              `Exam '${slug}' not found. Use msfthub_list_exams to see available exams.`,
            )
          );

        return json({
          slug: doc.slug,
          title: doc.title,
          ...(doc.examName ? { examName: doc.examName } : {}),
          ...(doc.certification ? { certification: doc.certification } : {}),
          ...(doc.level ? { level: doc.level } : {}),
          ...(doc.examTime ? { examTime: doc.examTime } : {}),
          ...(doc.validity ? { validity: doc.validity } : {}),
          description: doc.description,
          category: doc.category,
          ...lifecycle(doc),
          ...skillsChange(doc),
          url: docUrl(doc.slug),
          content: doc.body,
        });
      },
    },

    // ── msfthub_search_exams ─────────────────────────────────────────────────
    {
      definition: {
        name: "msfthub_search_exams",
        title: "Search Microsoft exams",
        description:
          "Search Microsoft certification exam pages by keywords, in any order: products, roles, topics or exam codes. " +
          "Searches the exam codes, official exam names, certification names, descriptions and the titles of the study resources. " +
          `Returns up to ${MAX_RESULTS} exams, the best match first; msfthub_list_exams has all of them. ` +
          "The code of an exam that has retired or was renamed finds what became of it. " +
          LIST_HELP,
        inputSchema: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description:
                "Keywords, e.g. 'Azure fundamentals', 'identity security', 'Teams administrator', 'SC-200'",
            },
          },
          required: ["query"],
        },
      },
      handler({ query }) {
        const words = String(query ?? "").trim();
        if (!words)
          return notFound(
            "Give at least one keyword or an exam code. msfthub_list_exams lists every exam.",
          );
        const named = new Set(wordsOf(words));
        const former = bundle.formerExams.filter(({ exam }) =>
          named.has(exam.toLowerCase()),
        );
        return json(
          [...former, ...search(words).map(summary)].slice(0, MAX_RESULTS),
        );
      },
    },
  ];
}
