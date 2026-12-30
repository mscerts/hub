import type { APIRoute } from "astro";
import {
  getNewsExams,
  getNewsItems,
  newsFeedXml,
  type NewsExam,
  type NewsItem,
} from "@utils/news";
import { examFeedPath } from "@utils/news-topics.mjs";
import { itemsForExam } from "@utils/rss-updates.mjs";

// One feed per exam page. A retired exam keeps its feed, so that a subscription does not end in an error.
export async function getStaticPaths() {
  const news = await getNewsItems();
  return (await getNewsExams()).map((exam) => ({
    params: { code: exam.code.toLowerCase() },
    props: { exam, items: itemsForExam(news, exam.code, exam.page) },
  }));
}

interface Props {
  exam: NewsExam;
  items: NewsItem[];
}

export const GET: APIRoute<Props> = ({ site, props }) => {
  const { exam, items } = props;
  const label = `Exam ${exam.code}`;
  const xml = newsFeedXml({
    site,
    selfHref: examFeedPath(exam.code),
    items,
    title: `MSFTHub: ${label}`,
    description: `News about ${label}${exam.name ? `: ${exam.name}` : ""}`,
    link: `/news/?exam=${exam.code.toLowerCase()}`,
    lastBuildDate: items[0]?.pubDate ?? new Date(),
  });
  return new Response(xml, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
  });
};
