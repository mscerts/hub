import type { APIRoute } from "astro";
import { socialCards } from "@utils/social/catalog";
import { renderCard } from "@utils/social/render.mjs";

export async function getStaticPaths() {
  return [...(await socialCards()).values()].map((card) => ({
    params: { card: card.slug },
    props: { card },
  }));
}

export const GET: APIRoute = async ({ props }) => {
  const png = await renderCard(props.card);
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png" },
  });
};
