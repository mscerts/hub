/**
 * Course file -> course page (MDX for the docs system). Pure: no I/O.
 * The page is generated and never edited by hand: change the course file and render again.
 *
 * Layout, in the style of the docs the hub already has: `##` domain with its weight, `###` skill group,
 * `####` task, and under every task a Tabs block with two tabs: "Learning" (modules and units) and
 * "Documentation" (docs pages). Core picks come first in each tab; a supporting pick follows them (maintainer,
 * 2026-10-20: no separate tab for them; 2026-10-21: no description on any button, the relation and the reason
 * stay in the course file). A tab with nothing in it is left out; a task with no pick at all says that none is
 * picked yet (it never says that Microsoft has none: Learn covers most of these tasks). A task with many pages
 * shows its core ones and keeps the supporting ones behind "More pages" (since 2026-12-29, foldSupporting).
 *
 * There are no draft pages (maintainer, 2026-10-21): a generated page is an ordinary page of the site, and it is
 * only reachable from the exam pages, the sidebar or the landing page when the maintainer links it there.
 *
 * A skill group that has fundamentals (docs/courses.md, scripts/lib/course-foundations.mjs) opens with them: a
 * "Fundamentals" block of the same Learning and Documentation tabs, before the group's tasks, for the learner to
 * read first.
 *
 * The review copy (`review`, the picks course-build.mjs lists in FILE.review.json) is the same page with the picks
 * the judge was not sure of, or flagged as another role or product area, in orange and numbered in page order,
 * each with the judge's reason in its card. It exists so that the maintainer can look at those picks in the place
 * where they would be read, and answer with the numbers to drop.
 *
 * A course that follows a blueprint survey (`inputs.survey`: an exam Microsoft is only considering, which has no
 * study guide) opens with a caution that says so, and its texts name the survey instead of the study guide.
 */

import { prettyDate } from "../../src/utils/guide-changes/state.mjs";
import {
  DOC_KINDS,
  OTHER_SITES,
  eachPick,
  isLearnKind,
  kindOfPath,
} from "./course-format.mjs";
import { foundationKey, groupKeyOf } from "./course-foundations.mjs";
import { squish } from "./course-guide.mjs";
import { sideCounts } from "./course-next.mjs";

export const TRACKING = "?WT.mc_id=studentamb_165290";

/** The address of a Learn target with the hub's tracking parameter and no locale. */
export function learnHref(path) {
  return `https://learn.microsoft.com${path}${TRACKING}`;
}

/** The address of a pick's target: a Learn page with the tracking parameter, a page of another site as it is. */
export function hrefOf(target) {
  return isLearnKind(target.kind)
    ? learnHref(target.path)
    : OTHER_SITES[target.kind].href(target.path);
}

/** Text for a double-quoted JSX attribute: no line breaks, no double quotes. */
const attr = (text) => squish(text).replace(/"/g, "'");
/** Text for a markdown heading or a paragraph: nothing MDX would read as an expression or a tag. */
const plain = (text) => squish(text).replace(/[{}<>]/g, (c) => `\\${c}`);

const FLAG_TEXT = {
  "other-role": "Flagged as another job role",
  "other-sub-product": "Flagged as another product area",
  "licensing-tier": "Flagged as another licensing tier",
};

/** What a marked card says before the judge's reason: why it is marked, e.g. "Not sure · Flagged as another job role". */
export function reviewLabel(reasons) {
  const parts = [];
  for (const reason of reasons) {
    if (/not sure/.test(reason)) parts.push("Not sure");
    else {
      const flags = reason.replace(/^flagged:\s*/, "").split(/,\s*/);
      for (const f of flags) parts.push(FLAG_TEXT[f] ?? `Flagged ${f}`);
    }
  }
  return [...new Set(parts)].join(" · ");
}

function card(pick, indent, mark, change = null) {
  const base = `${indent}<LinkCard title="${attr(pick.title)}" href="${hrefOf(pick.target)}" target="_blank"`;
  // a card that only one of the two versions of a course has (docs/course-next.md), said in words as well
  const changed = change
    ? ` change="${change.change}" tag="${attr(change.tag)}"`
    : "";
  if (!mark) return `${base}${changed}/>`;
  const text = `#${mark.n} ${reviewLabel(mark.reasons)}. ${mark.why}`;
  return `${base} tone="review" description="${attr(text)}"/>`;
}

/** A task with more pages than this shows its core pages; the supporting ones are behind "More pages". */
export const MANY_PAGES = 20;
/** Fewer supporting pages than this stay with the others: a button that hides two cards saves nobody anything. */
const FOLD_AT_LEAST = 4;
/** How many pages a tab without a core page shows: the first ones, in the order of the builder. */
const SHOWN_WITHOUT_CORE = 4;

/**
 * The pages of one tab of a task with many pages, split into those the reader sees and those behind "More pages": the
 * supporting ones that `mayFold(pick)` lets go.
 */
function foldSupporting(picks, mayFold) {
  const supporting = picks.filter((p) => p.class === "supporting");
  const first =
    supporting.length === picks.length
      ? supporting.slice(0, SHOWN_WITHOUT_CORE)
      : [];
  const folded = supporting.filter((p) => !first.includes(p) && mayFold(p));
  return folded.length < FOLD_AT_LEAST
    ? { seen: picks, folded: [] }
    : { seen: picks.filter((p) => !folded.includes(p)), folded };
}

/**
 * The tab of a task. `markOf(pick)` returns the numbered review mark of a pick, or null; `changeOf(pick)` the
 * { change, tag } of a card that only one version of the course has, or null; `mayFold` (see foldSupporting) is given
 * for a task with many pages.
 */
function tab(label, picks, markOf, changeOf = () => null, mayFold = null) {
  if (picks.length === 0) return [];
  const { seen, folded } = mayFold
    ? foldSupporting(picks, mayFold)
    : { seen: picks, folded: [] };
  const grid = (list, indent) => [
    `${indent}<CardGrid>`,
    ...list.map((p) => card(p, `${indent}  `, markOf(p), changeOf(p))),
    `${indent}</CardGrid>`,
  ];
  return [
    `  <TabItem label="${label}">`,
    ...grid(seen, "    "),
    ...(folded.length
      ? [
          `    <Dropdown title="More pages (${folded.length})" description="Related steps and deeper details. Read the pages above first." icon="ph:books">`,
          ...grid(folded, "      "),
          "    </Dropdown>",
        ]
      : []),
    "  </TabItem>",
  ];
}

const DOCS_IMPORT =
  "import { LinkCard, CardGrid, Tabs, TabItem } from '@components/docs';";

/** The finished page: its lines as text, with the drop-down among the imports when a task needs one. */
function pageOf(lines) {
  const text = `${lines.join("\n").replace(/\n+$/, "")}\n`;
  return text.includes("<Dropdown ")
    ? text.replace(DOCS_IMPORT, DOCS_IMPORT.replace("Tabs,", "Dropdown, Tabs,"))
    : text;
}

/** Picks split into the two tabs of the page: the Learning tab (modules and units), then the Documentation tab. */
const byTab = (picks) => ({
  learning: picks.filter((p) => !DOC_KINDS.includes(p.target.kind)),
  docs: picks.filter((p) => DOC_KINDS.includes(p.target.kind)),
});

/** The picks of a task as the page shows them: the Learning tab, then the Documentation tab; core before supporting. */
function shownPicks(task) {
  const all = task.picks ?? [];
  return byTab([
    ...all.filter((p) => p.class === "core"),
    ...all.filter((p) => p.class === "supporting"),
  ]);
}

/** The pseudo-task key of a group's fundamentals, or null when the group has none to show. */
function foundationsOf(group) {
  const first = group.tasks?.[0]?.key;
  return first && group.foundations?.length
    ? { key: foundationKey(groupKeyOf(first)), ...byTab(group.foundations) }
    : null;
}

/**
 * The marked picks of a review file in the order the page shows them, numbered from 1:
 * [{ n, task, path, reasons, why, ... }]. A mark whose pick is not in the course is left out, so a review file of
 * another build is noticed by its length. The page and the command that applies the maintainer's answers both
 * take their numbers from here. `only` (a text) numbers just the skill groups whose title contains it, as a page
 * rendered with the same `only` shows them.
 */
export function numberReview(course, review, { only = null } = {}) {
  const marks = new Map(
    (review?.picks ?? []).map((m) => [`${m.task}|${m.path}`, m]),
  );
  const numbered = [];
  for (const domain of course.domains)
    for (const group of domain.groups.filter((g) => shownGroup(g, only))) {
      const shown = [];
      const foundations = foundationsOf(group);
      if (foundations)
        shown.push([
          foundations.key,
          [...foundations.learning, ...foundations.docs],
        ]);
      for (const task of group.tasks) {
        const { learning, docs } = shownPicks(task);
        shown.push([task.key, [...learning, ...docs]]);
      }
      for (const [key, picks] of shown)
        for (const pick of picks) {
          const m = marks.get(`${key}|${pick.target.path}`);
          if (m) numbered.push({ ...m, n: numbered.length + 1 });
        }
    }
  return numbered;
}

/** Whether a skill group is on the page: always, unless `only` (a text) asks for the groups whose title contains it. */
const shownGroup = (group, only) =>
  !only || squish(group.title).toLowerCase().includes(only.toLowerCase());

/** The id the page gives a heading (GitHub's rule: lower case, no punctuation, spaces to hyphens; a repeat gets -1, -2 ...). */
function headingIds(course, only) {
  const seen = new Map();
  const idOf = (text) => {
    const base = squish(text)
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
      .replace(/ /g, "-");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}-${n}`;
  };
  const tasks = new Map();
  if (course.audience) {
    idOf("Audience profile");
    for (const list of course.audience.lists)
      if (leadHeading(list)) idOf(leadHeading(list));
  }
  for (const domain of course.domains) {
    const groups = domain.groups.filter((g) => shownGroup(g, only));
    if (groups.length === 0) continue;
    idOf(`${domain.title}${weightText(domain.weight)}`);
    for (const group of groups) {
      idOf(group.title);
      if (foundationsOf(group)) idOf("Fundamentals");
      for (const task of group.tasks)
        tasks.set(task.key, {
          id: idOf(task.text),
          text: task.text,
          group: group.title,
        });
    }
  }
  return tasks;
}

/** What the note of an overlap calls a documentation page: a page of Learn, or of one of the other sites. */
const docNoun = (path) =>
  OTHER_SITES[kindOfPath(path)]?.page ?? "Microsoft Learn documentation page";

/** The note of a task that has no module or documentation of its own: the resources that also cover it are listed once, under another task. */
function overlapNote(task, shown) {
  const where = (o) => {
    const target = shown.get(o.shownUnder);
    if (!target) return "under another task";
    const here = shown.get(task.key);
    const link = `[${plain(target.text)}](#${target.id})`;
    return here && here.group !== target.group
      ? `under ${link} in the skill group ${plain(target.group)}`
      : `under ${link}`;
  };
  const out = [];
  const list = task.overlaps ?? [];
  if (list.length === 1) {
    out.push(
      ":::note",
      `The Microsoft Learn module "${plain(list[0].title)}" also covers this task. It is listed once, ${where(list[0])}.`,
      ":::",
      "",
    );
  } else if (list.length > 1) {
    out.push(
      ":::note",
      "These Microsoft Learn modules also cover this task. Each is listed once, under the task named:",
      "",
      ...list.map((o) => `- "${plain(o.title)}": ${where(o)}`),
      ":::",
      "",
    );
  }
  const docsList = task.docOverlaps ?? [];
  if (docsList.length === 1) {
    out.push(
      ":::note",
      `The ${docNoun(docsList[0].path)} "${plain(docsList[0].title)}" also covers this task. It is listed once, ${where(docsList[0])}.`,
      ":::",
      "",
    );
  } else if (docsList.length > 1) {
    const nouns = [...new Set(docsList.map((o) => docNoun(o.path)))];
    out.push(
      ":::note",
      `These ${nouns.length === 1 ? nouns[0] : "documentation page"}s also cover this task. Each is listed once, under the task named:`,
      "",
      ...docsList.map((o) => `- "${plain(o.title)}": ${where(o)}`),
      ":::",
      "",
    );
  }
  return out;
}

/** The longest line that can head a list of the audience profile; a longer one is a paragraph with a colon. */
const LEAD_HEADING_MAX = 80;

/** The heading of a list of the audience profile: the line that leads it when it is one short sentence, else null. */
const leadHeading = ({ lead }) =>
  lead && lead.length <= LEAD_HEADING_MAX && !/[.!?]\s/.test(lead)
    ? lead
    : null;

/**
 * The audience profile: the guide's own words in the guide's order (a list says after how many paragraphs it comes).
 * A list whose items are concepts has a card for each resource the maintainer chose for one (the concept is the
 * title, the resource its description), then the concepts that have no resource as text. A page of Learn gets the
 * tracking parameter; a page of another site is linked as it is.
 */
function audienceSection(audience, { review, headings = markdownHeadings }) {
  const out = [headings.h(2, "Audience profile"), ""];
  const left = [...audience.intro];
  const paragraphs = (count) => {
    for (const text of left.splice(0, count)) out.push(plain(text), "");
  };
  let open = 0;
  for (const list of audience.lists) {
    const written = audience.intro.length - left.length;
    paragraphs((list.after ?? audience.intro.length) - written);
    const heading = leadHeading(list);
    if (heading) out.push(headings.h(3, heading), "");
    else if (list.lead) out.push(`${plain(list.lead)}:`, "");
    if (list.kind !== "prerequisite") {
      out.push(...list.items.map((i) => `- ${plain(i.text)}`), "");
      continue;
    }
    const cards = list.items.flatMap((item) =>
      (item.picks ?? []).map(
        (pick) =>
          `  <LinkCard title="${attr(item.text)}" description="${attr(pick.title)}" href="${pick.kind === "learn" ? learnHref(pick.path) : pick.href}" target="_blank"/>`,
      ),
    );
    if (cards.length) out.push("<CardGrid>", ...cards, "</CardGrid>", "");
    const bare = list.items.filter((i) => !i.picks?.length);
    if (bare.length) {
      out.push(...bare.map((i) => `- ${plain(i.text)}`), "");
      open += bare.filter((i) => i.picks === undefined).length;
    }
  }
  paragraphs(left.length);
  if (review && open > 0)
    out.push(
      ":::caution",
      `${open} concept${open === 1 ? " has" : "s have"} no resource chosen yet and ${open === 1 ? "is" : "are"} listed as text. Choose one with node scripts/course-audience.mjs.`,
      ":::",
      "",
    );
  return out;
}

/** The blueprint survey the course follows ({ source, posted }), or null: the exam of such a course has no study guide. */
const surveyOf = (course) => course.inputs?.survey ?? null;

/** The page description; the exam's name is left out when it would push the description past what the site allows (170 characters). */
function fullDescription(course) {
  const by = surveyOf(course)
    ? "the skills of Microsoft's blueprint survey"
    : "study guide task";
  const base = `Follow a structured ${course.code} course organized by ${by}, with Microsoft Learn training and documentation`;
  const named = `${base} for ${course.name}.`;
  return named.length <= 165 ? named : `${base}.`;
}

/** The weight of a domain as " (20–25%)", or "" when the guide gave none. */
function weightText(weight) {
  if (!weight) return "";
  return weight.min === weight.max
    ? ` (${weight.min}%)`
    : ` (${weight.min}–${weight.max}%)`;
}

/**
 * Render a validated course file to MDX (a string ending in a newline). `labPage` is the address of the exam's
 * lab page, which the opening note links when the hub has one. `review` is the review file of the build
 * ({ picks: [{ task, path, reasons, why }] }); with it the page is the review copy (see the top of this file).
 * `only` (a text) renders just the skill groups whose title contains it, as a preview of one group.
 * `examPage` (the address of the exam's page on the hub) and `prepare` ({ title, href }: the How to Prepare page
 * that exam page links) add the second paragraph of the intro: which preparation guide the course follows and
 * where the exam's other resources are. Both are optional; the command line reads them from the exam page.
 * `studyGuide` (the address of the hub's own study guide of an exam that has only a blueprint survey) is linked in
 * the opening of such a course.
 */
/**
 * The second paragraph of the intro, as lines (empty when neither address is known): the How to Prepare page the
 * course follows, and the exam page with everything that is not Microsoft Learn reading.
 */
function introGuidance(course, { examPage, prepare }) {
  const survey = surveyOf(course);
  const sentences = [];
  if (prepare?.href && prepare?.title)
    sentences.push(
      `The course follows the approach of [${plain(prepare.title)}](${prepare.href}): ${survey ? "" : "the study guide is the source of truth for what the exam covers, so "}work through it task by task, with the training to learn a topic and the documentation for the details and for hands-on work.`,
    );
  if (examPage)
    sentences.push(
      `Videos${survey ? "" : ", practice tests"} and the other resources for the exam are on the [${course.code} Study Materials](${examPage}) page.`,
    );
  return sentences.length ? ["", sentences.join(" ")] : [];
}

/** An HTML-escaped text. */
const esc = (text) =>
  String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** How headings are written: markdown (the page's own table of contents lists them) or plain HTML with ids. */
const markdownHeadings = {
  h: (level, raw, _task = null, suffix = "") =>
    `${"#".repeat(level)} ${plain(raw)}${suffix}`,
};

/** The texts of the headings of a course, in the order the page writes them (the html mode gives each an id). */
function headingTexts(course, only) {
  const list = [];
  if (course.audience) {
    list.push({ text: "Audience profile" });
    for (const l of course.audience.lists)
      if (leadHeading(l)) list.push({ text: leadHeading(l) });
  }
  for (const domain of course.domains) {
    const groups = domain.groups.filter((g) => shownGroup(g, only));
    if (groups.length === 0) continue;
    list.push({ text: `${domain.title}${weightText(domain.weight)}` });
    for (const group of groups) {
      list.push({ text: group.title });
      if (foundationsOf(group)) list.push({ text: "Fundamentals" });
      for (const task of group.tasks)
        list.push({ text: task.text, key: task.key });
    }
  }
  return list;
}

/**
 * Plain HTML headings with ids that start with `prefix`, for a version of a course inside a tab: a heading of
 * the page's markdown would be listed in "On this page" once for every version. The ids follow GitHub's rule, so
 * the links between the tasks of one version keep working; `tasks` has the shape headingIds returns.
 */
function htmlHeadings(course, only, prefix, taskHeading, plainHeading = null) {
  const seen = new Map();
  const texts = headingTexts(course, only);
  const ids = texts.map(({ text }) => {
    const base = squish(text)
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
      .replace(/ /g, "-");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${prefix}${n === 0 ? base : `${base}-${n}`}`;
  });
  const tasks = new Map();
  const groupOf = new Map();
  for (const domain of course.domains)
    for (const group of domain.groups)
      for (const task of group.tasks) groupOf.set(task.key, group.title);
  texts.forEach((t, i) => {
    if (t.key)
      tasks.set(t.key, {
        id: ids[i],
        text: t.text,
        group: groupOf.get(t.key),
      });
  });
  let at = 0;
  return {
    tasks,
    h(level, raw, task = null, suffix = "") {
      const id = ids[at++];
      const inner = task ? taskHeading?.(task) : plainHeading?.(raw, suffix);
      return `<h${level} id="${id}">${inner ?? esc(`${squish(raw)}${suffix}`)}</h${level}>`;
    },
  };
}

/**
 * The lines of a course page after its opening note: the audience profile, then every domain, skill group and
 * task with its picks. `headings` writes the headings; `changeOf(task, pick)` says of a card that only one
 * version of the course has so (docs/course-next.md).
 */
function courseBody(
  course,
  {
    review = null,
    only = null,
    headings = markdownHeadings,
    shown = null,
    changeOf = null,
    marks = new Map(),
  },
) {
  const taskIds = shown ?? headingIds(course, only);
  const pointedTo = new Set(
    course.domains
      .flatMap((domain) => domain.groups)
      .flatMap((group) => group.tasks)
      .flatMap((task) => [
        ...(task.overlaps ?? []),
        ...(task.docOverlaps ?? []),
      ])
      .map((o) => `${o.shownUnder}|${o.path}`),
  );
  const out = [];
  if (course.audience)
    out.push(
      ...audienceSection(course.audience, {
        review: Boolean(review),
        headings,
      }),
    );
  for (const domain of course.domains) {
    const groups = domain.groups.filter((g) => shownGroup(g, only));
    if (groups.length === 0) continue;
    out.push(headings.h(2, domain.title, null, weightText(domain.weight)), "");
    for (const group of groups) {
      out.push(headings.h(3, group.title), "");
      const foundations = foundationsOf(group);
      if (foundations) {
        const markOf = (pick) =>
          marks.get(`${foundations.key}|${pick.target.path}`) ?? null;
        const change = (pick) =>
          changeOf ? changeOf(foundations, pick) : null;
        out.push(
          headings.h(4, "Fundamentals"),
          "",
          "The concepts behind the tasks of this skill group. Work through them first: the tasks below assume you know them.",
          "",
          "<Tabs>",
          ...tab("Learning", foundations.learning, markOf, change),
          ...tab("Documentation", foundations.docs, markOf, change),
          "</Tabs>",
          "",
        );
      }
      for (const task of group.tasks) {
        out.push(headings.h(4, task.text, task), "");
        const { learning, docs } = shownPicks(task);
        const markOf = (pick) =>
          marks.get(`${task.key}|${pick.target.path}`) ?? null;
        const change = (pick) => (changeOf ? changeOf(task, pick) : null);
        // what the page counts or points to stays in view: a marked card, and a page that the note of another task
        // says is listed here
        const mayFold =
          learning.length + docs.length > MANY_PAGES
            ? (pick) =>
                !markOf(pick) &&
                !change(pick) &&
                !pointedTo.has(`${task.key}|${pick.target.path}`)
            : null;
        const tabs = [
          ...tab("Learning", learning, markOf, change, mayFold),
          ...tab("Documentation", docs, markOf, change, mayFold),
        ];
        const overlap = overlapNote(task, taskIds);
        if (tabs.length === 0 && overlap.length) out.push(...overlap);
        else if (tabs.length === 0)
          out.push(
            ":::note",
            "We have not picked a page for this task yet.",
            ":::",
            "",
          );
        else out.push(...overlap, "<Tabs>", ...tabs, "</Tabs>", "");
      }
    }
  }
  return out;
}

/**
 * What the opening note says about the fundamentals, with a space before it, or "": not every skill group has some, and
 * the sentence has to be true of the page. `courses` are the versions of the course the page shows.
 */
function fundamentalsSentence(...courses) {
  const groups = courses.flatMap((course) =>
    course.domains.flatMap((domain) => domain.groups ?? []),
  );
  const open = groups.filter((group) => group.foundations?.length).length;
  if (open === 0) return "";
  if (open === groups.length)
    return " Each skill group opens with its fundamentals, the theory behind its tasks, to read before the tasks.";
  return ` ${open > groups.length / 2 ? "Most" : "Some"} skill groups open with their fundamentals, the theory behind the tasks, to read before the tasks.`;
}

/**
 * The opening of a course that follows a blueprint survey: a caution that Microsoft has not confirmed the exam and
 * where the skills come from, then what the course is. `studyGuide` is the address of the hub's own page with these
 * skills, which stands in for the study guide Microsoft has not published.
 */
function surveyIntro(course, { examPage, prepare, studyGuide, fundamentals }) {
  const { source, posted } = surveyOf(course);
  const manual = [...eachPick(course)].some(
    ({ pick }) => pick.target.kind === "postgresql",
  );
  return [
    ":::caution",
    `Microsoft has not confirmed this exam and has not published a study guide for it. This course follows the skills in the [blueprint survey](${source}${TRACKING}) that Microsoft published on ${prettyDate(posted)}, when it said that it is considering the exam. The skills can still change, and the exam may never be released.`,
    ":::",
    "",
    ":::note",
    `This course is a collection of Microsoft Learn modules and documentation pages${manual ? ", and of pages of the PostgreSQL manual" : ""}, arranged by the skills in the survey${studyGuide ? ` (see our [unofficial ${course.code} study guide](${studyGuide}))` : ""}. Each task of the survey links to the training and the documentation that cover it.${fundamentals} Tutorials and quickstarts are left out, and the exercises are inside the modules.`,
    ...introGuidance(course, { examPage, prepare }),
    ":::",
    "",
  ];
}

/** The opening note of a course page: what the course is, and how it fits the hub's preparation guidance. */
function introNote(
  course,
  { labPage, examPage, prepare, studyGuide, version, fundamentals },
) {
  if (surveyOf(course))
    return surveyIntro(course, {
      examPage,
      prepare,
      studyGuide,
      fundamentals,
    });
  const guideUrl = `https://learn.microsoft.com/credentials/certifications/resources/study-guides/${course.code.toLowerCase()}${TRACKING}`;
  return [
    ":::note",
    `This course is a collection of Microsoft Learn modules and documentation pages, arranged by the skills measured in the [official ${course.code} study guide](${guideUrl})${version}. Each task of the guide links to the Microsoft Learn training and the documentation that cover it.${fundamentals} Exercises, guided projects, tutorials and quickstarts are on ${labPage ? `the [${course.code} labs page](${labPage})` : "the lab page"}, not here.`,
    ...introGuidance(course, { examPage, prepare }),
    ":::",
    "",
  ];
}

export function renderCourse(
  course,
  {
    labPage = null,
    review = null,
    only = null,
    examPage = null,
    prepare = null,
    studyGuide = null,
  } = {},
) {
  const version = course.inputs?.guideAsOf
    ? ` (${plain(course.inputs.guideAsOf)} version)`
    : "";
  const marks = new Map(
    numberReview(course, review, { only }).map((m) => [
      `${m.task}|${m.path}`,
      m,
    ]),
  );
  const out = [
    "---",
    `title: ${only ? JSON.stringify(`${course.code} Study Guide Course: ${plain(only)}${review ? " (review copy)" : ""}`) : `${course.code} Study Guide Course${review ? " (review copy)" : ""}`}`,
    `description: "${attr(
      only
        ? `Preview ${course.code} course resources for ${plain(only)}. Follow the selected Microsoft Learn reading for this skill group.`
        : review
          ? `Review the draft ${course.code} study guide course. Inspect selected Microsoft Learn resources and flagged picks before the course is finalized.`
          : fullDescription(course),
    )}"`,
    "---",
    DOCS_IMPORT,
    "",
    ...introNote(course, {
      labPage,
      examPage,
      prepare,
      studyGuide,
      version,
      fundamentals: fundamentalsSentence(course),
    }),
  ];
  if (only)
    out.push(
      ":::caution",
      `This is a preview of the skill groups whose title contains "${plain(only)}", not the whole course.`,
      ":::",
      "",
    );
  if (review)
    out.push(
      ":::caution",
      `This is the review copy. Every page the judge picked is here. The ${marks.size} orange cards are the ones it was not sure about, or flagged as written for another job role or product area; each says why. To drop one, give its number.`,
      ":::",
      "",
    );
  out.push(...courseBody(course, { review, only, marks }));
  return pageOf(out);
}

/** The markup of a marked task heading: its words, then a badge that says it in words (colour is never the only cue). */
function taskMarkup(kind, text, labels, other = null) {
  const badge = (cls, label) =>
    ` <span class="course-mark course-mark--${cls}">${esc(label)}</span>`;
  // the wording of the other version, under a reworded task: "Was: ..." where the new wording is shown, "Now: ..."
  // where the old one is
  const line = (word) =>
    other ? `<span class="course-was">${esc(word)}: ${esc(other)}</span>` : "";
  switch (kind) {
    case "new":
      return `<ins class="course-ins">${esc(text)}</ins>${badge("added", labels.added)}`;
    case "reworded-upcoming":
      return `<ins class="course-ins">${esc(text)}</ins>${badge("added", labels.reworded)}${line(labels.was)}`;
    case "reworded-current":
      return `${esc(text)}${badge("neutral", labels.rewordedCurrent)}${line(labels.now)}`;
    case "reworded-single":
      return `${esc(text)}${badge("neutral", labels.rewordedSingle)}${line(labels.was)}`;
    case "leaves":
      return `<span class="course-leaves">${esc(text)}</span>${badge("removed", labels.leaves)}`;
    case "ends":
      return `<span class="course-ends">${esc(text)}</span>${badge("ending", labels.leaves)}`;
    default:
      return null;
  }
}

/** The heading of the audience profile, with a badge when the guide changed it (the profile is not compared line by line). */
const audienceHeading = (side, labels) => (raw) =>
  side.audience && raw === "Audience profile"
    ? `${esc(raw)} <span class="course-mark course-mark--neutral">${esc(labels.audience)}</span>`
    : null;

/** The longest a task's text is when a moved card names it: the tag is a small badge in a narrow card. */
const MOVE_TASK_CHARS = 70;
const shorten = (text) =>
  text.length > MOVE_TASK_CHARS
    ? `${text.slice(0, MOVE_TASK_CHARS - 1).trimEnd()}…`
    : text;

/**
 * One version of a course inside a tab: plain HTML headings with marked tasks, and the cards marked that only this
 * version has ("added", green), that only the other version has ("removed", red) or that sit in another place in the
 * other version ("moved", yellow, the tag names the task or whose fundamentals it is). `side` is one side of versionMarks; `moved` is the
 * start of the tag of a moved card ("Moves to" on the old side, "Moves here from" on the new one). `ending` is
 * the course in force while the change is only upcoming: what leaves is still right for the exam until the day, so
 * it is grey ("ends"), not red; red is for the previous course once the change has taken effect.
 */
function versionSide(course, prefix, side, labels, moved, ending = false) {
  const headings = htmlHeadings(
    course,
    null,
    prefix,
    (task) => {
      let kind = side.task.get(task.key);
      if (ending && kind === "leaves") kind = "ends";
      return kind
        ? taskMarkup(kind, task.text, labels, side.was.get(task.key))
        : null;
    },
    audienceHeading(side, labels),
  );
  return courseBody(course, {
    headings,
    shown: headings.tasks,
    changeOf: (task, pick) => {
      const id = `${task.key}|${pick.target.path}`;
      const kind = side.card.get(id);
      if (!kind) return null;
      if (kind === "moved")
        return {
          change: "moved",
          tag: `${moved}: ${shorten(side.moves.get(id) ?? "")}`,
        };
      if (kind === "removed" && ending)
        return { change: "ending", tag: labels.cardRemoved };
      return {
        change: kind,
        tag: kind === "added" ? labels.cardAdded : labels.cardRemoved,
      };
    },
  });
}

/**
 * The line above a version: what the tab is for and what the colours mean, then a strip of what it marks, counted
 * (a reader checks the numbers against the cards below). Wrapped so that a page with an upcoming course can hide it
 * on the effective day (CourseVersions.astro). `goneKind` is the colour of what the other version no longer has:
 * "ending" (grey, the course in force before the day) or "removed" (red, the previous course).
 */
function legendNote(text, side, labels, goneKind) {
  const counts = sideCounts(side);
  const chip = (kind, n, noun, word) =>
    n > 0
      ? `<span class="course-chip course-chip--${kind}">${n} ${noun}${n === 1 ? "" : "s"} ${esc(word)}</span>`
      : "";
  const chips = [
    chip("neutral", counts.reworded, "task", labels.words.reworded),
    chip("added", counts.taskNew, "task", labels.words.taskNew),
    chip(goneKind, counts.taskGone, "task", labels.words.taskGone),
    chip("added", counts.cardNew, "card", labels.words.cardNew),
    chip(goneKind, counts.cardGone, "card", labels.words.cardGone),
    chip("moved", counts.cardMoved, "card", labels.words.cardMoved),
  ].filter(Boolean);
  return [
    '<div class="course-legend">',
    "",
    `<p>${esc(text)}</p>`,
    ...(chips.length
      ? ["", `<p class="course-strip">${chips.join(" ")}</p>`]
      : []),
    "",
    "</div>",
    "",
  ];
}

/**
 * The page of a course that has a previous course (docs/course-next.md): the course in force first, the course
 * before it second, and what differs marked in both, like the Changes page of a study guide. `marks` is
 * versionMarks({ current: previous, next: current }), so the marks of its `upcoming` side belong to the course in
 * force; `labels` is previousLabels. There is no day on which this page changes, so the component has no script.
 */
export function renderCoursePrevious(
  current,
  previous,
  { marks, labels, labPage = null, examPage = null, prepare = null },
) {
  const version = current.inputs?.guideAsOf
    ? ` (${plain(current.inputs.guideAsOf)} version)`
    : "";
  const out = [
    "---",
    `title: ${current.code} Study Guide Course`,
    `description: "${attr(fullDescription(current))}"`,
    "---",
    DOCS_IMPORT,
    "import CourseVersions from '@components/CourseVersions.astro';",
    "",
    ...introNote(current, {
      labPage,
      examPage,
      prepare,
      version,
      fundamentals: fundamentalsSentence(current, previous),
    }),
    `<CourseVersions currentLabel="${attr(labels.current)}" previousLabel="${attr(labels.previous)}">`,
    "",
    '<div slot="current">',
    "",
    ...legendNote(labels.currentLegend, marks.upcoming, labels, "removed"),
    ...versionSide(current, "current-", marks.upcoming, labels, labels.movedIn),
    "",
    "</div>",
    "",
    '<div slot="previous">',
    "",
    ...legendNote(labels.previousLegend, marks.current, labels, "removed"),
    ...versionSide(
      previous,
      "previous-",
      marks.current,
      labels,
      labels.movedOut,
    ),
    "",
    "</div>",
    "",
    "</CourseVersions>",
  ];
  return pageOf(out);
}

/**
 * The page of a course while the study guide announces other tasks: the course in force and the upcoming course,
 * a tab each (docs/course-next.md). `marks` is versionMarks of the two (scripts/lib/course-next.mjs);
 * `effective` is the day the upcoming skills count from (YYYY-MM-DD); `labels` holds the words of the two tabs
 * and of the marks, written by the caller from the day (see versionLabels in scripts/lib/course-next.mjs).
 * The headings are plain HTML (see htmlHeadings) and every mark says what differs in words as well as colour.
 */
export function renderCourseVersions(
  current,
  next,
  { marks, effective, labels, labPage = null, examPage = null, prepare = null },
) {
  const version = next.inputs?.guideAsOf
    ? ` (${plain(next.inputs.guideAsOf)} version)`
    : "";
  const out = [
    "---",
    `title: ${next.code} Study Guide Course`,
    `description: "${attr(fullDescription(next))}"`,
    "---",
    DOCS_IMPORT,
    "import CourseVersions from '@components/CourseVersions.astro';",
    "",
    ...introNote(next, {
      labPage,
      examPage,
      prepare,
      version,
      fundamentals: fundamentalsSentence(current, next),
    }),
    `<CourseVersions effective="${effective}" currentLabel="${attr(labels.current)}" upcomingLabel="${attr(labels.upcoming)}">`,
    "",
    '<div slot="current">',
    "",
    ...legendNote(labels.currentLegend, marks.current, labels, "ending"),
    ...versionSide(
      current,
      "current-",
      marks.current,
      labels,
      labels.movedOut,
      true,
    ),
    "",
    "</div>",
    "",
    '<div slot="upcoming">',
    "",
    ...legendNote(labels.upcomingLegend, marks.upcoming, labels, "ending"),
    ...versionSide(next, "upcoming-", marks.upcoming, labels, labels.movedIn),
    "",
    "</div>",
    "",
    "</CourseVersions>",
  ];
  return pageOf(out);
}

/**
 * The page of a course whose two versions differ only in wording: one course, not two tabs with the same pages in
 * both. `course` is the newer course (the upcoming one, or the course in force that replaced the previous one) and
 * `side` is the side of versionMarks that belongs to it (`marks.upcoming`); a reworded task keeps the new wording
 * and says from which day. The ids are those of an ordinary page, so the old links to a task keep working.
 */
export function renderCourseSingle(
  course,
  { side, labels, labPage = null, examPage = null, prepare = null },
) {
  const version = course.inputs?.guideAsOf
    ? ` (${plain(course.inputs.guideAsOf)} version)`
    : "";
  const headings = htmlHeadings(
    course,
    null,
    "",
    (task) =>
      side.task.has(task.key)
        ? taskMarkup(
            "reworded-single",
            task.text,
            labels,
            side.was.get(task.key),
          )
        : null,
    audienceHeading(side, labels),
  );
  const out = [
    "---",
    `title: ${course.code} Study Guide Course`,
    `description: "${attr(fullDescription(course))}"`,
    "---",
    DOCS_IMPORT,
    "import CourseVersions from '@components/CourseVersions.astro';",
    "",
    ...introNote(course, {
      labPage,
      examPage,
      prepare,
      version,
      fundamentals: fundamentalsSentence(course),
    }),
    "<CourseVersions single>",
    "",
    '<div class="course-legend">',
    "",
    `<p>${esc(labels.singleLegend)}</p>`,
    "",
    "</div>",
    "",
    ...courseBody(course, { headings, shown: headings.tasks }),
    "",
    "</CourseVersions>",
  ];
  return pageOf(out);
}
