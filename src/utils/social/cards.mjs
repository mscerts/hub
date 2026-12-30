import { createHash } from "node:crypto";
import { visibleExamStatuses } from "../../data_files/exam-status.mjs";
import { examCodeOfEntry, changePath } from "../guide-changes/codes.mjs";
import { tagName } from "../news-tag.mjs";
import { isUpcomingVoucher } from "../voucher-upcoming.mjs";

const azure = ["azure", "#0078D4", "#62bcff"];
const power = ["power-platform/power-platform", "#742774", "#d4a6ff"];
const dynamics = ["dynamics-365/dynamics-365", "#304cbc", "#96afff"];
const fabric = ["fabric/fabric", "#008575", "#50e6ba"];
const office = ["microsoft-365/microsoft-365", "#5059C9", "#b2baff"];
const families = {
  AZ: azure,
  DP: azure,
  AI: ["other/foundry", "#0078D4", "#62bcff"],
  AB: ["copilot/copilot", "#8661C5", "#d5acff"],
  PL: power,
  MB: dynamics,
  SC: ["security/defender", "#008575", "#54dfdd"],
  GH: ["github", "#6E7681", "#cdd7ee"],
  MD: office,
  MS: ["microsoft-365/teams", ...office.slice(1)],
  MO: ["microsoft-365/word", "#185ABD", "#80bcff"],
};
const products = {
  "PL-300": ["power-platform/power-bi", "#DCAC05", "#ffdf76"],
  "DP-600": fabric,
  "DP-700": fabric,
  "AB-210": dynamics,
  "AB-250": dynamics,
  "AB-330": dynamics,
  "AB-400": power,
  "AB-620": ["power-platform/copilot-studio", ...power.slice(1)],
  "AB-650": office,
  "AB-900": ["copilot/copilot-365", ...office.slice(1)],
  "MO-210": ["microsoft-365/excel", "#107C41", "#60e4a0"],
  "MO-310": ["microsoft-365/powerpoint", "#D83B01", "#ffab88"],
};
for (const code of ["MO-211", "MO-220", "MO-230", "MO-240"])
  products[code] = products["MO-210"];
const news = ["ph:newspaper", "#F7630C", "#ffb57f"];
const voucher = ["ph:ticket", "#107C41", "#50e6ba"];
const allExams = ["Browse exams", "/certs/"];
const allOffers = ["All vouchers", "/certs/vouchers/"];
const allNews = ["News", "/news/"];

// Build the same inventory for the HTML and static image routes. No button
// can point to a draft, a guessed resource or a predecessor's lab page.
export function cardsFor({ docs, archive, blog }, now = new Date()) {
  const cards = new Map();
  const statuses = visibleExamStatuses(now);
  function add(path, title, label, design, links, options = {}) {
    const [icon, color, ink] = design;
    const card = { path, title, label, icon, color, ink, links, ...options };
    const hash = createHash("sha256")
      .update(JSON.stringify(card))
      .digest("hex")
      .slice(0, 12);
    card.slug = `${path.slice(1, -1).replaceAll("/", "-") || "home"}-${hash}`;
    cards.set(path, card);
  }
  const hub = ["hub", ...azure.slice(1)];
  add("/", "Microsoft Certification Hub", "MSFTHub", hub, [
    allExams,
    allOffers,
    allNews,
  ]);
  add(
    "/certs/",
    "Microsoft Exam Study Materials",
    "Exam collection",
    ["ph:books", ...azure.slice(1)],
    [allExams, allOffers, allNews],
  );
  add(
    "/certs/archive/",
    "Certification Archive",
    "Historical content",
    ["ph:archive", "#737373", "#cdd7ee"],
    [["Archive", "/certs/archive/"], allExams],
  );
  add(
    "/certs/mega-diagram/",
    "Mega Diagram",
    "MSFTHub",
    ["ph:graph", ...azure.slice(1)],
    [["View page", "/certs/mega-diagram/"], allExams],
  );
  add(
    "/contact/",
    "Contact Us",
    "MSFTHub",
    ["ph:envelope", ...azure.slice(1)],
    [["Contact", "/contact/"], allExams],
  );
  add(
    "/privacy/",
    "Privacy Policy",
    "MSFTHub",
    ["ph:shield-check", ...azure.slice(1)],
    [
      ["Privacy policy", "/privacy/"],
      ["Home", "/"],
    ],
  );
  add("/news/", "Microsoft Certification News", "MSFTHub", news, [
    allNews,
    ["Subscribe via RSS", "/news/rss"],
  ]);
  for (const { id, data } of blog) {
    const path = `/news/${id}/`;
    add(path, data.title, "Hub news", news, [["Read article", path], allNews], {
      published: data.pubDate.toISOString(),
      modified: (data.updatedDate ?? data.pubDate).toISOString(),
    });
    for (const tag of data.tags ?? []) {
      const url = `/news/tag/${tag.toLowerCase()}/`;
      add(
        url,
        `${tagName(tag)} news`,
        "News topic",
        news,
        [["View topic", url], allNews],
      );
    }
  }
  const ids = new Set(docs.map((d) => d.id));
  for (const { id, data } of docs) {
    const path = `/certs/${id}/`;
    const code = examCodeOfEntry(id);
    if (code) {
      const [area, slug] = id.split("/");
      const status = statuses[area]?.[code]?.text;
      const design = products[code] ?? families[code.split("-")[0]] ?? hub;
      const colors =
        status === "BETA"
          ? [design[0], "#E3A008", "#ffca66"]
          : status === "RETIRING"
            ? [design[0], "#D13438", "#ff958e"]
            : design;
      const pages = [["Study materials", path, "Study Materials"]];
      if (ids.has(`labs/${id}`))
        pages.push([
          "Labs",
          `/certs/labs/${id}/`,
          code === "SC-100" ? "Labs and Case Studies" : "Hands-on Labs",
        ]);
      if (ids.has(`courses/${slug}`))
        pages.push(["Course", `/certs/courses/${slug}/`, "Study Guide Course"]);
      if (ids.has(`studyguides/${slug}`))
        pages.push([
          "Study guide",
          `/certs/studyguides/${slug}/`,
          "Study Guide (Unofficial)",
        ]);
      // a potential exam has no study guide, so no page of its changes
      if (status !== "POTENTIAL")
        pages.push(["Guide changes", changePath(code), "Study Guide Changes"]);
      for (const page of pages) {
        const [, url, section] = page;
        const name = data.examName;
        const label = [status, section].filter(Boolean).join(" / ");
        const links = [page, ...pages.filter((p) => p !== page)]
          .slice(0, 3)
          .map(([label, url]) => [label, url]);
        add(
          url,
          name ? `${code}: ${name} ${section}` : `${code} ${section}`,
          label,
          colors,
          links,
          { headline: code, subtitle: name || section, status },
        );
      }
    } else if (id === "vouchers" || id.startsWith("vouchers/")) {
      // The last day has passed, but the page still describes the offer.
      const over =
        Boolean(data.voucherCategory && data.voucherEnds) &&
        data.voucherEnds.toISOString().slice(0, 10) <
          now.toISOString().slice(0, 10);
      const inactive = id !== "vouchers" && (!data.voucherCategory || over);
      const upcoming = isUpcomingVoucher(data.voucherStarts, now);
      const status = inactive ? "Inactive" : upcoming ? "Upcoming" : "";
      const discount =
        !inactive && ["50%", "100%"].includes(data.voucherCategory)
          ? `${data.voucherCategory} off`
          : "";
      add(
        path,
        data.title,
        [status, "Exam vouchers"].filter(Boolean).join(" / "),
        voucher,
        id === "vouchers"
          ? [allOffers, allExams]
          : [["Offer details", path], allOffers],
        {
          headline: discount,
          subtitle: data.title,
          status,
          ...(over && { over }),
        },
      );
    } else if (
      id === "labs/labcollection" ||
      !/^(courses|labs|studyguides)\//.test(id)
    ) {
      add(
        path,
        data.title,
        id === "labs" ? "Hands-on practice" : "MSFTHub",
        ["ph:book-open", ...azure.slice(1)],
        [["View page", path], allExams],
      );
    }
  }
  for (const { id, data } of archive) {
    const path = `/certs/archive/${id}/`;
    const offer = id.startsWith("vouchers/");
    add(
      path,
      data.title,
      offer ? "Expired offer" : "Archive",
      [offer ? "ph:ticket" : "ph:archive", "#737373", "#cdd7ee"],
      [["View archive", path], offer ? allOffers : allExams],
      { status: offer ? "Expired offer" : "Archived" },
    );
  }
  return cards;
}

export function discordPreview(card, description, image, site) {
  const content = `## ${card.title}\n${description}`.replace(
    /([\\*`~|[\]<>])/g,
    "\\$1",
  );
  const json = JSON.stringify({
    component: {
      type: 17,
      accent_color: parseInt(card.color.slice(1), 16),
      components: [
        { type: 10, content },
        {
          type: 12,
          items: [{ media: { url: image }, description: card.title }],
        },
        {
          type: 1,
          components: card.links.map(([label, path]) => ({
            type: 2,
            style: 5,
            label,
            url: new URL(path, site).href,
          })),
        },
      ],
    },
  }).replaceAll("<", "\\u003c");
  if (Buffer.byteLength(json) > 3000)
    throw new Error(`Discord preview exceeds 3000 bytes: ${card.path}`);
  return json;
}
