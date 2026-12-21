import type { APIRoute } from "astro";
import { getNewsItems, newsFeedXml, type NewsItem } from "@utils/news";
import { feedPath, feedSelections } from "@utils/news-topics.mjs";

export async function getStaticPaths() {
  const news = await getNewsItems();
  return feedSelections().map((selection) => {
    const names = selection.map(({ name }) => name);
    const selfHref = feedPath(selection.map(({ slug }) => slug));
    return {
      params: { selection: selfHref.split("/").pop()!.slice(0, -4) },
      props: {
        names,
        selfHref,
        items: news.filter((item) => names.includes(item.category)),
      },
    };
  });
}

interface Props {
  names: string[];
  selfHref: string;
  items: NewsItem[];
}

export const GET: APIRoute<Props> = ({ site, props }) => {
  const { names, selfHref, items } = props;
  const xml = newsFeedXml({
    site,
    selfHref,
    items,
    title: `MSFTHub: ${names.join(", ")}`,
    lastBuildDate: items[0]?.pubDate ?? new Date(),
  });
  return new Response(xml, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
  });
};
