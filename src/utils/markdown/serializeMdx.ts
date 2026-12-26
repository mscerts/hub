import { unified } from "unified";
import remarkDirective from "remark-directive";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { visit } from "unist-util-visit";
import {
  labEntries,
  NO_LABS,
  NO_VOUCHERS,
  voucherEntries,
} from "../content-lists.mjs";
import { daysUntil } from "../guide-change-date.mjs";
import {
  bundlesForExam,
  examCodeOfEntryId,
  productsForExam,
} from "../measureup-bundles.mjs";
import { certPosterOverlay } from "../../data_files/cert-poster-overlay.mjs";
import { posterOutline } from "../cert-poster.mjs";
import { loadCertPoster } from "../cert-poster-data.mjs";
import { describeExam, readRoadmap, roadmapOutline } from "../cert-roadmap.mjs";
import remarkCallouts from "./remark-callouts.mjs";
import { retirementNotice } from "../retirement-notice.mjs";

type MdxAttribute = {
  type: string;
  name?: string;
  value?: unknown;
};

type MdxNode = {
  type: string;
  name?: string;
  value?: string;
  url?: string;
  depth?: number;
  ordered?: boolean;
  /** A list whose items stand apart, with an empty line between them. */
  spread?: boolean;
  attributes?: MdxAttribute[];
  children?: MdxNode[];
};

type MarkdownEntry = {
  id?: string;
  data: {
    title?: string;
    description?: string;
  };
  body?: string;
};

function attributeValue(node: MdxNode, name: string): string | undefined {
  const attribute = node.attributes?.find(
    (item) => item.type === "mdxJsxAttribute" && item.name === name,
  );
  return typeof attribute?.value === "string" ? attribute.value : undefined;
}

function attributeBoolean(node: MdxNode, name: string): boolean {
  const attribute = node.attributes?.find(
    (item) => item.type === "mdxJsxAttribute" && item.name === name,
  );
  if (!attribute) return false;
  if (attribute.value === null) return true;
  if (typeof attribute.value === "string") return attribute.value === "true";
  if (
    typeof attribute.value === "object" &&
    attribute.value !== null &&
    "value" in attribute.value
  ) {
    return (
      String((attribute.value as { value?: unknown }).value).trim() === "true"
    );
  }
  return false;
}

function paragraphNode(...children: MdxNode[]): MdxNode {
  return { type: "paragraph", children };
}

function asideBlockquoteNode(label: string, children: MdxNode[]): MdxNode {
  return {
    type: "blockquote",
    children: [
      paragraphNode({ type: "strong", children: [textNode(`${label}:`)] }),
      ...children,
    ],
  };
}

function textNode(value: string): MdxNode {
  return { type: "text", value };
}

function headingNode(title: string, href?: string): MdxNode {
  return {
    type: "heading",
    depth: 3,
    children: href
      ? [{ type: "link", url: href, children: [textNode(title)] }]
      : [textNode(title)],
  };
}

/** One item of a list: the link and, behind it, what the page says about it. */
function linkItem(title: string, href: string, about = ""): MdxNode {
  return {
    type: "listItem",
    children: [
      paragraphNode(
        { type: "link", url: href, children: [textNode(title)] },
        ...(about ? [textNode(about)] : []),
      ),
    ],
  };
}

/** A nested list of texts and links (roadmapOutline, posterOutline). */
function outlineList(items: ReturnType<typeof roadmapOutline>): MdxNode {
  return {
    type: "list",
    ordered: false,
    spread: false,
    children: items.map((item) => ({
      type: "listItem",
      spread: false,
      children: [
        paragraphNode(
          item.href
            ? { type: "link", url: item.href, children: [textNode(item.text)] }
            : textNode(item.text),
        ),
        ...(item.children?.length ? [outlineList(item.children)] : []),
      ],
    })),
  };
}

function childrenOf(node: MdxNode): MdxNode[] {
  return node.children ?? [];
}

/**
 * The text of a node and its children, leaving out the marks of a course page: the badges ("Reworded from ...")
 * and the other version's wording under a reworded task ("Was: ...", "Now: ...").
 */
function plainText(node: MdxNode): string {
  if (node.type === "text") return node.value ?? "";
  const classes = attributeValue(node, "class")?.split(/\s+/) ?? [];
  if (classes.includes("course-mark") || classes.includes("course-was"))
    return "";
  return childrenOf(node).map(plainText).join("");
}

/** The components that show nothing but what stands between their tags. */
const WRAPPERS = new Set([
  "Badge",
  "Button",
  "FileTree",
  "TabsContent",
  "TabsList",
  "TabsTrigger",
]);

type SerializeOptions = {
  /** The page, for the message of an error: "vouchers". */
  page?: string;
  /** The `docs` collection: a list that builds itself (VoucherList, LabList) is written from it. */
  docs?: Parameters<typeof voucherEntries>[0];
  /** The hub's code of the exam the page is about: the MeasureUp card lists the bundles that include it. */
  examCode?: string;
  /** The bundles to choose from (default: those of the MeasureUp baseline). */
  bundles?: Parameters<typeof bundlesForExam>[1];
  /** The MeasureUp products to choose from (default: those of the MeasureUp baseline). */
  products?: Parameters<typeof productsForExam>[1];
  /** The exam codes that are retired (default: what Microsoft has retired today). */
  retired?: Set<string>;
};

export async function serializeMdx(
  body: string,
  options: SerializeOptions = {},
): Promise<string> {
  const processor = unified()
    .use(remarkParse)
    .use(remarkDirective)
    .use(remarkMdx)
    .use(remarkCallouts)
    .use(() => (tree: MdxNode) => {
      tree.children = tree.children?.filter((node) => node.type !== "mdxjsEsm");
      visit(
        tree,
        (
          node: MdxNode,
          index: number | undefined,
          parent: MdxNode | undefined,
        ) => {
          if (index === undefined || !parent) return;

          if (
            (node.type === "mdxFlowExpression" ||
              node.type === "mdxTextExpression") &&
            node.value?.trim().startsWith("/*")
          ) {
            parent.children?.splice(index, 1);
            return index;
          }

          if (
            node.type !== "mdxJsxFlowElement" &&
            node.type !== "mdxJsxTextElement"
          )
            return;

          const name = node.name;
          const children = childrenOf(node);

          // A course page with two versions (docs/course-next.md): the copy is the course in force on the day the
          // site is built, the upcoming one from its effective day on, without the notes about the marks. A page with
          // a previous course has no effective day: its copy is the first tab, the course in force. A page whose
          // versions differ only in wording is one course (`single`, no slots): its copy is that course.
          if (name === "CourseVersions") {
            const effective = attributeValue(node, "effective");
            const wanted =
              effective && daysUntil(effective) <= 0 ? "upcoming" : "current";
            const slot = children.find(
              (child) =>
                child.name === "div" &&
                attributeValue(child, "slot") === wanted,
            );
            parent.children?.splice(
              index,
              1,
              ...(slot ? childrenOf(slot) : children),
            );
            return index;
          }

          if (
            name === "div" &&
            attributeValue(node, "class")
              ?.split(/\s+/)
              .includes("course-legend")
          ) {
            parent.children?.splice(index, 1);
            return index;
          }

          // the plain HTML headings of such a page are headings of the copy
          const level = name?.match(/^h([1-6])$/)?.[1];
          if (level) {
            parent.children?.splice(index, 1, {
              type: "heading",
              depth: Number(level),
              children: [textNode(plainText(node).replace(/\s+/g, " ").trim())],
            });
            return index;
          }

          if (name === "Tabs" || name === "CardGrid" || name === "Steps") {
            parent.children?.splice(index, 1, ...children);
            return index;
          }

          if (name === "TabItem" || name === "Step") {
            const label =
              attributeValue(node, "label") ?? attributeValue(node, "title");
            parent.children?.splice(
              index,
              1,
              ...(label ? [headingNode(label), ...children] : children),
            );
            return index;
          }

          if (name === "Aside") {
            const title = attributeValue(node, "title")?.trim();
            const type =
              title || (attributeValue(node, "type") ?? "note").toUpperCase();
            parent.children?.splice(
              index,
              1,
              asideBlockquoteNode(type, children),
            );
            return index;
          }

          if (name === "BetaBanner") {
            const summary = attributeValue(node, "summary");
            const note = attributeValue(node, "note");
            const extra: MdxNode[] = [];
            if (summary) extra.push(paragraphNode(textNode(summary)));
            if (note) extra.push(paragraphNode(textNode(note)));
            parent.children?.splice(
              index,
              1,
              asideBlockquoteNode("TIP", [...extra, ...children]),
            );
            return index;
          }

          if (name === "RetirementBanner") {
            const notice = retirementNotice({
              retireDate: attributeValue(node, "retireDate"),
              certRetires: attributeBoolean(node, "certRetires"),
              certificationName: attributeValue(node, "certificationName"),
              replacementCode: attributeValue(node, "replacementCode"),
              replacementName: attributeValue(node, "replacementName"),
              replacementArea: attributeValue(node, "replacementArea"),
              replacementHref: attributeValue(node, "replacementHref"),
              replacementCertification: attributeValue(
                node,
                "replacementCertification",
              ),
              note: attributeValue(node, "note"),
            });
            const sentence = (text: string | null) =>
              text ? [paragraphNode(textNode(text))] : [];
            parent.children?.splice(
              index,
              1,
              asideBlockquoteNode("CAUTION", [
                ...sentence(notice.lead),
                ...(notice.replacement
                  ? [
                      paragraphNode(
                        textNode(notice.replacement.before),
                        {
                          type: "link",
                          url: notice.replacement.href,
                          children: [textNode(notice.replacement.label)],
                        },
                        textNode("."),
                      ),
                    ]
                  : []),
                ...sentence(notice.status),
                ...sentence(notice.renewal),
                ...children,
                ...sentence(notice.closing),
              ]),
            );
            return index;
          }

          if (name === "MeasureUpCard") {
            const ensureU44 = (url: string) =>
              url.includes("#u44") ? url : `${url}#u44`;
            const assessmentUrl = attributeValue(node, "assessmentUrl");
            const practiceTestUrl = attributeValue(node, "practiceTestUrl");
            const productsSlot = children.filter(
              (child) => attributeValue(child, "slot") === "products",
            );
            const beforeDiscountSlot = children.filter(
              (child) => attributeValue(child, "slot") === "before-discount",
            );
            const defaultSlot = children.filter(
              (child) => !attributeValue(child, "slot"),
            );
            const productNodes: MdxNode[] =
              productsSlot.length > 0
                ? productsSlot
                : !assessmentUrl && !practiceTestUrl
                  ? productsForExam(options.examCode, options.products).map(
                      (product) => headingNode(product.title, product.href),
                    )
                  : [
                      ...(assessmentUrl
                        ? [
                            headingNode(
                              "MeasureUp Assessment",
                              ensureU44(assessmentUrl),
                            ),
                          ]
                        : []),
                      ...(practiceTestUrl
                        ? [
                            headingNode(
                              "MeasureUp Practice Test",
                              ensureU44(practiceTestUrl),
                            ),
                          ]
                        : []),
                    ];

            const bundleCards = bundlesForExam(
              options.examCode,
              options.bundles,
              options.retired,
            );
            parent.children?.splice(
              index,
              1,
              headingNode("MeasureUp Practice Tests"),
              ...productNodes,
              headingNode(
                "MeasureUp Subscriptions",
                "https://www.measureup.com/subscription-plans-for-individuals#u44",
              ),
              paragraphNode(
                textNode(
                  "Official Microsoft Practice tests. They are expensive but they will prepare you for the exam. They are harder than normal exam questions but that helps even more to identify your weak areas and where you need to study more. There are also cheaper assessments but they contain less questions and no explanations.",
                ),
              ),
              paragraphNode(
                textNode(
                  "MeasureUp also offers subscriptions in case you are planning to take multiple exams in the next 12 months.",
                ),
              ),
              ...beforeDiscountSlot,
              asideBlockquoteNode("TIP", [
                paragraphNode(
                  textNode("Use our code "),
                  { type: "strong", children: [textNode("MSFTHUB")] },
                  textNode(
                    " for an exclusive 15% discount on the MeasureUp store!",
                  ),
                ),
              ]),
              ...(bundleCards.length > 0
                ? [
                    paragraphNode(
                      textNode("Discounted bundles with other exams:"),
                    ),
                    ...bundleCards.map((bundle) =>
                      headingNode(bundle.title, bundle.href),
                    ),
                  ]
                : []),
              ...defaultSlot,
            );
            return index;
          }

          if (name === "CertRoadmap") {
            // the decision tree is a page of links in the browser; the copy lists it as one nested list
            const roadmap = readRoadmap();
            parent.children?.splice(
              index,
              1,
              outlineList(
                roadmapOutline(
                  roadmap,
                  describeExam,
                  attributeValue(node, "start") ?? roadmap.start,
                ),
              ),
            );
            return index;
          }

          if (name === "CertificationPoster") {
            // the poster is drawn by the page; the copy lists its certifications as the page does on a phone
            parent.children?.splice(
              index,
              1,
              outlineList(posterOutline(loadCertPoster(), certPosterOverlay)),
            );
            return index;
          }

          if (name === "RelatedCerts") {
            parent.children?.splice(index, 1);
            return index;
          }

          if (name === "Card" || name === "LinkCard" || name === "Dropdown") {
            const title = attributeValue(node, "title") ?? "Card";
            const href = attributeValue(node, "href");
            const description = attributeValue(node, "description");
            const extra = description
              ? [{ type: "paragraph", children: [textNode(description)] }]
              : [];
            parent.children?.splice(
              index,
              1,
              headingNode(title, name === "LinkCard" ? href : undefined),
              ...extra,
              ...children,
            );
            return index;
          }

          if (name === "LinkButton") {
            const href = attributeValue(node, "href");
            const label =
              children.length > 0 ? children : [textNode("Open link")];
            parent.children?.splice(
              index,
              1,
              href
                ? {
                    type: "paragraph",
                    children: [{ type: "link", url: href, children: label }],
                  }
                : { type: "paragraph", children: label },
            );
            return index;
          }

          if (name === "VoucherList" || name === "LabList") {
            if (!options.docs)
              throw new Error(
                `The Markdown copy of ${options.page ?? "a page"} needs the docs collection for <${name}> (serializeMdx, option docs)`,
              );
            const category = attributeValue(node, "category") ?? "";
            const items =
              name === "LabList"
                ? labEntries(options.docs, category).map((lab) =>
                    linkItem(lab.title, lab.href),
                  )
                : voucherEntries(options.docs, category).map((voucher) => {
                    const facts = [
                      ...(voucher.upcoming ? ["Upcoming"] : []),
                      ...voucher.chips,
                    ].join("; ");
                    return linkItem(
                      voucher.title,
                      voucher.href,
                      `${voucher.summary ? `: ${voucher.summary}` : ""}${facts ? ` (${facts})` : ""}`,
                    );
                  });
            const empty = name === "LabList" ? NO_LABS : NO_VOUCHERS;
            parent.children?.splice(
              index,
              1,
              items.length > 0
                ? { type: "list", spread: false, children: items }
                : paragraphNode(textNode(empty)),
            );
            return index;
          }

          if (name && WRAPPERS.has(name)) {
            parent.children?.splice(index, 1, ...children);
            return index;
          }

          // what a component shows is lost without a word unless it is written here: the build stops instead
          if (name && /^[A-Z]/.test(name))
            throw new Error(
              `The Markdown copy of ${options.page ?? "a page"} would leave out <${name}>: say in src/utils/markdown/serializeMdx.ts what the copy shows for it`,
            );
        },
      );
    })
    .use(remarkStringify);

  const result = await processor.process(body);
  return result.toString();
}

export function serializeFrontmatter(data: MarkdownEntry["data"]): string {
  const lines = ["---"];
  if (data.title) lines.push(`title: ${JSON.stringify(data.title)}`);
  if (data.description)
    lines.push(`description: ${JSON.stringify(data.description)}`);
  lines.push("---", "");
  return lines.join("\n");
}

/**
 * The Markdown copy of a page. `docs` is the docs collection, which the pages with a VoucherList or LabList need;
 * `notice` is a box that the page shows above its content without having it in its source (the banner of a study
 * guide change, guideChangeMarkdown in ../guide-change.mjs).
 */
export async function serializeEntry(
  entry: MarkdownEntry,
  docs?: SerializeOptions["docs"],
  notice = "",
): Promise<string> {
  const copy = await serializeMdx(entry.body ?? "", {
    page: entry.id,
    examCode: examCodeOfEntryId(entry.id),
    docs,
  });
  return `${serializeFrontmatter(entry.data)}${notice && `${notice}\n`}${copy.trim()}\n`;
}
