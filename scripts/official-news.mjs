import { readFileSync, writeFileSync } from "node:fs";
import { parseFeed } from "./channel-watch.mjs";
import { channels } from "./lib/official-news.mjs";
import { appendStepSummary } from "./lib/actions.mjs";
import { retryDelayMs } from "./lib/retry.mjs";

const setting = (name, fallback) =>
  /^\d+$/.test(process.env[name] ?? "") ? Number(process.env[name]) : fallback;
const attempts = Math.max(1, setting("FETCH_ATTEMPTS", 5));
const baseMs = setting("RETRY_BASE_MS", 20000);

/**
 * The text of an address. YouTube answers every feed with HTTP 503 or 404 for a while now and then, so an error that
 * can pass is tried again after 20, 40, 80 and 160 seconds.
 */
async function load(url) {
  for (let attempt = 1; ; attempt++) {
    let error;
    let passing = true;
    let retryAfter = null;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (response.ok) return await response.text();
      error = new Error(`${url}: HTTP ${response.status}`);
      retryAfter = response.headers.get("retry-after");
      passing =
        [404, 408, 429].includes(response.status) || response.status >= 500;
    } catch (cause) {
      error = new Error(`${url}: ${cause.message}`, { cause });
    }
    if (!passing || attempt >= attempts) throw error;
    const ms = retryDelayMs({ attempt, retryAfter, baseMs, maxMs: 160000 });
    console.warn(`${error.message}, trying again in ${ms / 1000} s`);
    await new Promise((done) => setTimeout(done, ms));
  }
}

const results = await Promise.allSettled(
  [...channels.keys()].map(async (channelId) => {
    const feed = parseFeed(
      await load(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
      ),
    );
    if (
      !feed.ok ||
      feed.channelId.replace(/^UC/, "") !== channelId.slice(2) ||
      !feed.videos.length
    )
      throw new Error(`Invalid YouTube feed for ${channelId}`);
    return { channelId, videos: feed.videos };
  }),
);
const good = results
  .filter((r) => r.status === "fulfilled")
  .map((r) => r.value);
for (const result of results)
  if (result.status === "rejected") console.warn(result.reason);
if (good.length) writeFileSync("official-videos.json", JSON.stringify(good));
if (good.length !== channels.size) process.exitCode = 1;

if (process.argv.includes("--readiness")) {
  const index = await load(
    "https://learn.microsoft.com/_sitemaps/sitemapindex.xml",
  );
  const urls = [
    ...new Set(
      index.match(
        /https:\/\/learn\.microsoft\.com\/_sitemaps\/shows_en-us_\d+\.xml/g,
      ),
    ),
  ];
  if (!urls.length || urls.length > 15)
    throw new Error("Unexpected Learn Shows sitemap count");
  const missing = JSON.parse(
    readFileSync("src/data_files/missing-resources.json", "utf8"),
  )["MS Learn Exam Readiness Zone"];
  const episodes = new Set();
  for (const url of urls) {
    const xml = await load(url);
    for (const [, path] of xml.matchAll(
      /<loc>(https:\/\/learn\.microsoft\.com\/en-us\/shows\/exam-readiness-zone\/[\w-]+\/?)<\/loc>/gi,
    ))
      episodes.add(path);
  }
  if (!episodes.size) throw new Error("No Exam Readiness Zone episodes found");
  const matches = [...episodes].filter((url) =>
    missing.some((code) => url.toUpperCase().includes(code)),
  );
  appendStepSummary(
    process.env.GITHUB_STEP_SUMMARY,
    [
      "## Exam Readiness Zone: review missing exam links",
      ...matches.map((url) => `- ${url}`),
      `${matches.length} matches across ${episodes.size} episodes.`,
    ].join("\n"),
  );
  if (matches.length)
    console.log(
      `::warning::Review ${matches.length} Exam Readiness Zone links in the summary`,
    );
}
