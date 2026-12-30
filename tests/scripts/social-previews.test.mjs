import assert from "node:assert/strict";
import test from "node:test";
import { cardsFor, discordPreview } from "../../src/utils/social/cards.mjs";

const exam = {
  id: "azure/az-104",
  data: { examName: "Microsoft Azure Administrator" },
};
const catalog = (docs) =>
  cardsFor({ docs, archive: [], blog: [] }, new Date("2026-12-21"));

test("exam titles lead with the code and Discord only links existing resources", () => {
  const path = "/certs/azure/az-104/";
  const single = catalog([exam]).get(path);
  assert.equal(
    single.title,
    "AZ-104: Microsoft Azure Administrator Study Materials",
  );
  assert.deepEqual(
    single.links.map((a) => a[0]),
    ["Study materials", "Guide changes"],
  );
  const cards = catalog([
    exam,
    { id: "labs/azure/az-104" },
    { id: "courses/az-104" },
  ]);
  const card = cards.get(path);
  assert.notEqual(single.slug, card.slug);
  const image = `https://msfthub.com/social/${card.slug}.png`;
  const json = discordPreview(
    card,
    "</script> & examples",
    image,
    "https://msfthub.com",
  );
  assert.ok(!json.includes("</script>"));
  const { component } = JSON.parse(json);
  assert.equal(component.accent_color, 0x0078d4);
  const [heading, gallery, row] = component.components;
  assert.deepEqual(
    component.components.map((c) => c.type),
    [10, 12, 1],
  );
  assert.ok(heading.content.startsWith("## " + card.title));
  assert.equal(gallery.items[0].media.url, image);
  assert.deepEqual(
    row.components.map((b) => b.label),
    ["Study materials", "Labs", "Course"],
  );
  for (const button of row.components) {
    assert.equal(button.style, 5);
    assert.ok(cards.has(new URL(button.url).pathname));
  }
  assert.throws(
    () => discordPreview(card, "é".repeat(1600), image, "https://msfthub.com"),
    /3000/,
  );
});

test("the pages that are no docs entry have their card too", () => {
  const cards = catalog([]);
  for (const path of ["/", "/certs/", "/news/", "/certs/mega-diagram/"])
    assert.ok(cards.get(path)?.links.length, path);
});

test("product icons distinguish platforms and related pages", () => {
  const docs = [
    "security/sc-200",
    "power/pl-300",
    "power/pl-900",
    "azure/dp-600",
  ].map((id) => ({ id, data: { examName: "Example" } }));
  const cards = catalog(docs);
  for (const [code, icon] of [
    ["sc-200", "security/defender"],
    ["pl-300", "power-platform/power-bi"],
    ["pl-900", "power-platform/power-platform"],
    ["dp-600", "fabric/fabric"],
  ]) {
    assert.equal(cards.get(`/certs/changelog/${code}/`).icon, icon);
  }
});

test("the hub's own study guide of a potential exam has the exam's card and says that it is unofficial", () => {
  const cards = catalog([
    { id: "azure/dp-1000", data: { examName: "PostgreSQL on Azure" } },
    { id: "studyguides/dp-1000", data: { title: "DP-1000 Study Guide" } },
    { id: "courses/dp-1000" },
  ]);
  const card = cards.get("/certs/studyguides/dp-1000/");
  assert.match(card.title, /PostgreSQL on Azure Study Guide \(Unofficial\)$/);
  assert.equal(card.headline, "DP-1000");
  for (const [, url] of card.links) assert.ok(cards.has(url), url);
});

test("unlisted and expired offers never advertise discounts", () => {
  const offer = (data) =>
    catalog([{ id: "vouchers/test", data: { title: "Offer", ...data } }]).get(
      "/certs/vouchers/test/",
    );
  assert.equal(offer({}).status, "Inactive");
  assert.equal(offer({}).over, undefined);
  // The page still describes the offer, so its description is replaced (Meta.astro).
  assert.equal(
    offer({ voucherCategory: "50%", voucherEnds: new Date("2026-12-20") }).over,
    true,
  );
  assert.equal(
    offer({ voucherCategory: "50%", voucherEnds: new Date("2026-12-20") })
      .headline,
    "",
  );
  assert.equal(
    offer({ voucherCategory: "50%", voucherStarts: new Date("2027-01-01") })
      .status,
    "Upcoming",
  );
  assert.equal(offer({ voucherCategory: "50%" }).headline, "50% off");
});
