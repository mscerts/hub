import { getCollection } from "astro:content";
import { cardsFor } from "./cards.mjs";

async function loadCards() {
  const [docs, archive, blog] = await Promise.all([
    getCollection("docs", (entry) => entry.id !== "wiki" && !entry.data.draft),
    getCollection("archive", (entry) => !entry.data.draft),
    getCollection("blog", (entry) => !entry.data.draft),
  ]);
  return cardsFor({ docs, archive, blog });
}

let catalog: ReturnType<typeof loadCards> | undefined;
export function socialCards() {
  if (import.meta.env.DEV) return loadCards();
  return (catalog ??= loadCards());
}
