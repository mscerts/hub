// These slugs are part of subscription URLs. Keep them stable across redesigns.
export const topics = [
  ["Certification news", "certifications", "ph:megaphone"],
  ["Exams", "exams", "ph:certificate"],
  ["Beta exams", "beta", "ph:flask"],
  ["Study guides", "guides", "ph:book-open"],
  ["Vouchers", "vouchers", "ph:ticket"],
  ["Videos", "videos", "ph:play-circle"],
  ["Resources", "resources", "ph:stack"],
  ["Hub news", "hub", "ph:newspaper"],
].map(([name, slug, icon]) => ({ name, slug, icon }));

export function feedPath(slugs) {
  const selected = topics.filter(({ slug }) => slugs.includes(slug));
  if (!selected.length) return "/news/rss";
  return `/news/feeds/${selected
    .map(({ slug }) => slug)
    .sort()
    .join("-")}.xml`;
}

/** The feed of one exam. Its address is part of subscriptions too. */
export const examFeedPath = (code) =>
  `/news/feeds/exam/${code.toLowerCase()}.xml`;

export function feedSelections() {
  // Each non-empty subset gets a static file so feed readers need no runtime.
  return Array.from({ length: 2 ** topics.length - 1 }, (_, index) =>
    topics.filter((_, bit) => (index + 1) & (1 << bit)),
  );
}
