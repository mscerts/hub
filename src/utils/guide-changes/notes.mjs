const notes = new Map([
  [
    "AB-730",
    "Microsoft 365 Copilot has been renamed Microsoft Copilot. During the transition, some exam questions may still use Microsoft 365 Copilot for the product; interpret it as Microsoft Copilot unless the question is specifically about licensing. Microsoft 365 Copilot remains the license name.",
  ],
  [
    "AB-731",
    "Microsoft 365 Copilot has been renamed Microsoft Copilot. During the transition, some exam questions may still use Microsoft 365 Copilot for the product; interpret it as Microsoft Copilot unless the question is specifically about licensing. Microsoft 365 Copilot remains the license name.",
  ],
]);

export const guideChangeNoteFor = (code) => notes.get(code) ?? null;

/**
 * A version that Microsoft's study guide page went back from, but that Microsoft still has at another address: the
 * date the version states, the address, and the day somebody looked at it (`checked`). Kept by hand. The note about
 * the step back names the address (`stepBackText` in render.mjs), so an entry stops showing by itself as soon as
 * Microsoft's page has something newer; it can be deleted then.
 */
export const keptElsewhere = new Map([
  [
    "AI-200",
    {
      asOf: "2026-10-07",
      url: "https://learn.microsoft.com/credentials/certifications/resources/study-guides/ab-200?WT.mc_id=studentamb_165290",
      checked: "2026-12-25",
    },
  ],
]);

/** Where Microsoft still has the version of `code` dated `asOf`, or null. */
export function keptElsewhereFor(code, asOf) {
  const kept = keptElsewhere.get(code);
  return kept && kept.asOf === asOf ? kept : null;
}
