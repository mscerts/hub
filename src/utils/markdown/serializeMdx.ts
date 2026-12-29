import { unified } from "unified";
import remarkDirective from "remark-directive";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { visit } from "unist-util-visit";
import { examStatuses } from "../../data_files/exam-status.mjs";
import {
  certificationRequirements,
  externalPrerequisites,
} from "../../data_files/related-certs.ts";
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
import { relatedCertifications } from "../related-certs.mjs";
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
  alt?: string;
  depth?: number;
  /** A list whose items stand apart, with an empty line between them. */
  spread?: boolean;
  /** A list that is made of link cards: the cards that stand next to each other become one list. */
  cards?: boolean;
  /** How deep the title of a card, a tab or a drop-down goes (setLevels). */
  level?: number;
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

function headingNode(title: string, depth = 3): MdxNode {
  return { type: "heading", depth, children: [textNode(title)] };
}

function linkNode(title: string, href: string): MdxNode {
  return { type: "link", url: href, children: [textNode(title)] };
}

function listNode(items: MdxNode[]): MdxNode {
  return {
    type: "list",
    spread: false,
    children: items.map((item) => ({ type: "listItem", children: [item] })),
  };
}

/** A line of a list: the link and, behind it, what the page says about it. */
function linkLine(title: string, href?: string, about = ""): MdxNode {
  return paragraphNode(
    href ? linkNode(title, href) : textNode(title),
    ...(about ? [textNode(about)] : []),
  );
}

/** A link card: a line of the list that it and the cards next to it make (joinCards). */
function cardNode(title: string, href?: string, description?: string): MdxNode {
  const line = linkLine(title, href, description && `: ${description}`);
  return { ...listNode([line]), cards: true };
}

/** A text in which what stands between backticks is code: the name of a tool gets no backslashes in it. */
function textWithCode(text: string): MdxNode[] {
  return text
    .split("`")
    .map((value, i) => (i % 2 ? { type: "inlineCode", value } : textNode(value)))
    .filter(({ value }) => value);
}

/** A nested list of texts and links (roadmapOutline, posterOutline). */
function outlineList(items: ReturnType<typeof roadmapOutline>): MdxNode {
  return {
    type: "list",
    spread: false,
    children: items.map(({ text, href, children }) => ({
      type: "listItem",
      spread: false,
      children: [
        href ? linkLine(text, href) : paragraphNode(...textWithCode(text)),
        ...(children?.length ? [outlineList(children)] : []),
      ],
    })),
  };
}

function childrenOf(node: MdxNode): MdxNode[] {
  return node.children ?? [];
}

/** The element itself, or the one that is all there is in a paragraph: `<h2>Title</h2>` on a line of its own. */
function elementOf(node: MdxNode): MdxNode {
  const [only, ...more] = node.type === "paragraph" ? childrenOf(node) : [];
  return only && more.length === 0 ? only : node;
}

function headingDepth(node: MdxNode): number | undefined {
  if (node.type === "heading") return node.depth;
  const depth = elementOf(node).name?.match(/^h([1-6])$/)?.[1];
  return depth ? Number(depth) : undefined;
}

/** The components that show a title above their content. */
const TITLED = new Set([
  "Card",
  "Dropdown",
  "MeasureUpCard",
  "RelatedCerts",
  "Step",
  "TabItem",
]);

/**
 * Says how deep the titles of these components go: one level below what they stand under, and at least the third. So
 * the tabs of a skill on a course page are below the skill, and the tabs in a tab below that tab.
 */
function setLevels(nodes: MdxNode[], above = 0): void {
  for (const node of nodes) {
    above = headingDepth(node) ?? above;
    if (node.name && TITLED.has(node.name))
      node.level = Math.min(6, Math.max(3, above + 1));
    setLevels(childrenOf(node), node.level ?? above);
  }
}

/** Makes one list of the link cards that stand next to each other. */
function joinCards(node: MdxNode): void {
  const joined: MdxNode[] = [];
  for (const child of childrenOf(node)) {
    const before = joined.at(-1);
    if (child.cards && before?.cards)
      before.children = [...childrenOf(before), ...childrenOf(child)];
    else joined.push(child);
  }
  if (node.children) node.children = joined;
  joined.forEach(joinCards);
}

/**
 * The text of a node and its children, a picture by the words for it, leaving out the marks of a course page: the
 * badges ("Reworded from ...") and the other version's wording under a reworded task ("Was: ...", "Now: ...").
 */
function plainText(node: MdxNode): string {
  if (node.type === "text") return node.value ?? "";
  if (node.name === "img") return attributeValue(node, "alt") ?? "";
  const classes = attributeValue(node, "class")?.split(/\s+/) ?? [];
  if (classes.includes("course-mark") || classes.includes("course-was"))
    return "";
  return childrenOf(node).map(plainText).join("");
}

/** The components and HTML elements that show nothing but what stands between their tags. */
const WRAPPERS = new Set([
  "Badge",
  "Button",
  "FileTree",
  "TabsContent",
  "TabsList",
  "TabsTrigger",
  "div",
  "p",
  "span",
]);

type SerializeOptions = {
  /** The page, for the message of an error: "vouchers". */
  page?: string;
  /** The `docs` collection: a list that builds itself (VoucherList, LabList, RelatedCerts) is written from it. */
  docs?: Parameters<typeof voucherEntries>[0];
  /** The `archive` collection: a related certification can be that of a retired exam. */
  archive?: Parameters<typeof voucherEntries>[0];
  /** The hub's code of the exam the page is about: the MeasureUp card lists the bundles that include it. */
  examCode?: string;
  /** The bundles to choose from (default: those of the MeasureUp baseline). */
  bundles?: Parameters<typeof bundlesForExam>[1];
  /** The MeasureUp products to choose from (default: those of the MeasureUp baseline). */
  products?: Parameters<typeof productsForExam>[1];
  /** The exam codes that are retired (default: what Microsoft has retired today). */
  retired?: Set<string>;
  /** The day the copy is for (default: today): which version of a course is in force, whether an exam has retired. */
  now?: Date;
  /** Put in front of the addresses on the site ("https://msfthub.com"), for a reader that is not on the site. */
  site?: string;
  /** The folder of the repository, which the roadmap and the poster read their data from (default: the current one). */
  root?: string;
  /** What the roadmap says in place of what comes after each exam, for a copy that has to stay short. */
  afterExam?: string;
};

/** An address as it is: remark writes "\&" in it, which Markdown reads as "&", but not whoever copies the address. */
function plainAddresses(markdown: string): string {
  return markdown.replace(/\]\((?:[^()\s\\]|\\.)+\)/g, (address) =>
    address.replaceAll("\\&", "&"),
  );
}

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
      setLevels(childrenOf(tree));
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
              effective && daysUntil(effective, options.now) <= 0
                ? "upcoming"
                : "current";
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
              ...(label
                ? [headingNode(label, node.level), ...children]
                : children),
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
            const notice = retirementNotice(
              {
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
              },
              { now: options.now },
            );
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
                        linkNode(
                          notice.replacement.label,
                          notice.replacement.href,
                        ),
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
            const slotOf = (child: MdxNode) =>
              attributeValue(elementOf(child), "slot");
            const productsSlot = children.filter(
              (child) => slotOf(child) === "products",
            );
            const beforeDiscountSlot = children.filter(
              (child) => slotOf(child) === "before-discount",
            );
            const defaultSlot = children.filter((child) => !slotOf(child));
            const productNodes: MdxNode[] =
              productsSlot.length > 0
                ? productsSlot
                : !assessmentUrl && !practiceTestUrl
                  ? productsForExam(options.examCode, options.products).map(
                      (product) => cardNode(product.title, product.href),
                    )
                  : [
                      ...(assessmentUrl
                        ? [
                            cardNode(
                              "MeasureUp Assessment",
                              ensureU44(assessmentUrl),
                            ),
                          ]
                        : []),
                      ...(practiceTestUrl
                        ? [
                            cardNode(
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
              headingNode("MeasureUp Practice Tests", node.level),
              ...productNodes,
              cardNode(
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
                      cardNode(bundle.title, bundle.href),
                    ),
                  ]
                : []),
              ...defaultSlot,
            );
            return index;
          }

          if (name === "CertRoadmap") {
            // the decision tree is a page of links in the browser; the copy lists it as one nested list
            const { root, now, afterExam } = options;
            const roadmap = readRoadmap(root);
            parent.children?.splice(
              index,
              1,
              outlineList(
                roadmapOutline(
                  roadmap,
                  (code: string) => describeExam(code, root, now),
                  attributeValue(node, "start") ?? roadmap.start,
                  root,
                  afterExam,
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
              outlineList(
                posterOutline(loadCertPoster(options.root), certPosterOverlay),
              ),
            );
            return index;
          }

          if (name === "RelatedCerts") {
            if (!options.docs || !options.archive)
              throw new Error(
                `The Markdown copy of ${options.page ?? "a page"} needs the docs and the archive collection for <RelatedCerts> (serializeMdx, options docs and archive)`,
              );
            const { intro, items } = relatedCertifications(
              (attributeValue(node, "examCode") ?? "").toUpperCase(),
              {
                requirements: certificationRequirements,
                external: externalPrerequisites,
                entries: [
                  ...options.docs.map((entry) => ({
                    ...entry,
                    collection: "docs",
                  })),
                  ...options.archive.map((entry) => ({
                    ...entry,
                    collection: "archive",
                  })),
                ],
                statuses: examStatuses,
              },
            );
            parent.children?.splice(
              index,
              1,
              ...(items.length > 0
                ? [
                    headingNode("Related certifications", node.level),
                    paragraphNode(textNode(intro)),
                    listNode(
                      items.map((item) =>
                        paragraphNode(
                          textNode(`${item.relation}: `),
                          linkNode(`${item.code}: ${item.name}`, item.href),
                          textNode(item.status),
                        ),
                      ),
                    ),
                  ]
                : []),
            );
            return index;
          }

          if (name === "LinkCard") {
            parent.children?.splice(
              index,
              1,
              cardNode(
                attributeValue(node, "title") ?? "Link",
                attributeValue(node, "href"),
                attributeValue(node, "description"),
              ),
              ...children,
            );
            return index;
          }

          if (name === "Card" || name === "Dropdown") {
            const description = attributeValue(node, "description");
            parent.children?.splice(
              index,
              1,
              headingNode(attributeValue(node, "title") ?? "Card", node.level),
              ...(description ? [paragraphNode(textNode(description))] : []),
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
                    linkLine(lab.title, lab.href),
                  )
                : voucherEntries(
                    options.docs,
                    category,
                    options.now,
                  ).map((voucher) => {
                    const facts = [
                      ...(voucher.upcoming ? ["Upcoming"] : []),
                      ...voucher.chips,
                    ].join("; ");
                    return linkLine(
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
                ? listNode(items)
                : paragraphNode(textNode(empty)),
            );
            return index;
          }

          if (name && WRAPPERS.has(name)) {
            parent.children?.splice(index, 1, ...children);
            return index;
          }

          // plain HTML in a page: a picture and a link have their own form in Markdown, and paragraphs stand apart
          // without a line break between them
          if (name === "br" && node.type === "mdxJsxFlowElement") {
            parent.children?.splice(index, 1);
            return index;
          }

          if (name === "img" || name === "a") {
            const address = attributeValue(node, name === "a" ? "href" : "src");
            if (!address) return;
            const plain: MdxNode =
              name === "a"
                ? linkNode(
                    plainText(node).replace(/\s+/g, " ").trim() || address,
                    address,
                  )
                : {
                    type: "image",
                    url: address,
                    alt: attributeValue(node, "alt") ?? "",
                  };
            parent.children?.splice(
              index,
              1,
              node.type === "mdxJsxFlowElement" ? paragraphNode(plain) : plain,
            );
            return index + 1;
          }

          // what a component shows is lost without a word unless it is written here: the build stops instead
          if (name && /^[A-Z]/.test(name))
            throw new Error(
              `The Markdown copy of ${options.page ?? "a page"} would leave out <${name}>: say in src/utils/markdown/serializeMdx.ts what the copy shows for it`,
            );
        },
      );
      joinCards(tree);
      const { site } = options;
      if (site)
        visit(tree, (node: MdxNode) => {
          if (node.url?.startsWith("/")) node.url = `${site}${node.url}`;
        });
    })
    .use(remarkStringify);

  const result = await processor.process(body);
  return plainAddresses(result.toString());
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
 * The Markdown copy of a page. `docs` and `archive` are the two collections, which the pages with a list that builds
 * itself need. `notice`, `facts` and `note` are what the page shows above its content without having it in its source:
 * the banner of a study guide change (guideChangeMarkdown in ../guide-change.mjs), the certification of an exam
 * (examFactsMarkdown in ../exam-facts.mjs) and when beta takers get their result (../beta-results.mjs).
 */
export async function serializeEntry(
  entry: MarkdownEntry,
  {
    docs,
    archive,
    notice = "",
    facts = "",
    note = "",
  }: Pick<SerializeOptions, "docs" | "archive"> & {
    notice?: string;
    facts?: string;
    note?: string;
  } = {},
): Promise<string> {
  const copy = await serializeMdx(entry.body ?? "", {
    page: entry.id,
    examCode: examCodeOfEntryId(entry.id),
    docs,
    archive,
  });
  return `${serializeFrontmatter(entry.data)}${notice && `${notice}\n`}${facts && `${facts}\n\n`}${note && `${note}\n\n`}${copy.trim()}\n`;
}
