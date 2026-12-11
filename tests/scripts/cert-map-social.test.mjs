// The Certification Map page's social preview image (src/utils/cert-map-social.mjs): the live poster in
// miniature, every certification drawn.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { certMapOverlay } from "../../src/data_files/cert-map-overlay.mjs";
import { loadCertMap } from "../../src/utils/cert-map-data.mjs";
import { buildPoster } from "../../src/utils/cert-map.mjs";
import {
  SOCIAL_HEIGHT,
  SOCIAL_WIDTH,
  socialSvg,
} from "../../src/utils/cert-map-social.mjs";

const root = resolve(import.meta.dirname, "../..");

test("the preview image draws every live certification of the poster", () => {
  const live = loadCertMap(root).certifications.filter((cert) => !cert.retired);
  const svg = socialSvg(buildPoster(live, certMapOverlay), {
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
});
