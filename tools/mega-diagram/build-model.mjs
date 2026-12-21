// Collects everything the hub knows about the exams and certifications into one model, for the mega
// diagram: a personal working view, not part of the site or the build. The hand-edited data is
// relations.json (one relationship per pair of tiles) and products.json (the product-pill vocabulary).
// Run from anywhere:
//   node tools/mega-diagram/build-model.mjs
// It writes model.json and products-unmatched.txt into MEGA_DIAGRAM_OUT (an absolute path, default:
// this folder; both are gitignored). build.mjs puts the model into mega-diagram.html.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
process.chdir(ROOT); // some of the hub's modules read their data relative to the working directory
const HERE = import.meta.dirname;
const OUT = process.env.MEGA_DIAGRAM_OUT
  ? path.resolve(process.env.MEGA_DIAGRAM_OUT)
  : HERE;
fs.mkdirSync(OUT, { recursive: true });

// descriptions.json: the thorough, hand-written description of a certification (from its study guide: the audience
// profile and the tasks, not the task group names). It replaces the short "is about" sentence on the card.
const DESCRIPTIONS_PATH = path.join(HERE, "descriptions.json");
const DESCRIPTIONS = fs.existsSync(DESCRIPTIONS_PATH)
  ? (JSON.parse(fs.readFileSync(DESCRIPTIONS_PATH, "utf8")).descriptions ?? {})
  : {};
// crossCutting: certifications whose topics help with almost every other exam (identity), marked on the card and in the panel.
const CROSS_CUTTING = fs.existsSync(DESCRIPTIONS_PATH)
  ? (JSON.parse(fs.readFileSync(DESCRIPTIONS_PATH, "utf8")).crossCutting ?? {})
  : {};
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const readJson = (p, fallback = null) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
  } catch {
    return fallback;
  }
};
const readText = (p) => {
  try {
    return fs.readFileSync(path.join(ROOT, p), "utf8");
  } catch {
    return null;
  }
};

const { loadCertPoster } = await imp("src/utils/cert-poster-data.mjs");
const poster = await imp("src/utils/cert-poster.mjs");
const { certPosterOverlay: overlay } = await imp(
  "src/data_files/cert-poster-overlay.mjs",
);
const { examStatuses, examStatusNames } = await imp(
  "src/data_files/exam-status.mjs",
);
const { TIER_ORDER, examBadges, stepContext, prerequisiteNote, levelOf } =
  await imp("src/utils/cert-poster-plan.mjs");
// guide-change.mjs loads its data with Vite's import.meta.glob, which plain Node lacks: the same
// banner is built here from the history file with the module that decides it.
const { versionState } = await imp("src/utils/guide-changes/state.mjs");
const { changePath } = await imp("src/utils/guide-changes/codes.mjs");
const guideChangeFor = (code) => {
  const history = readJson(`src/data_files/study-guide-history/${code}.json`);
  if (!history) return null;
  return {
    href: changePath(code),
    state: versionState(history, new Date()).banner,
  };
};

const data = loadCertPoster(ROOT);
const certs = data.certifications;
const roadmap = readJson("src/data_files/cert-roadmap.json", { nextSteps: {} });
const learnExams = readJson("src/data_files/learn-exams.json", {
  exams: [],
  certifications: [],
});
const retiring = readJson("src/data_files/retiring-exams.json", { exams: [] });
const beta = readJson("src/data_files/beta-exams.json", { exams: [] });
const measureup = readJson("src/data_files/measureup-products.json", {
  products: [],
});
const courseVideos = readJson("src/data_files/course-videos.json", {
  courses: [],
});
const channelVideos = readJson("src/data_files/channel-videos.json", {
  channels: {},
});
const learnCourses = readJson("src/data_files/learn-courses.json", {
  courses: [],
});
const partnerPages = readJson("src/data_files/partner-designations.json", {
  pages: [],
});
const missing = readJson("src/data_files/missing-resources.json", {});
const schedule = readJson("src/data_files/retirement-schedule.json", {
  rows: [],
});
const guideOf = new Map((learnExams.studyGuides ?? []).map((g) => [g.code, g]));
const slugRetire = new Map(
  (schedule.rows ?? [])
    .filter((r) => r.kind === "certification")
    .map((r) => [r.slug, r]),
);

// ── which exam pages exist ───────────────────────────────────────────────────────────────────
const AREAS = [
  "aibusiness",
  "azure",
  "dynamics",
  "github",
  "microsoft365",
  "office",
  "power",
  "security",
];
const pages = new Map(); // code -> { area, archived, file }
for (const [dir, archived] of [
  ["src/content/docs", false],
  ["src/content/archive", true],
]) {
  for (const area of AREAS) {
    const d = path.join(ROOT, dir, area);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      if (!f.endsWith(".mdx")) continue;
      const code = f.slice(0, -4).toUpperCase();
      if (!pages.has(code) || !archived)
        pages.set(code, { area, archived, file: path.join(dir, area, f) });
    }
  }
}

// ── an exam page: front matter, resources by tab ────────────────────────────────────────────
function frontMatter(text) {
  const m = /^---\n([\s\S]*?)\n---/.exec(text ?? "");
  const out = {};
  if (!m) return out;
  for (const line of m[1].split("\n")) {
    const kv = /^(\w+):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].replace(/^"|"$/g, "");
  }
  return out;
}
const attr = (tag, name) => {
  const m = new RegExp(`${name}="([^"]*)"`).exec(tag);
  return m ? m[1] : null;
};
function cardsByTab(text) {
  const body = (text ?? "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const tabs = [];
  const re = /<TabItem\s+label="([^"]+)"[^>]*>|<\/TabItem>/g;
  let current = null;
  let last = 0;
  const addCards = (chunk, tab) => {
    for (const m of chunk.matchAll(/<LinkCard\b[^>]*>/g)) {
      const title = attr(m[0], "title");
      const href = attr(m[0], "href");
      if (title)
        tab.cards.push({
          title,
          href,
          description: attr(m[0], "description") ?? undefined,
        });
    }
  };
  const top = { label: "Get started", cards: [] };
  let m;
  while ((m = re.exec(body))) {
    const chunk = body.slice(last, m.index);
    addCards(chunk, current ?? top);
    if (m[1]) {
      current = { label: m[1], cards: [] };
      tabs.push(current);
    } else current = null;
    last = re.lastIndex;
  }
  addCards(body.slice(last), current ?? top);
  return [top, ...tabs].filter((t) => t.cards.length);
}
const hasTag = (text, tag) => new RegExp(`<${tag}\\b`).test(text ?? "");

// ── study guide history ──────────────────────────────────────────────────────────────────────
function guideInfo(code) {
  const h = readJson(`src/data_files/study-guide-history/${code}.json`);
  if (!h?.versions?.length) return null;
  const v = h.versions[h.versions.length - 1];
  const lines = v.lines ?? [];
  const take = (heading) => {
    const i = lines.findIndex((l) => l.replace(/^#+\s*/, "") === heading);
    if (i < 0) return [];
    const out = [];
    for (let k = i + 1; k < lines.length && !lines[k].startsWith("#"); k++)
      out.push(lines[k]);
    return out;
  };
  return {
    versions: h.versions.map((x) => ({
      n: x.n,
      asOf: x.asOf,
      firstSeen: x.firstSeen,
    })),
    asOf: v.asOf,
    audience: take("Audience profile")
      .filter((l) => l && !l.startsWith("- "))
      .slice(0, 4),
    skills: take("Skills at a glance").map((l) => l.replace(/^- /, "")),
  };
}

// ── the Study Guide Course: what it picks ───────────────────────────────────────────────────
function courseInfo(code) {
  const c = readJson(`src/data_files/courses/${code}.json`);
  if (!c) return null;
  const paths = new Set();
  let picks = 0;
  const walk = (o) => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === "object") {
      if (o.target?.path) {
        paths.add(o.target.path);
        picks++;
      }
      for (const v of Object.values(o)) walk(v);
    }
  };
  walk(c.domains);
  return {
    guideAsOf: c.inputs?.guideAsOf ?? null,
    domains: (c.domains ?? []).map((d) => ({
      title: d.title,
      weight: d.weight,
    })),
    picks: paths.size,
    paths: [...paths],
    page: fs.existsSync(
      path.join(ROOT, `src/content/docs/courses/${code.toLowerCase()}.mdx`),
    ),
    upcoming: fs.existsSync(
      path.join(ROOT, `src/data_files/courses/${code}.next.json`),
    ),
  };
}

// ── lab page: counts per tab, the Applied Skills ───────────────────────────────────────────
function labInfo(code, area) {
  const text =
    readText(`src/content/docs/labs/${area}/${code.toLowerCase()}.mdx`) ??
    readText(`src/content/archive/labs/${area}/${code.toLowerCase()}.mdx`);
  if (!text) return null;
  const tabs = cardsByTab(text).filter((t) => t.label !== "Get started");
  return {
    tabs: tabs.map((t) => ({ label: t.label, count: t.cards.length })),
    appliedSkills: (
      tabs.find((t) => /applied/i.test(t.label))?.cards ?? []
    ).map((c) => c.title),
  };
}

// ── the model ────────────────────────────────────────────────────────────────────────────────
const statusOf = new Map();
for (const [area, byCode] of Object.entries(examStatuses))
  for (const [code, s] of Object.entries(byCode))
    statusOf.set(code, { ...s, area });
const retiringOf = new Map(retiring.exams.map((e) => [e.code, e]));
const betaOf = new Map(beta.exams.map((e) => [e.code, e]));
const learnExamOf = new Map((learnExams.exams ?? []).map((e) => [e.code, e]));
const mu = new Map();
for (const p of measureup.products ?? []) {
  if (!mu.has(p.examCode)) mu.set(p.examCode, []);
  mu.get(p.examCode).push({ name: p.name, type: p.type, url: p.url });
}
const cv = new Map(
  Array.isArray(courseVideos.courses)
    ? courseVideos.courses
    : Object.entries(courseVideos.courses ?? {}),
);
const savill = [];
for (const c of Object.values(channelVideos.channels ?? {}))
  for (const v of c.videos ?? []) savill.push({ ...v, channel: c.name });
const learnCourseOf = new Map();
for (const c of learnCourses.courses ?? [])
  if (c.kind === "exam" && c.exam) learnCourseOf.set(c.exam, c);
const partnerAreas = (partnerPages.pages ?? []).map((p) => ({
  label: p.label,
  url: p.url,
  areas: p.areas,
}));

const examIndex = new Map(); // code -> { cert slugs }
const examInfo = {};
function buildExam(code, certSlugs, fromCert) {
  if (examInfo[code]) {
    for (const s of certSlugs)
      if (!examInfo[code].certs.includes(s)) examInfo[code].certs.push(s);
    return;
  }
  const page = pages.get(code);
  const text = page ? readText(page.file) : null;
  const fm = frontMatter(text);
  const area = page?.area ?? fromCert?.area ?? null;
  const st = statusOf.get(code) ?? null;
  const rt = retiringOf.get(code) ?? null;
  const bt = betaOf.get(code) ?? null;
  const le = learnExamOf.get(code) ?? null;
  const tabs = text ? cardsByTab(text) : [];
  const allCards = tabs.flatMap((t) => t.cards);
  const has = (re) => allCards.some((c) => re.test(c.title));
  const video = cv.get(code);
  examInfo[code] = {
    code,
    certs: [...certSlugs],
    name: fm.examName || fromCert?.name || le?.name || null,
    pageTitle: fm.title ?? null,
    description: fm.description ?? null,
    area,
    href: page
      ? `/certs/${page.archived ? "archive/" : ""}${page.area}/${code.toLowerCase()}/`
      : null,
    archived: page?.archived ?? false,
    status: st ? { text: st.text, since: st.since ?? null } : null,
    retirement: rt
      ? { date: rt.retirementDate, replacement: rt.replacementCode ?? null }
      : null,
    beta: bt
      ? {
          start: bt.betaStart ?? null,
          announcement: bt.announcement ?? null,
          flaggedGA: !!bt.flaggedGA,
        }
      : null,
    learn: le
      ? {
          firstSeen: le.firstSeen,
          lastSeen: le.lastSeen,
          beta: !!le.beta,
          products: le.products ?? [],
        }
      : null,
    learnCourse: learnCourseOf.has(code)
      ? (({ number, title, url, levels, roles, products }) => ({
          number,
          title,
          url,
          levels,
          roles,
          products,
        }))(learnCourseOf.get(code))
      : null,
    resources: tabs,
    flags: {
      studyGuide: has(/study guide$/i) || has(/Study Guide\b/),
      practiceAssessment: has(/Practice Assessment/i),
      examLabs: has(/^Exam Labs$|^Labs and Case Studies$/),
      measureUp: hasTag(text, "MeasureUpCard") || has(/^MeasureUp /),
      courseCard: has(/Study Guide Course$/),
      changesCard: has(/Study Guide Changes$/),
      youtubeCourse: has(/on YouTube$/),
      instructorLed: has(/Instructor-led/i),
    },
    guide: (() => {
      const g = guideInfo(code);
      const l = guideOf.get(code);
      if (g && l)
        g.learn = {
          firstSeen: l.firstSeen,
          lastChanged: l.lastChanged,
          updatedAt: l.updatedAt,
        };
      return g;
    })(),
    announcements: le?.announcements ?? [],
    missing: Object.entries(missing)
      .filter(([, list]) => Array.isArray(list) && list.includes(code))
      .map(([type]) => type),
    course: courseInfo(code),
    lab: page ? labInfo(code, page.area) : null,
    measureUp: mu.get(code) ?? [],
    playlist: video?.playlist
      ? `https://www.youtube.com/playlist?list=${video.playlist}`
      : null,
    savillVideos: savill
      .filter(
        (v) =>
          v.kind === "exam" && new RegExp(`\\b${code}\\b`, "i").test(v.title),
      )
      .slice(0, 6)
      .map((v) => ({
        title: v.title,
        url: `https://www.youtube.com/watch?v=${v.id}`,
        published: v.published?.slice(0, 10),
      })),
    badges: (() => {
      const ex = (fromCert?.exams ?? []).find((x) => x.code === code);
      const status = ex?.status ?? st?.text ?? null;
      const change = (() => {
        try {
          return guideChangeFor(code);
        } catch {
          return null;
        }
      })();
      const kind = change?.state?.kind;
      return examBadges({
        ...(status ? { status } : {}),
        ...(status === "RETIRING" && (ex?.retirementDate ?? rt?.retirementDate)
          ? { retires: ex?.retirementDate ?? rt?.retirementDate }
          : {}),
        ...(status === "RETIRING" &&
        (ex?.replacementCode ?? rt?.replacementCode)
          ? { replacement: ex?.replacementCode ?? rt?.replacementCode }
          : {}),
        ...(status === "BETA" && bt?.betaStart
          ? { betaStart: bt.betaStart }
          : {}),
        ...(kind === "upcoming" || kind === "recent"
          ? {
              guideChange: kind,
              ...(change?.state?.effective
                ? { guideChangeDate: change.state.effective }
                : {}),
              guideChangeHref: change?.href,
            }
          : {}),
      });
    })(),
    roadmap: roadmap.nextSteps?.[code] ?? null,
    replacement: overlay.replacements?.[code] ?? null,
    replaces: Object.entries(overlay.replacements ?? {})
      .filter(([, to]) => to === code)
      .map(([from]) => from),
  };
}

const COLS = poster.POSTER_COLUMNS.map((c) => ({
  id: c.id,
  name: c.name,
  group: c.group ?? null,
}));
const colOf = (c) => poster.posterColumn(c, overlay);
const rowOf = (c) => poster.posterRow(c, overlay);

const nodes = [];
for (const c of certs) {
  const col = colOf(c);
  const colIds = String(col).split("+");
  nodes.push({
    id: c.slug,
    kind: "cert",
    title: c.title,
    name: c.name,
    area: c.area,
    tier: c.tier,
    row: rowOf(c),
    col: colIds[0],
    cols: colIds,
    type: c.type === "specialty" && c.tier !== "specialty" ? c.tier : c.type,
    levels: c.levels,
    roles: c.roles,
    products: c.products,
    beta: !!c.beta,
    learnUrl: c.learnUrl,
    note: c.note,
    focus: c.focus ?? null,
    exams: c.exams.map((e) => e.code),
    earlierExams: (c.earlierExams ?? []).map((e) => e.code ?? e),
    retired: !!c.retired,
    retirementDate: c.retirementDate ?? null,
    prerequisites: (c.prerequisites ?? []).map((p) => ({
      code: p.code,
      certifications: p.certifications,
    })),
    prerequisiteCertifications: c.prerequisiteCertifications ?? [],
    requirement: c.requirement ?? null,
    qualifiesToward: c.qualifiesToward ?? [],
    replacedBy: c.replacedBy ?? [],
    replaces: c.replaces ?? [],
    partner: c.partner ?? [],
    schedule: slugRetire.has(c.slug)
      ? {
          date: slugRetire.get(c.slug).date,
          status: slugRetire.get(c.slug).status,
        }
      : null,
  });
  for (const e of c.exams) buildExam(e.code, [c.slug], c);
  for (const e of c.earlierExams ?? []) buildExam(e.code ?? e, [c.slug], c);
}

// exam pages no certification lists: their own nodes
const covered = new Set(Object.keys(examInfo));
for (const [code, page] of pages) {
  if (covered.has(code)) continue;
  buildExam(code, [], { area: page.area });
  const e = examInfo[code];
  const retiredPage = page.archived || e.status?.text === "RETIRED";
  nodes.push({
    id: `exam:${code}`,
    kind: "exam",
    title: `Exam ${code}: ${e.name ?? ""}`.trim(),
    name: e.name ?? code,
    area: page.area,
    tier: "associate",
    row: "associate",
    col:
      {
        azure: "azure-infrastructure",
        security: "security",
        power: "power",
        dynamics: "dynamics",
        microsoft365: "microsoft365",
        github: "github",
        aibusiness: "aibusiness",
        office: "office",
      }[page.area] ?? "azure-infrastructure",
    cols: [],
    type: "exam",
    levels: [],
    roles: [],
    products: e.learn?.products ?? [],
    beta: false,
    learnUrl: null,
    note: null,
    focus: null,
    about: e.description ?? "",
    exams: [code],
    earlierExams: [],
    retired: retiredPage,
    retirementDate: e.retirement?.date ?? null,
    prerequisites: [],
    prerequisiteCertifications: [],
    requirement: null,
    qualifiesToward: [],
    replacedBy: [],
    replaces: [],
    partner: [],
  });
  e.certs = [`exam:${code}`];
}
const certBySlug = new Map(certs.map((c) => [c.slug, c]));
const prereqSlugs = (c) => [
  ...new Set([
    ...(c.prerequisites ?? []).flatMap((p) => p.certifications ?? []),
    ...(c.prerequisiteCertifications ?? []),
  ]),
];
const RETIRED_FOCUS = {
  "azure-ai-engineer":
    "was for Azure AI engineers, on building, managing and deploying AI solutions with Azure AI, from requirements and design through deployment, integration and monitoring.",
  "azure-developer":
    "was for developers who take part in every phase of building Azure solutions, from requirements and design to deployment, security and monitoring, working with the Azure SDKs, data storage, APIs and container deployment.",
  "azure-security-engineer":
    "was for Azure security engineers, on implementing, managing and monitoring security for resources in Azure, multi-cloud and hybrid environments: managing the security posture, implementing threat protection and remediating vulnerabilities.",
  "m365-administrator-expert":
    "was for administrators who deploy and manage Microsoft 365, on tenant-level implementation and administration across cloud and hybrid environments, as the hub that ties the Microsoft 365 workloads together.",
  "power-platform-functional-consultant-associate":
    "was for functional consultants, on capturing requirements and configuring business solutions with Microsoft Power Platform: application enhancements, tailored user experiences and process automation.",
  "power-automate-rpa-developer-associate":
    "was for robotic process automation developers, on automating Windows, browser and terminal applications with Power Automate desktop flows and cloud flows, mixing UI, API and database automation.",
  "power-platform-solution-architect-expert":
    "was for solution architects, on designing and architecting end-to-end Microsoft Power Platform solutions and guiding design decisions across development, integration, infrastructure, security, licensing and change management.",
  "d365-functional-consultant-field-service":
    "was for Dynamics 365 Field Service functional consultants, on configuring Field Service so resources are scheduled and optimized to meet customer requirements, and on managing work orders, customer assets and the Field Service mobile app for frontline workers.",
  "d365-customer-experience-analyst-associate":
    "was for people configuring Dynamics 365 customer experience apps, on streamlining sales with Dynamics 365 Sales, its AI-driven features and Customer Insights - Journeys.",
};
for (const n of nodes) {
  const c = certBySlug.get(n.id);
  if (!c) continue;
  const subject = n.exams.length > 1 ? n.name : n.exams.join(", ");
  n.about = c.focus ? `${subject} is ${c.focus}.` : "";
  if (DESCRIPTIONS[n.id]) n.description = DESCRIPTIONS[n.id];
  if (CROSS_CUTTING[n.id]) n.cross = { text: CROSS_CUTTING[n.id] };
  // A retired certification has no "is about" sentence (the focus text only exists for live ones), so say what the
  // hub knows: when it retired and what took its place.
  if (!n.about && c.retired) {
    const when = c.retirementDate
      ? new Date(c.retirementDate + "T00:00:00Z").toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        })
      : null;
    const next = (c.replacedBy ?? [])
      .map((s) => certBySlug.get(s))
      .filter(Boolean)
      .map(
        (p) =>
          `${p.name.replace(/^Microsoft Certified: /, "")} (${p.exams.map((e) => e.code).join(", ")})`,
      );
    const was = RETIRED_FOCUS[n.id] ? `${subject} ${RETIRED_FOCUS[n.id]} ` : "";
    n.about =
      was +
      `${was ? "It" : subject} ${when ? `was retired on ${when}` : "is retired"}.` +
      (next.length
        ? ` The certification that took its place is ${next.join(" and ")}.`
        : " No replacement is recorded.");
  }
  const list = prereqSlugs(c)
    .map((s) => certBySlug.get(s))
    .filter(Boolean)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      codes: p.exams.map((e) => e.code),
      retired: !!p.retired,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  n.prereqList = list;
  n.prereqRule = list.length
    ? prerequisiteNote(
        list.length,
        (c.prerequisiteCertifications ?? []).length > 0,
      )
    : "";
  n.badges = n.exams.flatMap((code) =>
    (examInfo[code]?.badges ?? []).map((b) => ({ code, ...b })),
  );
}
const nodeOfExam = new Map();
for (const n of nodes)
  for (const code of [...n.exams, ...n.earlierExams])
    if (!nodeOfExam.has(code) || n.kind === "cert") nodeOfExam.set(code, n.id);
const nodeIds = new Set(nodes.map((n) => n.id));

// ── edges ────────────────────────────────────────────────────────────────────────────────────
const edgeMap = new Map();
function addEdge(from, to, type, extra = {}) {
  if (!from || !to || from === to || !nodeIds.has(from) || !nodeIds.has(to))
    return;
  const key = `${type}|${from}|${to}`;
  const prev = edgeMap.get(key);
  if (prev) {
    if (extra.summary && !prev.summaries.includes(extra.summary))
      prev.summaries.push(extra.summary);
    if (extra.label && !prev.labels.includes(extra.label))
      prev.labels.push(extra.label);
    if (extra.weight) prev.weight = Math.max(prev.weight ?? 0, extra.weight);
    return;
  }
  edgeMap.set(key, {
    from,
    to,
    type,
    labels: extra.label ? [extra.label] : [],
    summaries: extra.summary ? [extra.summary] : [],
    weight: extra.weight ?? null,
    via: extra.via ?? null,
  });
}
for (const c of certs) {
  for (const p of c.prerequisites ?? [])
    for (const s of p.certifications ?? [])
      addEdge(s, c.slug, "prereq", {
        label: "Requires an active certification",
        via: p.code,
      });
  for (const s of c.prerequisiteCertifications ?? [])
    addEdge(s, c.slug, "prereq", { label: "Earned by collecting it" });
  for (const s of c.replacedBy ?? [])
    addEdge(c.slug, s, "replace", { label: "Replaced by" });
}
for (const [from, to] of Object.entries(overlay.replacements ?? {}))
  addEdge(nodeOfExam.get(from), nodeOfExam.get(to), "replace", {
    label: `${from} is replaced by ${to}`,
    via: from,
  });
const stepsByCert = poster.certNextSteps(certs, roadmap.nextSteps ?? {});
for (const [slug, groups] of Object.entries(stepsByCert)) {
  for (const g of groups)
    for (const to of g.slugs ?? [])
      addEdge(slug, to, g.direct ? "next" : "later", {
        label: g.label,
        summary: g.summary,
      });
}

// Topic overlap: the Learn pages that two Study Guide Courses both pick
const pickSets = new Map();
for (const [code, e] of Object.entries(examInfo))
  if (e.course?.paths?.length) pickSets.set(code, new Set(e.course.paths));
const codes = [...pickSets.keys()];
const overlaps = [];
for (let i = 0; i < codes.length; i++)
  for (let k = i + 1; k < codes.length; k++) {
    const a = pickSets.get(codes[i]);
    const b = pickSets.get(codes[k]);
    let shared = 0;
    for (const u of b) if (a.has(u)) shared++;
    if (shared < 6) continue;
    const jac = shared / (a.size + b.size - shared);
    overlaps.push({
      a: codes[i],
      b: codes[k],
      shared,
      jac: Math.round(jac * 100) / 100,
    });
  }
for (const o of overlaps) {
  const na = nodeOfExam.get(o.a);
  const nb = nodeOfExam.get(o.b);
  if (na && nb && na !== nb)
    addEdge(na, nb, "topic", {
      label: `${o.a} and ${o.b} pick ${o.shared} of the same Learn pages`,
      weight: o.shared,
      via: `${o.a}/${o.b}`,
    });
}
for (const e of Object.values(examInfo)) delete e.course?.paths; // only needed for the overlap

const certMap = new Map(
  nodes.map((n) => [
    n.id,
    {
      slug: n.id,
      name: n.name,
      tier: n.tier,
      exams: n.exams,
      column: n.col,
      columns: n.cols?.length ? n.cols : [n.col],
    },
  ]),
);
const columnName = (id) => COLS.find((c) => c.id === id)?.name ?? id;
for (const e of edgeMap.values()) {
  if (e.type !== "next" && e.type !== "later") continue;
  const lf = levelOf(certMap, e.from);
  const lt = levelOf(certMap, e.to);
  const relation = lt > lf ? "up" : lt === lf ? "same" : "other";
  e.context = stepContext({
    relation,
    direct: e.type === "next",
    from: e.from,
    to: e.to,
    certs: certMap,
    columnName,
  });
}
// ── relations: one hand-edited relationship for each pair of tiles ──────────────────────────
// relations.json is the source of truth for the step lines between tiles. Each entry is ONE relationship between
// two tiles, with its own text:
//   tier "direct"  = recommended by default (AZ-104 to AZ-305, AZ-104 to SC-500)
//   tier "related" = recommended too, but only to someone interested in that path (AZ-104 to AZ-700: networking);
//                    "interest" names that path.
// The file is seeded once from the roadmap data (one line per pair, today's generated sentence as the text) and is
// never overwritten afterwards, so hand edits stay. `node build-model.mjs --reseed` writes it again (the old file is
// kept as relations.before-reseed.json).
const RELATIONS_PATH = path.join(HERE, "relations.json");

const nodeById = new Map(nodes.map((n) => [n.id, n]));
const rowOrder = poster.POSTER_ROWS.map((r) => r.id);
const tierRowOf = (id) => rowOrder.indexOf(nodeById.get(id)?.row);
const nameOf = (id) => {
  const n = nodeById.get(id);
  return n?.exams?.length ? n.exams.join("/") : (n?.name ?? id);
};
const pairKey = (a, b) => [a, b].sort().join("|");
const generatedSteps = [...edgeMap.values()].filter(
  (e) => e.type === "next" || e.type === "later",
);
function seedRelations() {
  const byPair = new Map();
  for (const e of generatedSteps) {
    const k = pairKey(e.from, e.to);
    if (!byPair.has(k)) byPair.set(k, []);
    byPair.get(k).push(e);
  }
  const out = [];
  for (const list of byPair.values()) {
    let pick = list[0];
    let review = null;
    if (list.length > 1) {
      review =
        "the roadmap data linked these two both ways; the direction was chosen by tier, or at the same level the related one";
      const [a, b] = list;
      if (tierRowOf(a.from) !== tierRowOf(b.from))
        pick = tierRowOf(a.from) < tierRowOf(b.from) ? a : b;
      else if (a.type !== b.type)
        pick = a.type === "later" ? a : b; // same level: the related direction (a reverse "next" between peers is a roadmap quirk)
      else pick = nameOf(a.from) < nameOf(b.from) ? a : b;
    } else if (tierRowOf(pick.from) > tierRowOf(pick.to))
      review = "the roadmap data only links these downwards";
    const text = [pick.context, (pick.summaries[0] ?? "").replace(/:\s*$/, ".")]
      .filter(Boolean)
      .join(" ");
    out.push({
      pair: `${nameOf(pick.from)} → ${nameOf(pick.to)}`,
      from: pick.from,
      to: pick.to,
      tier: pick.type === "next" ? "direct" : "related",
      interest: "",
      text,
      ...(review ? { review } : {}),
    });
  }
  out.sort(
    (a, b) =>
      tierRowOf(a.from) - tierRowOf(b.from) ||
      nameOf(a.from).localeCompare(nameOf(b.from)) ||
      (a.tier === b.tier ? 0 : a.tier === "direct" ? -1 : 1) ||
      nameOf(a.to).localeCompare(nameOf(b.to)),
  );
  return out;
}
let relations;
let fileAreas = {};
let fileRules = {};
if (!fs.existsSync(RELATIONS_PATH) || process.argv.includes("--reseed")) {
  if (fs.existsSync(RELATIONS_PATH))
    fs.copyFileSync(
      RELATIONS_PATH,
      path.join(HERE, "relations.before-reseed.json"),
    );
  relations = seedRelations();
  if (fs.existsSync(path.join(HERE, "relations.before-reseed.json"))) {
    try {
      const old = JSON.parse(
        fs.readFileSync(
          path.join(HERE, "relations.before-reseed.json"),
          "utf8",
        ),
      );
      fileAreas = old.areas ?? {};
      fileRules = old.rules ?? {};
    } catch {}
  }
  fs.writeFileSync(
    RELATIONS_PATH,
    JSON.stringify(
      {
        _readme:
          "One relationship per pair of tiles, hand-edited. tier: direct = recommended by default, related = also recommended to someone interested in the path named in interest. text is shown on the line and in the panel. from/to are certification slugs; pair is only a label for reading. Delete review once checked. rank orders the direct steps of a tile (1 first). after (exam codes) says what is recommended first: the connection stays, it is just not recommended before those exams; caution is soft or strong. areas gives a whole solution area a gateway exam: every connection into that area from outside it (or from Fundamentals) gets after = the gateway automatically, strong for the tiers in strongFor.",
        rules: fileRules,
        areas: fileAreas,
        relations,
      },
      null,
      2,
    ) + "\n",
  );
  console.log("seeded relations.json:", relations.length, "relationships");
} else {
  const file = JSON.parse(fs.readFileSync(RELATIONS_PATH, "utf8"));
  relations = file.relations ?? [];
  fileAreas = file.areas ?? {};
  fileRules = file.rules ?? {};
}
for (const [k, e] of [...edgeMap])
  if (e.type === "next" || e.type === "later") edgeMap.delete(k);
const seenPairs = new Map();
const resolveTile = (x) => (nodeIds.has(x) ? x : (nodeOfExam.get(x) ?? null));
const gateways = new Map(); // column id -> { tile, exceptions, strongFor, text }
for (const [col, cfg] of Object.entries(fileAreas ?? {})) {
  const tile = resolveTile(cfg.gateway);
  if (!tile) {
    console.warn("relations.json areas: unknown gateway", col, cfg.gateway);
    continue;
  }
  gateways.set(col, {
    tile,
    exceptions: new Set(
      (cfg.exceptions ?? []).map(resolveTile).filter(Boolean),
    ),
    strongFor: new Set(cfg.strongFor ?? []),
    text: cfg.text ?? "",
  });
  nodeById.get(tile).core = { area: col, text: cfg.text ?? "" };
}
for (const r of relations) {
  if (!nodeIds.has(r.from) || !nodeIds.has(r.to) || r.from === r.to) {
    console.warn(
      "relations.json: unknown or identical tiles",
      r.pair ?? `${r.from} > ${r.to}`,
    );
    continue;
  }
  if (r.tier !== "direct" && r.tier !== "related") {
    console.warn("relations.json: tier must be direct or related:", r.pair);
    continue;
  }
  // Retired exams are dead: no relationship touches them (only the replacement lines, which are not in this file).
  if (nodeById.get(r.from).retired || nodeById.get(r.to).retired) {
    console.warn(
      "relations.json: skipped, touches a retired tile:",
      r.pair ?? `${r.from} > ${r.to}`,
    );
    continue;
  }
  const k = pairKey(r.from, r.to);
  if (seenPairs.has(k)) {
    console.warn(
      "relations.json: two relationships for one pair:",
      r.pair,
      "and",
      seenPairs.get(k),
    );
    continue;
  }
  seenPairs.set(k, r.pair ?? k);
  // What is recommended first. An explicit "after" on the relationship wins ([] switches it off); otherwise the gateway of the
  // target's area applies when the connection comes from Fundamentals or from outside that area, unless the source is itself
  // one of the target's prerequisites (GH-300 for AZ-401) or the gateway.
  const toNode = nodeById.get(r.to),
    fromNode = nodeById.get(r.from);
  let after = Array.isArray(r.after)
    ? r.after.map(resolveTile).filter(Boolean)
    : null;
  let caution = r.caution ?? null;
  let afterAny = false;
  // Expert exams: the certification is not earned without its prerequisite certification, so taking the exam first is firmly
  // advised against (rules.expert). Not when the source is itself one of the prerequisites, or already needs one of them
  // (a holder of AZ-305 holds AZ-104, so AZ-305 to AZ-401 needs no advice).
  if (
    after === null &&
    (toNode.row === "expert" || /\bExpert\b/.test(toNode.name)) &&
    fileRules.expert
  ) {
    const targetCert = certBySlug.get(toNode.id);
    const pre = targetCert
      ? prereqSlugs(targetCert).filter((s) => nodeIds.has(s))
      : [];
    const srcCert = certBySlug.get(fromNode.id);
    const srcPre = srcCert ? prereqSlugs(srcCert) : [];
    if (
      pre.length &&
      !pre.includes(r.from) &&
      !srcPre.some((s) => pre.includes(s))
    ) {
      after = pre;
      afterAny = !targetCert.prerequisitesAll;
      caution = "firm";
    }
  }
  if (after === null) {
    const gw = gateways.get(toNode.col);
    const fromOutside =
      fromNode.row === "fundamentals" ||
      !(fromNode.cols ?? [fromNode.col]).includes(toNode.col);
    if (
      gw &&
      toNode.id !== gw.tile &&
      !gw.exceptions.has(toNode.id) &&
      toNode.row !== "fundamentals" &&
      r.from !== gw.tile &&
      fromOutside &&
      !edgeMap.has(`prereq|${r.from}|${r.to}`)
    ) {
      after = [gw.tile];
      caution = "soft";
    } else after = [];
  }
  // A retiring exam stays connectable, for someone who wants it against all advice, but is never recommended. That replaces
  // every other advice on the connection.
  const retiringTo = (() => {
    if (toNode.retired) return null;
    for (const code of toNode.exams) {
      const rt = examInfo[code]?.retirement;
      if (rt?.date)
        return { date: rt.date, replacement: rt.replacement ?? null };
    }
    return null;
  })();
  if (retiringTo) {
    after = [];
    afterAny = false;
    caution = "retiring";
  }
  if (after.length && !caution) caution = "soft";
  edgeMap.set(`${r.tier}|${r.from}|${r.to}`, {
    from: r.from,
    to: r.to,
    type: r.tier === "direct" ? "next" : "later",
    labels: [],
    summaries: [],
    weight: null,
    via: null,
    context: r.text ?? "",
    interest: r.interest ?? "",
    mutual: !!r.mutual,
    review: r.review ?? null,
    rank: r.rank ?? null,
    after,
    afterAny,
    caution: after.length || retiringTo ? caution : null,
    retiring: retiringTo,
    advice: r.advice ?? null,
  });
}
const unlisted = [
  ...new Set(generatedSteps.map((e) => pairKey(e.from, e.to))),
].filter((k) => !seenPairs.has(k));
if (unlisted.length)
  console.log(
    `${unlisted.length} pairs in the roadmap data are not in relations.json (not drawn):`,
    unlisted
      .slice(0, 8)
      .map((k) => k.split("|").map(nameOf).join(" / "))
      .join("; "),
  );
const edges = [...edgeMap.values()];
// ── Product pills: the names from products.json that an exam's latest local study guide mentions.
// Exact, case-sensitive, whole words, longest name first (each match is cut out so a shorter name
// does not match inside it). Capitalised names the vocabulary does not know go to products-unmatched.txt.
{
  const vocab = JSON.parse(
    fs.readFileSync(path.join(HERE, "products.json"), "utf8"),
  );
  const MID_ONLY = new Set(["Access", "Word"]); // ordinary words when they start a line
  const terms = [];
  for (const [group, list] of [
    ["products", vocab.products],
    ["technologies", vocab.technologies],
  ])
    for (const p of list)
      for (const term of [p.name, ...(p.aliases ?? [])])
        terms.push({
          group,
          name: p.name,
          term,
          only: p.only ?? null,
          except: p.except ?? null,
        });
  terms.sort((a, b) => b.term.length - a.term.length);
  const esc = (s) => s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
  for (const x of terms)
    x.re = new RegExp(
      "(?<![A-Za-z0-9])" + esc(x.term) + "(?![A-Za-z0-9])",
      "g",
    );
  const ignore = new Set(vocab.ignore ?? []);
  const guideLines = (code) => {
    const h = readJson("src/data_files/study-guide-history/" + code + ".json");
    return h?.versions?.length ? h.versions[h.versions.length - 1].lines : null;
  };
  // words that start a line in the guides (verbs, fillers) are not names
  const lead = new Map();
  const guides = new Map();
  for (const n of nodes)
    for (const code of n.exams ?? []) {
      if (guides.has(code)) continue;
      const ls = guideLines(code);
      guides.set(code, ls);
      for (const raw of ls ?? []) {
        const w = raw
          .replace(/^(- |#+ )/, "")
          .split(/\s+/)[0]
          ?.replace(/[,.:;()]+$/, "");
        if (w) lead.set(w, (lead.get(w) ?? 0) + 1);
      }
    }
  const stop = new Set(
    [...lead]
      .filter(([w, c]) => c >= 3 && /^[A-Z][a-z]+$/.test(w))
      .map(([w]) => w),
  );
  for (const w of [
    "Skills",
    "Audience",
    "As",
    "You",
    "Your",
    "In",
    "For",
    "The",
    "A",
    "An",
    "This",
    "These",
    "If",
    "When",
    "Each",
    "Some",
    "Other",
    "Microsoft Certification",
  ])
    stop.add(w);
  for (const k of [
    "Microsoft",
    "Azure",
    "Power",
    "Dynamics",
    "GitHub",
    "Copilot",
    "Defender",
    "Fabric",
    "Purview",
    "Entra",
    "Intune",
    "Windows",
    "Teams",
    "Exchange",
    "SharePoint",
    "Word",
    "Excel",
    "PowerPoint",
    "Outlook",
    "Access",
    "OneNote",
    "OneDrive",
    "Project",
    "Visio",
    "Security",
    "Cloud",
    "Data",
    "Network",
    "Identity",
    "Docker",
    "Python",
    "Linux",
    "Kubernetes",
    "Git",
    "Spark",
  ])
    stop.delete(k);
  const CAP = /^[A-Z0-9][A-Za-z0-9.+#&'-]*$/;
  const CONN = new Set(["for", "of", "in", "and", "to", "on", "by", "with"]);
  const clean = (w) => w.replace(/[,.:;()]+$/, "").replace(/^[(]+/, "");
  const PREFIX =
    /^(Azure|Microsoft|GitHub|Dynamics|Power|Windows|Copilot|Defender|Purview|Entra|Intune|Fabric|Teams|SharePoint|Visual Studio|Hyper|Dataverse|Foundry|Viva|Exchange|OneDrive|Sentinel|Kusto)/;
  const perExam = new Map();
  const unmatched = new Map(); // phrase -> Set(exam codes)
  const unmatchedCounts = new Map();
  const broad = new Map(); // capitalised phrases without a family prefix or acronym: phrase -> Set(exam codes)
  for (const [code, ls] of guides) {
    if (!ls) {
      perExam.set(code, null);
      continue;
    }
    const found = { products: new Map(), technologies: new Map() };
    const rest = [];
    for (const raw of ls) {
      let line = raw.replace(/^(- |#+ )/, "");
      for (const x of terms) {
        if (
          (x.only && !x.only.some((p) => code.startsWith(p))) ||
          (x.except && x.except.some((p) => code.startsWith(p)))
        )
          continue;
        line = line.replace(x.re, (m, off) => {
          if (MID_ONLY.has(x.term) && off === 0) return m;
          found[x.group].set(x.name, (found[x.group].get(x.name) ?? 0) + 1);
          return " ¶ ";
        });
      }
      rest.push(line);
    }
    // The Microsoft Office Specialist guides name the app only in passing ("Import Word document
    // outlines" in the PowerPoint guide), so products.json lists the app each exam is about instead.
    const own = vocab.examProducts?.[code];
    if (own) {
      const skills = ls.filter((l) => l.startsWith("- ")).length;
      found.products = new Map(own.map((name) => [name, skills]));
    }
    perExam.set(code, found);
    for (const line of rest) {
      const words = line
        .replace(/\([0-9–-]+%\)/g, "")
        .split(/\s+/)
        .map(clean)
        .filter(Boolean);
      for (let i = 0; i < words.length; i++) {
        if (!CAP.test(words[i]) || (i === 0 && stop.has(words[i]))) continue;
        let j = i;
        while (j + 1 < words.length && j - i < 6) {
          if (CAP.test(words[j + 1])) j++;
          else if (
            CONN.has(words[j + 1]) &&
            j + 2 < words.length &&
            CAP.test(words[j + 2]) &&
            j + 2 - i < 7
          )
            j += 2;
          else break;
        }
        const p = words.slice(i, j + 1).join(" ");
        i = j;
        if (p.includes("¶") || ignore.has(p) || stop.has(p)) continue;
        if (!PREFIX.test(p) && !/\b[A-Z]{2,}\b/.test(p)) {
          if (!broad.has(p)) broad.set(p, new Set());
          broad.get(p).add(code);
          continue;
        }
        if (!unmatched.has(p)) unmatched.set(p, new Set());
        unmatched.get(p).add(code);
      }
    }
  }
  const pills = (codes, group) => {
    const sum = new Map();
    for (const c of codes)
      for (const [name, n] of perExam.get(c)?.[group] ?? [])
        sum.set(name, (sum.get(name) ?? 0) + n);
    return [...sum]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, n]) => ({ name, n }));
  };
  let withPills = 0;
  for (const n of nodes) {
    const codes = (n.exams ?? []).filter((c) => perExam.get(c));
    n.productPills = codes.length
      ? {
          products: pills(codes, "products"),
          technologies: pills(codes, "technologies"),
          guides: codes,
        }
      : null;
    if (n.productPills) withPills++;
  }
  const lines = [...unmatched]
    .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))
    .map(([p, s]) => p + "\t" + [...s].sort().join(","));
  fs.writeFileSync(
    path.join(OUT, "products-unmatched-broad.txt"),
    [...broad]
      .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))
      .map(([p, s]) => p + "\t" + [...s].sort().join(","))
      .join("\n") + "\n",
  );
  fs.writeFileSync(
    path.join(OUT, "products-unmatched.txt"),
    lines.join("\n") + "\n",
  );
  console.log(
    "product pills: " +
      withPills +
      " of " +
      nodes.length +
      " tiles have a local guide; " +
      lines.length +
      " unmatched names in products-unmatched.txt",
  );
}
const model = {
  generatedAt: new Date().toISOString(),
  tiers: TIER_ORDER ?? poster.TIERS.map((t) => t.id),
  rows: poster.POSTER_ROWS.map((r) => ({
    id: r.id,
    name: r.name,
    tagline: r.tagline,
  })),
  columns: COLS,
  statusNames: examStatusNames,
  partnerPages: partnerAreas,
  nodes,
  exams: examInfo,
  edges,
  rules: fileRules,
};
fs.writeFileSync(path.join(OUT, "model.json"), JSON.stringify(model));
const byType = {};
for (const e of edges) byType[e.type] = (byType[e.type] ?? 0) + 1;
console.log(
  `nodes ${nodes.length} (${nodes.filter((n) => n.kind === "exam").length} exam-only), exams ${Object.keys(examInfo).length}, edges ${edges.length}`,
  byType,
);
console.log("size", Math.round(JSON.stringify(model).length / 1024), "KB");
console.log(
  "rows",
  model.rows.map((r) => r.id).join(","),
  "| columns",
  COLS.map((c) => c.id).join(","),
);
