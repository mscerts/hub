import type { APIRoute } from "astro";
import sharp from "sharp";
import learnExams from "@data/learn-exams.json";
import { certMapOverlay } from "@data/cert-map-overlay.mjs";
import { loadCertMap } from "@utils/cert-map-data.mjs";
import { buildPoster } from "@utils/cert-map.mjs";
import { socialSvg } from "@utils/cert-map-social.mjs";

// The Certification Map page's social preview image (its `socialImage` frontmatter): the live poster
// in miniature, rebuilt with the site (src/utils/cert-map-social.mjs).
export const GET: APIRoute = async () => {
  const { certifications } = loadCertMap();
  const poster = buildPoster(
    certifications.filter((cert) => !cert.retired),
    certMapOverlay,
  );
  const day = learnExams.lastSynced
    ? new Date(
        `${learnExams.lastSynced.slice(0, 10)}T00:00:00Z`,
      ).toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      })
    : undefined;
  const png = await sharp(Buffer.from(socialSvg(poster, { day })))
    .png()
    .toBuffer();
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png" },
  });
};
