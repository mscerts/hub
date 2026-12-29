import type { APIRoute } from "astro";
import { contentPictures, copyMaker } from "@utils/content-pictures.mjs";

let copyAt: ReturnType<typeof copyMaker>;

export async function getStaticPaths() {
  const copies = (await contentPictures()).flatMap(({ src, copies }) =>
    copies.map(({ name, width }) => ({ src, name, width })),
  );
  copyAt = copyMaker(copies);
  return copies.map(({ name }, index) => ({
    params: { picture: name },
    props: { index },
  }));
}

export const GET: APIRoute = async ({ props }) =>
  new Response(new Uint8Array(await copyAt(props.index)), {
    headers: { "Content-Type": "image/webp" },
  });
