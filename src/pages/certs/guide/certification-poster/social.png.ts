import type { APIRoute } from "astro";
import sharp from "sharp";
import learnExams from "@data/learn-exams.json";
import { certPosterOverlay } from "@data/cert-poster-overlay.mjs";
import { loadCertPoster } from "@utils/cert-poster-data.mjs";
import { buildPoster } from "@utils/cert-poster.mjs";
import { socialSvg } from "@utils/cert-poster-social.mjs";

// The Certification Poster page's social preview image (its `socialImage` frontmatter): the live poster
// in miniature, rebuilt with the site (src/utils/cert-poster-social.mjs).
export const GET: APIRoute = async () => {
  const { certifications } = loadCertPoster();
  // What a first visit shows: no retired certifications, and none whose every exam is retiring
  // ("Show retired" and "Show retiring" both start off).
  const poster = buildPoster(
    certifications.filter(
      (cert) =>
        !cert.retired &&
        !(
          cert.exams.length > 0 &&
          cert.exams.every((exam) => exam.status === "RETIRING")
        ),
    ),
    certPosterOverlay,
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
