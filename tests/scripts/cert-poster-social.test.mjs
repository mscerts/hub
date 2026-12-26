// The Certification Poster page's social preview image (src/utils/cert-poster-social.mjs): the live poster in
// miniature, every certification drawn.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { certPosterOverlay } from "../../src/data_files/cert-poster-overlay.mjs";
import { loadCertPoster } from "../../src/utils/cert-poster-data.mjs";
import { buildPoster } from "../../src/utils/cert-poster.mjs";
import {
  SOCIAL_HEIGHT,
  SOCIAL_WIDTH,
  socialSvg,
} from "../../src/utils/cert-poster-social.mjs";

const root = resolve(import.meta.dirname, "../..");

test("the preview image draws every live certification of the poster", () => {
  const live = loadCertPoster(root).certifications.filter(
    (cert) => !cert.retired,
  );
  const svg = socialSvg(buildPoster(live, certPosterOverlay), {
    day: "December 11, 2026",
  });
  assert.match(
    svg,
    new RegExp(`^<svg [^>]*width="${SOCIAL_WIDTH}" height="${SOCIAL_HEIGHT}"`),
  );
  // One exam bar (a 4px wide rectangle) per certification, none left out for want of room.
  const bars = svg.match(/<rect [^>]*width="4" /g) ?? [];
  assert.equal(bars.length, live.length);
  assert.ok(svg.includes(`${live.length} certifications · December 11, 2026`));
  for (const code of ["AZ-104", "DP-420", "AB-650", "GH-700", "MO-110"])
    assert.ok(svg.includes(`>${code}<`) || svg.includes(`>${code} +`), code);
  assert.ok(!/[<>]\s*undefined/.test(svg));
  // A label stays inside its tile (the white rectangle before it).
  const tiles = svg.matchAll(
    /<rect [^>]*width="([\d.]+)" height="13" rx="2.5" fill="#ffffff"[^>]*><rect [^>]*><text [^>]*font-size="([\d.]+)"[^>]*>([^<]*)/g,
  );
  for (const [, width, size, label] of tiles)
    assert.ok(7 + label.length * size * 0.56 <= width, `${label} is too long`);
});
