import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import { unified } from "@astrojs/markdown-remark";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import astroIcon from "astro-icon";
import remarkDirective from "remark-directive";
import remarkCallouts from "./src/utils/markdown/remark-callouts.mjs";
import remarkHeadingLevels from "./src/utils/markdown/remark-heading-levels.mjs";
import rehypeContentPictures from "./src/utils/markdown/rehype-content-pictures.mjs";
import rehypeWrapTables from "./src/utils/markdown/rehype-wrap-tables.mjs";
import deploymentRedirects from "./src/utils/deployment-redirects.mjs";
import earlyScripts from "./src/utils/early-scripts.mjs";
import { pageDates } from "./src/utils/sitemap-dates.mjs";

const legacyDocsPrefixes = [
  "aibusiness",
  "azure",
  "contributing",
  "courses",
  "dynamics",
  "github",
  "guide",
  "labs",
  "microsoft365",
  "office",
  "power",
  "prepare",
  "security",
  "studyguides",
  "supportus",
  "vouchers",
  "welcome",
];

/**
 * A part of Preline (src/utils/dropdown-menus.ts) starts itself and exports nothing, but the package says that its
 * parts have no side effects: the build would leave the part out, and the menus would not open.
 */
const keepPrelineParts = {
  name: "keep-preline-parts",
  transform(code, id) {
    if (!/[\\/]preline[\\/]dist[\\/]/.test(id)) return;
    return { code, map: null, moduleSideEffects: true };
  },
};

/** When a page last changed, read from the commits once, when the sitemap is written. */
let lastChange;

export default defineConfig({
  site: "https://msfthub.com",
  redirects: {
    "/certs/privacy": "/privacy/",
    "/certs/privacy.md": "/privacy/",
    "/privacy.md": "/privacy/",
    "/wiki/privacy": "/privacy/",
    "/wiki/privacy.md": "/privacy/",
    // The addresses of the folders themselves ("/certs/azure/", "/azure/") are generated in
    // src/utils/deployment-redirects.mjs. "/guide" is written here as well, for its Markdown and /wiki/ addresses.
    // The Office exams were phased out on 2025-04-26 with a notice page at /certs/office/; these are its other
    // addresses.
    "/guide": "/certs/guide/introduction/",
    "/certs/office.md": "/certs/",
    "/office.md": "/certs/",
    "/wiki/office": "/certs/#office",
    "/wiki/office.md": "/certs/",
    "/vouchers/ab650beta/": "/certs/archive/vouchers/ab650beta/",
    "/azure/az-800": "/certs/archive/azure/az-800/",
    "/azure/az-801": "/certs/archive/azure/az-801/",
    "/dynamics/mb-240": "/certs/archive/dynamics/mb-240/",
    "/power/pl-500": "/certs/archive/power/pl-500/",
    "/certs/azure/az-800/": "/certs/archive/azure/az-800/",
    "/certs/azure/az-800.md": "/certs/archive/azure/az-800/",
    "/certs/azure/az-801/": "/certs/archive/azure/az-801/",
    "/certs/azure/az-801.md": "/certs/archive/azure/az-801/",
    "/certs/labs/azure/az-800/": "/certs/archive/labs/azure/az-800/",
    "/certs/labs/azure/az-800.md": "/certs/archive/labs/azure/az-800/",
    "/certs/labs/azure/az-801/": "/certs/archive/labs/azure/az-801/",
    "/certs/labs/azure/az-801.md": "/certs/archive/labs/azure/az-801/",
    "/certs/azure/az-204/": "/certs/archive/azure/az-204/",
    "/certs/azure/az-204.md": "/certs/archive/azure/az-204/",
    "/certs/azure/ai-102/": "/certs/archive/azure/ai-102/",
    "/certs/azure/ai-102.md": "/certs/archive/azure/ai-102/",
    "/certs/azure/ai-900/": "/certs/archive/azure/ai-900/",
    "/certs/azure/ai-900.md": "/certs/archive/azure/ai-900/",
    "/certs/azure/az-500/": "/certs/archive/azure/az-500/",
    "/certs/azure/az-500.md": "/certs/archive/azure/az-500/",
    "/certs/dynamics/mb-240/": "/certs/archive/dynamics/mb-240/",
    "/certs/dynamics/mb-240.md": "/certs/archive/dynamics/mb-240/",
    "/certs/dynamics/mb-280/": "/certs/archive/dynamics/mb-280/",
    "/certs/dynamics/mb-280.md": "/certs/archive/dynamics/mb-280/",
    "/certs/power/pl-200/": "/certs/archive/power/pl-200/",
    "/certs/power/pl-200.md": "/certs/archive/power/pl-200/",
    "/certs/power/pl-500/": "/certs/archive/power/pl-500/",
    "/certs/power/pl-500.md": "/certs/archive/power/pl-500/",
    "/certs/power/pl-600/": "/certs/archive/power/pl-600/",
    "/certs/power/pl-600.md": "/certs/archive/power/pl-600/",
    "/certs/security/sc-730/": "/certs/archive/security/sc-730/",
    "/certs/security/sc-730.md": "/certs/archive/security/sc-730/",
    "/certs/vouchers/fabricdatadays/":
      "/certs/archive/vouchers/fabricdatadays/",
    "/certs/vouchers/fabricdatadays.md":
      "/certs/archive/vouchers/fabricdatadays/",
    "/certs/vouchers/aiagentskillssweepstakes/":
      "/certs/archive/vouchers/aiagentskillssweepstakes/",
    "/certs/vouchers/aiagentskillssweepstakes.md":
      "/certs/archive/vouchers/aiagentskillssweepstakes/",
    "/certs/vouchers/defendersweepstakes/":
      "/certs/archive/vouchers/defendersweepstakes/",
    "/certs/vouchers/defendersweepstakes.md":
      "/certs/archive/vouchers/defendersweepstakes/",
    "/certs/vouchers/getsqlaidevelopercertified/":
      "/certs/archive/vouchers/getsqlaidevelopercertified/",
    "/certs/vouchers/getsqlaidevelopercertified.md":
      "/certs/archive/vouchers/getsqlaidevelopercertified/",
    "/certs/vouchers/ab650beta/": "/certs/archive/vouchers/ab650beta/",
    "/certs/vouchers/ab650beta.md": "/certs/archive/vouchers/ab650beta/",
    "/certs/vouchers/ai500beta/": "/certs/archive/vouchers/ai500beta/",
    "/certs/vouchers/ai500beta.md": "/certs/archive/vouchers/ai500beta/",
    "/certs/vouchers/az802beta/": "/certs/archive/vouchers/az802beta/",
    "/certs/vouchers/az802beta.md": "/certs/archive/vouchers/az802beta/",
    "/certs/vouchers/ab330beta/": "/certs/archive/vouchers/ab330beta/",
    "/certs/vouchers/ab330beta.md": "/certs/archive/vouchers/ab330beta/",
    "/certs/vouchers/az401beta/": "/certs/archive/vouchers/az401beta/",
    "/certs/vouchers/az401beta.md": "/certs/archive/vouchers/az401beta/",
    "/certs/vouchers/gh700beta/": "/certs/archive/vouchers/gh700beta/",
    "/certs/vouchers/gh700beta.md": "/certs/archive/vouchers/gh700beta/",
    "/certs/vouchers/githubuniverse2026/":
      "/certs/archive/vouchers/githubuniverse2026/",
    "/certs/vouchers/githubuniverse2026.md":
      "/certs/archive/vouchers/githubuniverse2026/",
    "/powerplatform": "/certs/#power",
    "/azure/dp-100": "/certs/azure/ai-300/",
    "/azure/ai-102": "/certs/archive/azure/ai-102/",
    "/azure/ai-900": "/certs/archive/azure/ai-900/",
    "/power/pl-400": "/certs/aibusiness/ab-400/",
    "/labs/power/pl-400": "/certs/labs/aibusiness/ab-400/",
    "/certs/power/pl-400": "/certs/aibusiness/ab-400/",
    "/certs/labs/power/pl-400": "/certs/labs/aibusiness/ab-400/",
    // The pilot's AZ-104 course page gave way to the generated course (courses/az-104, docs/courses.md).
    "/courses/az-104course-v3": "/certs/courses/az-104/",
    "/certs/courses/az-104course-v3": "/certs/courses/az-104/",
    "/power/pl-600": "/certs/archive/power/pl-600/",
    "/power/pl-200": "/certs/archive/power/pl-200/",
    "/labs/power/pl-200": "/certs/labs/aibusiness/ab-410/",
    "/azure/az-500": "/certs/archive/azure/az-500/",
    "/labs/azure/az-500": "/certs/labs/security/sc-500/",
    "/microsoft365/ms-900": "/certs/aibusiness/ab-900/",
    // The AI exams were in one folder with the AB exams from February to April 2026.
    "/aiab": "/certs/#aibusiness",
    "/aiab/ai-102": "/certs/archive/azure/ai-102/",
    "/aiab/ai-103": "/certs/azure/ai-103/",
    "/aiab/ai-300": "/certs/azure/ai-300/",
    "/aiab/ai-900": "/certs/archive/azure/ai-900/",
    "/aiab/ai-901": "/certs/azure/ai-901/",
    "/aiab/ab-900/": "/certs/aibusiness/ab-900/",
    "/aiab/ab-100/": "/certs/aibusiness/ab-100/",
    "/aiab/ab-730/": "/certs/aibusiness/ab-730/",
    "/aiab/ab-731/": "/certs/aibusiness/ab-731/",
    "/guide/officialstudymaterials/": "/certs/",
    "/guide/howtoprepare/": "/certs/prepare/studymaterials/",
    "/vouchers/aichallenge/": "/certs/vouchers/",
    "/vouchers/microsoftignite/": "/certs/vouchers/",
    "/vouchers/fabricdatadays/": "/certs/archive/vouchers/fabricdatadays/",
    "/vouchers/defendersweepstakes/":
      "/certs/archive/vouchers/defendersweepstakes/",
    "/vouchers/aiagentskillssweepstakes/":
      "/certs/archive/vouchers/aiagentskillssweepstakes/",
    "/vouchers/getsqlaidevelopercertified/":
      "/certs/archive/vouchers/getsqlaidevelopercertified/",
    "/vouchers/ai500beta/": "/certs/archive/vouchers/ai500beta/",
    "/vouchers/az802beta/": "/certs/archive/vouchers/az802beta/",
    "/vouchers/ab330beta/": "/certs/archive/vouchers/ab330beta/",
    "/vouchers/az401beta/": "/certs/archive/vouchers/az401beta/",
    "/vouchers/gh700beta/": "/certs/archive/vouchers/gh700beta/",
    "/vouchers/githubuniverse2026/":
      "/certs/archive/vouchers/githubuniverse2026/",
    "/dynamics/mb-280": "/certs/archive/dynamics/mb-280/",
    "/azure/az-204": "/certs/archive/azure/az-204/",
    "/security/sc-730/": "/certs/archive/security/sc-730/",
    "/certs/microsoft365/ms-102/": "/certs/archive/microsoft365/ms-102/",
    "/certs/microsoft365/ms-102.md": "/certs/archive/microsoft365/ms-102/",
    "/certs/labs/microsoft365/ms-102/":
      "/certs/archive/labs/microsoft365/ms-102/",
    "/certs/labs/microsoft365/ms-102.md":
      "/certs/archive/labs/microsoft365/ms-102/",
    // Pages that were removed or renamed in 2026 without a redirect. The labs of a retired exam lead to the labs of its
    // successor, or to the exam's archived page when it has none.
    "/labs/azure/ai-102": "/certs/labs/azure/ai-103/",
    "/labs/azure/ai-900": "/certs/labs/azure/ai-901/",
    "/labs/azure/az-204": "/certs/labs/azure/ai-200/",
    "/labs/azure/dp-100": "/certs/labs/azure/ai-300/",
    "/labs/dynamics/mb-240": "/certs/archive/dynamics/mb-240/",
    "/labs/dynamics/mb-280": "/certs/labs/aibusiness/ab-210/",
    "/labs/microsoft365/ms-900": "/certs/labs/aibusiness/ab-900/",
    "/labs/power/pl-500": "/certs/archive/power/pl-500/",
    "/labs/power/pl-600": "/certs/archive/power/pl-600/",
    "/prepare/associate": "/certs/prepare/role-based/",
    "/prepare/expert": "/certs/prepare/role-based/",
    "/prepare/specialty": "/certs/prepare/role-based/",
    "/courses/az-104course": "/certs/courses/az-104/",
    "/wiki/courses/az-104course": "/certs/courses/az-104/",
    "/certs/courses/az-104course": "/certs/courses/az-104/",
    "/certs/courses/az-104course-v2": "/certs/courses/az-104/",
    "/vouchers/partnercertweek": "/certs/vouchers/partnerweek/",
    "/vouchers/aiskillsfest": "/certs/vouchers/",
    "/vouchers/getfabriccertified": "/certs/vouchers/",
    "/vouchers/ab210beta": "/certs/vouchers/",
    "/vouchers/ab250beta": "/certs/vouchers/",
    "/vouchers/ab410beta": "/certs/vouchers/",
    "/vouchers/ab620beta": "/certs/vouchers/",
    "/vouchers/ai103beta": "/certs/vouchers/",
    "/vouchers/ai901beta": "/certs/vouchers/",
    "/vouchers/gh600beta": "/certs/vouchers/",
    "/vouchers/sc730beta": "/certs/vouchers/",
    // The news were a blog of the documentation until March 2026.
    "/blog": "/news/",
    "/blog/githubexamsandignite": "/news/github-exams-and-ignite/",
    "/blog/newsiteandchanges": "/news/new-site-and-changes/",
    "/blog/newupdate": "/news/new-revamp-and-changes/",
    "/discord":
      "https://discord.com/invite/microsoft-certification-study-group-676990910176821270",
  },
  image: {
    domains: ["images.unsplash.com", "msfthub.com"],
    dangerouslyProcessSVG: true,
  },
  markdown: {
    processor: unified({
      remarkPlugins: [remarkDirective, remarkCallouts, remarkHeadingLevels],
      rehypePlugins: [rehypeWrapTables, rehypeContentPictures],
    }),
  },
  prefetch: true,
  integrations: [
    mdx(),
    astroIcon(),
    deploymentRedirects(),
    earlyScripts(),
    sitemap({
      i18n: {
        defaultLocale: "en",
        locales: { en: "en" },
      },
      filter: (page) => {
        const pathname = new URL(page).pathname;
        const isLegacyDoc = legacyDocsPrefixes.some(
          (prefix) =>
            pathname === `/${prefix}/` || pathname.startsWith(`/${prefix}/`),
        );

        return (
          pathname !== "/certs/privacy/" &&
          !pathname.startsWith("/wiki/") &&
          !pathname.startsWith("/wiki-next/") &&
          !(
            pathname.startsWith("/certs/archive/") &&
            pathname !== "/certs/archive/"
          ) &&
          !pathname.startsWith("/certs/changelog/") &&
          !pathname.startsWith("/news/tag/") &&
          !pathname.endsWith(".md") &&
          !isLegacyDoc
        );
      },
      serialize: (item) => {
        lastChange ??= pageDates();
        return { ...item, lastmod: lastChange(item.url) };
      },
    }),
  ],
  experimental: {
    clientPrerender: true,
  },
  vite: {
    plugins: [tailwindcss(), keepPrelineParts],
  },
});
