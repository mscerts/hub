import { getCollection } from "astro:content";
import type { APIRoute } from "astro";
import { serializeEntry } from "@utils/markdown/serializeMdx";

export async function getStaticPaths() {
  const docs = await getCollection("docs");
  const archive = await getCollection("archive");

  return archive
    .filter((entry) => !entry.data.draft)
    .map((entry) => ({
      params: { slug: entry.id.toLowerCase() },
      props: { entry, docs, archive },
    }));
}

export const GET: APIRoute = async ({ props }) =>
  new Response(
    `> Archived content: retained for historical reference and may be outdated.\n\n${await serializeEntry(props.entry, { docs: props.docs, archive: props.archive })}`,
    {
      // for `pnpm dev`; the live site takes its headers from public/_headers
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "X-Robots-Tag": "noindex",
      },
    },
  );
