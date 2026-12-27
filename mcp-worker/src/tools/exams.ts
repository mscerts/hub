import type { RegisteredTool, ToolResult } from "../protocol.ts";
import { MAX_RESULTS, examSearch } from "../search.ts";
import { skillsChange, skillsChangeOn } from "../skills-change.ts";
import type { ContentBundle, DocPage } from "../types.ts";

const EXAM_CATEGORIES = [
  "azure",
  "aibusiness",
  "github",
  "microsoft365",
  "office",
  "security",
  "power",
  "dynamics",
] as const;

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

function canonicalDocUrl(slug: string): string {
  return `https://msfthub.com/certs/${slug}/`;
}

function findDoc(docs: DocPage[], slug: string): DocPage | undefined {
  const lower = slug.trim().toLowerCase();
  const compact = lower.replace(/[^a-z0-9]/g, "");
  return docs.find((d) => {
    const docSlug = d.slug.toLowerCase();
    const tail = docSlug.split("/").pop() ?? "";
    return (
      docSlug === lower ||
      tail === lower ||
      (compact.length > 0 && tail.replace(/[^a-z0-9]/g, "") === compact)
    );
  });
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
    url: canonicalDocUrl(d.slug),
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

function json(data: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function notFound(msg: string): ToolResult {
  return { content: [{ type: "text", text: msg }], isError: true };
}

export function examTools(bundle: ContentBundle): RegisteredTool[] {
  const search = examSearch(
    bundle.docs.filter((d: DocPage) => isExamCategory(d.category)),
  );
  return [
    // ── msfthub_list_exams ───────────────────────────────────────────────────
    {
      definition: {
        name: "msfthub_list_exams",
        title: "List Microsoft exams",
        description:
          "List Microsoft certification exam study pages on msfthub. " +
          "Filter by category to narrow results. " +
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
        const exams = bundle.docs
          .filter((d: DocPage) => isExamCategory(d.category))
          .filter((d: DocPage) => !category || d.category === category)
          .map(summary);
        return json(exams);
      },
    },

    // ── msfthub_get_exam ─────────────────────────────────────────────────────
    {
      definition: {
        name: "msfthub_get_exam",
        title: "Study materials of an exam",
        description:
          "Get all study resources for a specific Microsoft certification exam, " +
          "grouped by resource type (free courses, videos, practice tests, paid, misc). " +
          "Pass the exam code, e.g. 'AZ-900', 'SC-300', 'DP-900'. " +
          LIFECYCLE_HELP +
          "'skillsChange' says when the skills the exam measures change, or changed in the last 30 days, and what Microsoft changed.",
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
        const doc = findDoc(
          bundle.docs.filter((d: DocPage) => isExamCategory(d.category)),
          String(slug),
        );
        if (!doc)
          return notFound(
            `Exam '${slug}' not found. Use msfthub_list_exams to see available exams.`,
          );

        const grouped: Record<
          string,
          { title: string; href: string; description?: string }[]
        > = {};
        for (const link of doc.links) {
          const tab = link.tab ?? "General";
          if (!grouped[tab]) grouped[tab] = [];
          grouped[tab].push({
            title: link.title,
            href: link.href,
            ...(link.description ? { description: link.description } : {}),
          });
        }

        return json({
          slug: doc.slug,
          title: doc.title,
          ...(doc.examName ? { examName: doc.examName } : {}),
          ...(doc.certification ? { certification: doc.certification } : {}),
          description: doc.description,
          category: doc.category,
          ...lifecycle(doc),
          ...skillsChange(doc),
          url: canonicalDocUrl(doc.slug),
          content: doc.body,
          resources: grouped,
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
        const matches = search(words).map(summary);
        return json(matches);
      },
    },
  ];
}
