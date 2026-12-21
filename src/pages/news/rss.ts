import type { APIRoute } from "astro";
import { getNewsFeed } from "@utils/news";

// The canonical news feed: the same items the legacy /rss.xml serves, at its
// own address for the autodiscovery link, the footer and its atom:link.
export const GET: APIRoute = async ({ site }) => {
  const xml = await getNewsFeed(site, "/news/rss");
  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
    },
  });
};
