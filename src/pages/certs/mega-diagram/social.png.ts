import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { APIRoute } from "astro";
import sharp from "sharp";

// The picture that a shared link to the Mega Diagram shows: the diagram in miniature, drawn with the site
// (tools/mega-diagram/social.mjs). Like the page, it runs the tool from where it is.
const load = (name: string) =>
  import(
    /* @vite-ignore */ pathToFileURL(resolve("tools/mega-diagram", name)).href
  );

export const GET: APIRoute = async () => {
  const [{ model }, { socialSvg }] = await Promise.all([
    load("build-model.mjs"),
    load("social.mjs"),
  ]);
  const png = await sharp(Buffer.from(socialSvg(model)))
    .png()
    .toBuffer();
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png" },
  });
};
