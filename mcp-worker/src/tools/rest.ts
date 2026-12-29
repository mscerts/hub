import { MAX_AREA, findSections, outlineOf } from "../course-sections.ts";
import type { RegisteredTool } from "../protocol.ts";
import { skillsChange } from "../skills-change.ts";
import type { ContentBundle, DocPage } from "../types.ts";
import {
  EXAM_CATEGORIES,
  aboutFormerExam,
  docUrl,
  findPage,
  json,
  notFound,
} from "./shared.ts";

const AREA_BY_PREFIX: Record<string, string> = {
  AB: "aibusiness",
  AI: "azure",
  AZ: "azure",
  DP: "azure",
  GH: "github",
  MB: "dynamics",
  MD: "microsoft365",
  MS: "microsoft365",
  MO: "office",
  PL: "power",
  SC: "security",
};

function canonicalBlogUrl(slug: string): string {
  return `https://msfthub.com/news/${slug}/`;
}

function courseExamCode(slug: string): string {
  return (slug.split("/").pop() ?? slug).toUpperCase();
}

function courseArea(slug: string): string | undefined {
  const prefix = courseExamCode(slug).split("-")[0] ?? "";
  return AREA_BY_PREFIX[prefix];
}

export function voucherTools(bundle: ContentBundle): RegisteredTool[] {
  // Only categorized voucher pages are active offers (paused/ended pages omit voucherCategory).
  const vouchers = bundle.docs.filter(
    (d: DocPage) => d.category === "vouchers" && Boolean(d.voucherCategory),
  );

  return [
    {
      definition: {
        name: "msfthub_list_vouchers",
        title: "List exam vouchers and discounts",
        description:
          "List active discounted Microsoft exam voucher programs on msfthub. " +
          "Includes free and discounted exam voucher opportunities.",
        inputSchema: { type: "object", properties: {} },
      },
      handler() {
        return json(
          vouchers.map((v: DocPage) => ({
            slug: v.slug,
            title: v.title,
            description: v.description,
            voucherCategory: v.voucherCategory,
            ...(v.voucherStarts ? { voucherStarts: v.voucherStarts } : {}),
            ...(v.voucherEnds ? { voucherEnds: v.voucherEnds } : {}),
            url: docUrl(v.slug),
          })),
        );
      },
    },

    {
      definition: {
        name: "msfthub_get_voucher",
        title: "Details of an exam voucher",
        description:
          "Get the conditions, the steps and the links of a specific exam voucher program. " +
          "Use slug from msfthub_list_vouchers, e.g. 'studentdiscount', 'betaexams'. " +
          "An offer that is paused or has expired is answered with 'status': 'Not available now' and the reason.",
        inputSchema: {
          type: "object",
          properties: {
            slug: {
              type: "string",
              description:
                "Voucher slug, e.g. 'studentdiscount', 'betaexams', 'partnerweek'",
            },
          },
          required: ["slug"],
        },
      },
      handler({ slug }) {
        const doc = findPage(vouchers, String(slug));
        if (!doc) {
          const closed = findPage(bundle.closedOffers, String(slug));
          return closed
            ? json(closed)
            : notFound(
                `Voucher '${slug}' not found. Use msfthub_list_vouchers to see available programs.`,
              );
        }

        return json({
          slug: doc.slug,
          title: doc.title,
          description: doc.description,
          voucherCategory: doc.voucherCategory,
          ...(doc.voucherStarts ? { voucherStarts: doc.voucherStarts } : {}),
          ...(doc.voucherEnds ? { voucherEnds: doc.voucherEnds } : {}),
          url: docUrl(doc.slug),
          content: doc.body,
        });
      },
    },
  ];
}

export function guideTools(bundle: ContentBundle): RegisteredTool[] {
  const guides = bundle.docs.filter(
    (d: DocPage) =>
      (d.category === "guide" && d.slug !== "guide/markdown") ||
      d.category === "prepare",
  );

  return [
    {
      definition: {
        name: "msfthub_list_guides",
        title: "List certification guides",
        description:
          "List all certification program and exam preparation guide pages on msfthub. " +
          "Covers the certification roadmap, scheduling exams, certification dashboard, renewal, student opportunities, and how to prepare.",
        inputSchema: { type: "object", properties: {} },
      },
      handler() {
        return json(
          guides.map((g: DocPage) => ({
            slug: g.slug,
            title: g.title,
            description: g.description,
            category: g.category,
            url: docUrl(g.slug),
          })),
        );
      },
    },

    {
      definition: {
        name: "msfthub_get_guide",
        title: "Read a certification guide",
        description:
          "Get a specific certification or preparation guide page as Markdown, with its links. " +
          "Use slug from msfthub_list_guides, e.g. 'schedulingexam', 'certificationrenewal', 'role-based'.",
        inputSchema: {
          type: "object",
          properties: {
            slug: {
              type: "string",
              description:
                "Guide slug, e.g. 'roadmap', 'schedulingexam', 'certificationrenewal', 'fundamentals', 'role-based'",
            },
          },
          required: ["slug"],
        },
      },
      handler({ slug }) {
        const doc = findPage(guides, String(slug));
        if (!doc)
          return notFound(
            `Guide '${slug}' not found. Use msfthub_list_guides to see available guides.`,
          );

        return json({
          slug: doc.slug,
          title: doc.title,
          description: doc.description,
          category: doc.category,
          url: docUrl(doc.slug),
          content: doc.body,
        });
      },
    },
  ];
}

export function labTools(bundle: ContentBundle): RegisteredTool[] {
  const labs = bundle.docs.filter(
    (d: DocPage) =>
      d.category === "labs" && /^labs\/[^/]+\/[^/]+$/.test(d.slug),
  );

  return [
    {
      definition: {
        name: "msfthub_get_exam_labs",
        title: "Hands-on labs of an exam",
        description:
          "Get the hands-on exercises for a specific Microsoft certification exam: " +
          "'content' is the page as Markdown, with the links to Applied Skills, Microsoft Learn exercises and GitHub labs under their own headings.",
        inputSchema: {
          type: "object",
          properties: {
            exam: {
              type: "string",
              description: "Exam code, e.g. 'AZ-900', 'SC-300', 'DP-900'",
            },
          },
          required: ["exam"],
        },
      },
      handler({ exam }) {
        const doc = findPage(labs, String(exam));
        if (!doc)
          return (
            aboutFormerExam(bundle, String(exam)) ??
            notFound(
              `No lab page found for exam '${exam}'. Labs may not be available for all exams.`,
            )
          );

        return json({
          slug: doc.slug,
          title: doc.title,
          description: doc.description,
          url: docUrl(doc.slug),
          content: doc.body,
        });
      },
    },
  ];
}

export function courseTools(bundle: ContentBundle): RegisteredTool[] {
  const courses = bundle.docs.filter(
    (d: DocPage) => d.category === "courses" && !d.slug.endsWith("-review"),
  );

  return [
    {
      definition: {
        name: "msfthub_list_courses",
        title: "List study guide courses",
        description:
          "List structured Study Guide Courses on msfthub. " +
          "Each course maps official study guide skills task-by-task to Microsoft Learn modules and documentation.",
        inputSchema: {
          type: "object",
          properties: {
            category: {
              type: "string",
              enum: [...EXAM_CATEGORIES],
              description:
                "Optional exam area filter: azure | aibusiness | github | microsoft365 | office | security | power | dynamics",
            },
          },
        },
      },
      handler({ category }) {
        return json(
          courses
            .filter(
              (c: DocPage) => !category || courseArea(c.slug) === category,
            )
            .map((c: DocPage) => ({
              exam: courseExamCode(c.slug),
              slug: c.slug,
              title: c.title,
              description: c.description,
              category: courseArea(c.slug),
              resourceCount: (c.areas ?? [])
                .flatMap((area) => area.groups)
                .reduce((sum, group) => sum + group.resources, 0),
              url: docUrl(c.slug),
            })),
        );
      },
    },

    {
      definition: {
        name: "msfthub_get_course",
        title: "Study guide course of an exam",
        description:
          "Get the structured Study Guide Course for a Microsoft certification exam: " +
          "the Microsoft Learn modules and documentation pages for each skill of its study guide. " +
          "Pass the exam code, e.g. 'AZ-104', 'SC-300', 'PL-300'. " +
          "A course is long, so without 'section' you get its outline: the skill areas and skill groups with their numbers, and the skills of each group. " +
          "Then pass 'section' for the links of one skill group, each under the skill it belongs to. " +
          "'skillsChange' says when the skills the exam measures change, or changed in the last 30 days, which skills the course follows, and the old and new words ('reworded') when only a few skills were reworded.",
        inputSchema: {
          type: "object",
          properties: {
            exam: {
              type: "string",
              description: "Exam code or course slug, e.g. 'AZ-104', 'SC-300'",
            },
            section: {
              type: "string",
              description:
                "A number from the outline, e.g. '2.1' for a skill group or '2' for a whole skill area, or words of a skill, e.g. 'storage accounts'",
            },
          },
          required: ["exam"],
        },
      },
      handler({ exam, section }) {
        const doc = findPage(courses, String(exam));
        if (!doc)
          return (
            aboutFormerExam(bundle, String(exam)) ??
            notFound(
              `Study Guide Course '${exam}' not found. Use msfthub_list_courses to see available courses.`,
            )
          );

        const course = {
          exam: courseExamCode(doc.slug),
          url: docUrl(doc.slug),
          ...skillsChange(doc),
        };
        const outline = outlineOf(doc.areas ?? []);
        const wanted = String(section ?? "").trim();
        if (!wanted)
          return json({
            ...course,
            slug: doc.slug,
            title: doc.title,
            description: doc.description,
            category: courseArea(doc.slug),
            content: doc.body,
            outline,
          });

        const found = findSections(doc.areas ?? [], wanted);
        const [first] = found;
        if (!first)
          return notFound(
            `The course of ${course.exam} has no section '${wanted}'. Its skill groups: ${outline
              .flatMap((area) => area.groups)
              .map((group) => `${group.section} ${group.title}`)
              .join("; ")}.`,
          );
        if (found.length > 1)
          return json({
            ...course,
            note: `'${wanted}' is in more than one section. Ask for one of them by its number.`,
            sections: found.map(({ content: _, ...rest }) => rest),
          });
        if (!first.area && first.content.length > MAX_AREA)
          return json({
            ...course,
            note: "This skill area is too long for one answer. Ask for its skill groups by their number.",
            ...outline.find((area) => area.section === first.section),
          });
        return json({ ...course, ...first });
      },
    },
  ];
}

export function blogTools(bundle: ContentBundle): RegisteredTool[] {
  return [
    {
      definition: {
        name: "msfthub_list_blog_posts",
        title: "List blog posts",
        description:
          "List all msfthub blog posts covering Microsoft certification news, " +
          "site updates, new voucher offers, and announcements.",
        inputSchema: { type: "object", properties: {} },
      },
      handler() {
        return json(
          bundle.blog.map((p) => ({
            slug: p.slug,
            title: p.title,
            description: p.description,
            pubDate: p.pubDate,
            updatedDate: p.updatedDate,
            authors: p.authors,
            tags: p.tags,
            readTime: p.readTime,
            url: canonicalBlogUrl(p.slug),
          })),
        );
      },
    },

    {
      definition: {
        name: "msfthub_get_blog_post",
        title: "Read a blog post",
        description:
          "Get the full content and metadata of a specific msfthub blog post. " +
          "Use slug from msfthub_list_blog_posts.",
        inputSchema: {
          type: "object",
          properties: {
            slug: {
              type: "string",
              description: "Blog post slug, e.g. 'new-site-and-changes'",
            },
          },
          required: ["slug"],
        },
      },
      handler({ slug }) {
        const post = bundle.blog.find(
          (p) => p.slug === slug || p.slug.endsWith(`/${slug}`),
        );

        if (!post)
          return notFound(
            `Blog post '${slug}' not found. Use msfthub_list_blog_posts to see available posts.`,
          );

        return json({
          slug: post.slug,
          title: post.title,
          description: post.description,
          pubDate: post.pubDate,
          updatedDate: post.updatedDate,
          authors: post.authors,
          tags: post.tags,
          readTime: post.readTime,
          url: canonicalBlogUrl(post.slug),
          content: post.body,
        });
      },
    },
  ];
}
