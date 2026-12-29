import { getCollection } from "astro:content";
import type { APIRoute } from "astro";
import learnExams from "@data/learn-exams.json";
import { betaResultsMarkdown, betaResultsNote } from "@utils/beta-results.mjs";
import { examFacts, examFactsMarkdown } from "@utils/exam-facts.mjs";
import { examCodeOfEntry, guideChangeMarkdown } from "@utils/guide-change.mjs";
import { serializeEntry } from "@utils/markdown/serializeMdx";

export async function getStaticPaths() {
  const docs = await getCollection("docs");
  const archive = await getCollection("archive");
  const isDev = import.meta.env.DEV;

  return docs
    .filter((entry) => entry.id !== "wiki" && (isDev || entry.data.draft !== true))
    .map((entry) => ({
      params: { slug: entry.id.toLowerCase() },
      props: { entry, docs, archive },
    }));
}

export const GET: APIRoute = async ({ props }) => {
  const { entry, docs, archive } = props;
  const notice = guideChangeMarkdown(entry.id);
  const code = examCodeOfEntry(entry.id) ?? undefined;
  const facts = examFactsMarkdown(examFacts(code, learnExams.certifications));
  const note = betaResultsMarkdown(betaResultsNote(code));
  const copy = await serializeEntry(entry, { docs, archive, notice, facts, note });
  return new Response(copy, {
    // for `pnpm dev`; the live site takes its headers from public/_headers
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "X-Robots-Tag": "noindex",
    },
  });
};
