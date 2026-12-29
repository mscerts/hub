// The name of a news tag. The posts write their tags in small letters ("ai"), which is also the address of the tag's
// page (/news/tag/ai/); this is what a reader sees.

const NAMES = { ai: "AI", github: "GitHub" };

/** @param {string} tag "ai" -> "AI", "vouchers" -> "Vouchers" */
export const tagName = (tag) =>
  NAMES[tag.toLowerCase()] ?? tag.charAt(0).toUpperCase() + tag.slice(1);
