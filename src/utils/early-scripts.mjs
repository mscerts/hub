// The live site goes through Cloudflare's Rocket Loader, which holds every script back until the whole page has loaded
// and then runs them one after another: on a slow phone that is seconds after the page can be seen. The preview of a
// branch does not have it. The pages below are little without their scripts, so all of them are left out of it and run
// as they do on the preview. All of them, because some have to run before others. Astro bundles the script of a
// component only while its tag has no attribute, so the built page gets the mark that Cloudflare asks for:
// https://developers.cloudflare.com/speed/optimization/content/rocket-loader/ignore-javascripts/
import { readFile, writeFile } from "node:fs/promises";

export const EARLY_PAGES = [
  "certs/guide/certification-poster/index.html",
  "certs/guide/roadmap/index.html",
  "certs/mega-diagram/index.html",
];

/**
 * The page with a mark on each script that Rocket Loader would hold back, which leaves out data (JSON, for example) and
 * what has the mark already. Cloudflare only sees a mark that stands before `src`.
 */
export const startEarly = (html) =>
  html.replace(/<script\b([^>]*)>[\s\S]*?<\/script>/g, (script, attributes) =>
    /\bdata-cfasync=|\btype="(?!module"|text\/javascript")/.test(attributes)
      ? script
      : script.replace("<script", '<script data-cfasync="false"'),
  );

export default function earlyScripts() {
  return {
    name: "early-scripts",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        for (const page of EARLY_PAGES) {
          const file = new URL(page, dir);
          await writeFile(file, startEarly(await readFile(file, "utf8")));
        }
      },
    },
  };
}
