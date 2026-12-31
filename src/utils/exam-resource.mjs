const providers = new Map(
  Object.entries({
    "learn.microsoft.com": "Microsoft Learn",
    "aiskillsnavigator.microsoft.com": "AI Skills Navigator",
    "esi.microsoft.com": "Microsoft ESI",
    "azure.microsoft.com": "Azure",
    "developer.microsoft.com": "Microsoft 365",
    "techcommunity.microsoft.com": "Microsoft Tech Community",
    "support.microsoft.com": "Microsoft Support",
    "microsoft.github.io": "Microsoft GitHub",
    "microsoftpressstore.com": "Microsoft Press",
    "amzn.to": "Amazon",
    "measureup.com": "MeasureUp",
    "certiace.com": "CertiAce",
    "whizlabs.com": "Whizlabs",
    "savemycert.com": "SaveMyCert",
    "cramhq.com": "CramHQ",
    "gmetrix.com": "GMetrix",
    "youtube.com": "YouTube",
    "youtu.be": "YouTube",
    "github.com": "GitHub",
    "trk.udemy.com": "Udemy",
    "udemy.com": "Udemy",
    "edx.org": "edX",
    "linkedin.com": "LinkedIn Learning",
    "pluralsight.com": "Pluralsight",
    "coursera.org": "Coursera",
    "cbtnuggets.com": "CBT Nuggets",
    "kodekloud.com": "KodeKloud",
    "cloudguides.com": "Cloudguides",
    "certiport.pearsonvue.com": "Certiport",
    "aguidetocloud.com": "A Guide to Cloud",
    "azurecitadel.com": "Azure Citadel",
    "exampro.co": "ExamPro",
    "fabricforge.ai": "Fabric Forge",
    "kc7cyber.com": "KC7",
    "learn.cloudlee.io": "Cloudlee",
    "learnintune.net": "Learn Intune",
    "modelcontextprotocol.io": "Model Context Protocol",
    "netacad.com": "Cisco Networking Academy",
  }),
);

/**
 * What the material of another website costs, as the site itself says (opened on December 29, 2026). A website that is
 * not here is "Check provider": nobody has looked, or it has free and paid material, and then the free card says so
 * itself (`data-resource-access`).
 */
const costs = new Map(
  Object.entries({
    "youtube.com": "Free",
    "youtu.be": "Free",
    "github.com": "Free",
    "az-204.vercel.app": "Free",
    "azurecitadel.com": "Free",
    "kc7cyber.com": "Free",
    "learnintune.net": "Free",
    "modelcontextprotocol.io": "Free",
    "aguidetocloud.com": "Paid,Free preview",
    "certiace.com": "Paid,Free preview",
    "exampro.co": "Paid,Free preview",
    "fabricforge.ai": "Paid,Free trial",
  }),
);

/** Everything on Microsoft Learn except its training, its credentials and its videos is documentation. */
const isDocumentation = (host, path) =>
  host === "support.microsoft.com" ||
  host === "docs.github.com" ||
  (host === "learn.microsoft.com" &&
    !/^\/(training|credentials|shows|events|collections)(\/|$)/.test(path));

/**
 * What a resource is when the tab does not say it: the first name whose words are in the title, or whose address fits.
 * A resource of the Misc tab that no line fits says "Misc"; a test names it, so that a line or the card's own
 * `data-resource-format` can say what it is.
 */
const kinds = [
  ["Study guide", /study guide(?! course)/i],
  ["Applied Skills", (_title, _host, path) => /\/applied-skills\//.test(path)],
  ["Certification", (title) => /^Microsoft Certified:/.test(title)],
  ["Exam booking", (_title, host) => host === "certiport.pearsonvue.com"],
  ["Free account", /free account/i],
  ["Practice environment", /developer tenant|playground|demo environment/i],
  ["Code sample", /solution accelerator/i],
  ["Blog", /\bblog\b/i],
  ["Documentation", /documentation/i],
  ["Documentation", (_title, host, path) => isDocumentation(host, path)],
  ["Lab", /\blabs?\b/i],
  ["Game", /\bgame\b/i],
  ["Course", /\b(course|academy)\b|for beginners/i],
];

const kindOf = (title, { host, path }) =>
  kinds.find(([, fits]) =>
    fits instanceof RegExp ? fits.test(title) : fits(title, host, path),
  )?.[0];

/** The properties a reader can filter the resources by, in the order in which a card shows them. */
export const RESOURCE_FACETS = ["source", "provider", "format", "access"];

const values = (facet = "") =>
  facet
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

/** A label, and the dot after it, never break: the line wraps only between two labels. */
const NO_BREAK = "\u00a0";

/**
 * The line under a resource: "Third-party · MeasureUp · Practice test · Paid". A name is said once: "Microsoft Learn"
 * needs no "Microsoft" before it, and a provider called like the source is left out.
 */
export function resourceLabels(resource) {
  const [source, provider, ...rest] = RESOURCE_FACETS.map((facet) =>
    values(resource[facet]),
  );
  const providers = provider.filter((name) => !source.includes(name));
  return [
    source.filter(
      (name) => !providers.some((other) => other.startsWith(`${name} `)),
    ),
    providers,
    ...rest,
  ]
    .filter((shown) => shown.length > 0)
    .map((shown) => shown.join(", ").replaceAll(" ", NO_BREAK))
    .join(`${NO_BREAK}· `);
}

// Existing MDX groups supply defaults; individual cards can override any facet.
export function examResource(group, title, href) {
  const url = new URL(href, "https://msfthub.com");
  const host = url.hostname.replace(/^www\./, "");
  const internal = host === "msfthub.com";
  const official =
    /(^|\.)microsoft\.com$/.test(host) ||
    ["aka.ms", "microsoft.github.io", "microsoftpressstore.com"].includes(
      host,
    ) ||
    (host === "github.com" && /^\/microsoft\//i.test(url.pathname)) ||
    /Microsoft Learn .*on YouTube/i.test(title);
  const source = internal ? "MSFTHub" : official ? "Microsoft" : "Third-party";
  let provider = internal ? "MSFTHub" : (providers.get(host) ?? host);
  if (/Microsoft Ninja/i.test(title)) provider = "Microsoft Ninja";
  else if (/Microsoft Learn (?:.*on YouTube|Exam Prep Videos)/i.test(title))
    provider = "Microsoft Learn";
  else if (/John Savill/i.test(title)) provider = "John Savill";
  else if (host === "aka.ms") provider = "Microsoft";

  let format = group === "Misc" ? "Misc" : "Course";
  if (group === "Tests") format = "Practice test";
  else if (host === "amzn.to" || /\bbook\b|Exam Ref/i.test(title))
    format = "Book";
  else if (provider === "Microsoft ESI") format = "Course,Instructor-led";
  else if (/video series/i.test(title)) format = "Video";
  else if (provider === "Udemy") format = "Course,Video";
  else if (group === "Videos")
    format = /course/i.test(title) ? "Course,Video" : "Video";
  else if (group === "Misc" && /(^|\.)youtu(be\.com|\.be)$/.test(host))
    format = "Video";
  else format = kindOf(title, { host, path: url.pathname }) ?? format;

  let access =
    source === "Third-party" ? (costs.get(host) ?? "Check provider") : "Free";
  if (
    group === "Paid" ||
    format === "Book" ||
    ["MeasureUp", "Whizlabs", "GMetrix", "Udemy"].includes(provider)
  )
    access = "Paid";
  else if (provider === "Microsoft ESI" || provider === "Microsoft 365")
    access = "Restricted";
  else if (provider === "Azure" || /Sentinel Training Lab/.test(title))
    access = "Free trial";
  return { source, provider, format, access };
}
