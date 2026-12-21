import type { APIRoute } from "astro";
import { getNewsFeed } from "@utils/news";

// The legacy feed endpoint, preserved for existing subscribers: the same
// channel the canonical /news/rss serves, with its own atom:link.
export const GET: APIRoute = async ({ site }) => {
  const xml = await getNewsFeed(site, "/rss.xml");
  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
    },
  });
};
