import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import {
  parseRetireDate,
  retirementNotice,
} from "../../src/utils/retirement-notice.mjs";
import { serializeMdx } from "../../src/utils/markdown/serializeMdx.ts";

const root = resolve(import.meta.dirname, "../..");
const BEFORE = new Date("2027-02-01T18:00:00Z");
const AFTER = new Date("2027-02-02T00:30:00Z");
const PROPS = {
  retireDate: "February 1, 2027",
  certRetires: true,
  certificationName: "Microsoft Certified: Old Expert",
  replacementCode: "AZ-901",
  replacementName: "The New Exam",
  replacementArea: "azure",
  replacementCertification: "Microsoft Certified: New Expert",
};
const beta = { azure: { "AZ-901": { text: "BETA", variant: "tip" } } };
const live = { azure: { "AZ-901": { text: "NEW", variant: "success" } } };

test("a retire date is read as a UTC day, anything else is no date", () => {
  assert.equal(parseRetireDate("February 1, 2027"), Date.UTC(2027, 1, 1));
  for (const value of ["2027-02-01", "Smarch 1, 2027", "", undefined])
    assert.equal(parseRetireDate(value), null);
});

test("the replacement is only called a beta exam while it carries the BETA badge", () => {
  assert.equal(
    retirementNotice(PROPS, { now: BEFORE, statuses: beta }).status,
    "The replacement is in beta now and leads to the new Microsoft Certified: New Expert certification.",
  );
  for (const statuses of [live, {}])
    assert.equal(
      retirementNotice(PROPS, { now: BEFORE, statuses }).status,
      "The replacement leads to the new Microsoft Certified: New Expert certification.",
    );
  const bare = { ...PROPS, replacementCertification: undefined };
  assert.equal(
    retirementNotice(bare, { now: BEFORE, statuses: beta }).status,
    "The replacement is in beta now.",
  );
  assert.equal(
    retirementNotice(bare, { now: BEFORE, statuses: live }).status,
    null,
  );
});

test("holders of a certification that retires are told to renew it before the date", () => {
  const before = retirementNotice(PROPS, { now: BEFORE, statuses: live });
  assert.equal(before.retired, false, "the retirement day itself still counts");
  assert.equal(
    before.lead,
    "Exam and its certification, Microsoft Certified: Old Expert, are being retired on February 1, 2027.",
  );
  assert.match(
    before.renewal,
    /can renew it now, do so before February 1, 2027/,
  );
  assert.match(before.closing, /Microsoft Learn always takes a while/);
  assert.deepEqual(before.replacement, {
    before: "It will be replaced by ",
    href: "/certs/azure/az-901/",
    label: "AZ-901: The New Exam",
  });

  const after = retirementNotice(PROPS, { now: AFTER, statuses: live });
  assert.equal(after.retired, true);
  assert.match(after.lead, /were retired on February 1, 2027\.$/);
  assert.match(after.renewal, /can no longer be renewed/);
  assert.equal(after.replacement.before, "It was replaced by ");
  assert.equal(after.closing, null);
});

test("when only the exam retires, the notice says that renewal stays possible and gives no other advice", () => {
  const props = { ...PROPS, certRetires: false };
  const before = retirementNotice(props, { now: BEFORE, statuses: live });
  assert.equal(
    before.lead,
    "The exam is being retired on February 1, 2027. The certification will remain, meaning you can renew it if you already have it.",
  );
  assert.equal(before.renewal, null);
  assert.match(
    retirementNotice(props, { now: AFTER, statuses: live }).lead,
    /^The exam was retired on February 1, 2027\. The certification remains,/,
  );
});

test("a custom note replaces the closing sentence, also after the retirement", () => {
  for (const now of [BEFORE, AFTER])
    assert.equal(
      retirementNotice({ ...PROPS, note: "Ask us." }, { now, statuses: live })
        .closing,
      "Ask us.",
    );
});

test("the Markdown copy of a page shows the same sentences", async () => {
  const copy = await serializeMdx(
    [
      "<RetirementBanner",
      '  retireDate="February 1, 2099"',
      "  certRetires={true}",
      '  certificationName="Microsoft Certified: Old Expert"',
      '  replacementCode="ZZ-999"',
      '  replacementArea="azure"',
      '  replacementCertification="Microsoft Certified: New Expert"',
      "/>",
      "",
    ].join("\n"),
  );
  const notice = retirementNotice({
    retireDate: "February 1, 2099",
    certRetires: true,
    certificationName: "Microsoft Certified: Old Expert",
    replacementCode: "ZZ-999",
    replacementArea: "azure",
    replacementCertification: "Microsoft Certified: New Expert",
  });
  for (const sentence of [notice.lead, notice.status, notice.renewal])
    assert.ok(copy.includes(sentence), sentence);
});

test("no exam page types the beta state of a replacement by hand", () => {
  const docs = join(root, "src", "content", "docs");
  for (const area of readdirSync(docs, { withFileTypes: true })) {
    if (!area.isDirectory()) continue;
    for (const name of readdirSync(join(docs, area.name))) {
      if (!name.endsWith(".mdx")) continue;
      const text = readFileSync(join(docs, area.name, name), "utf8");
      if (!text.includes("<RetirementBanner")) continue;
      assert.doesNotMatch(
        text,
        /betaNote=|replacement is in beta/i,
        `${area.name}/${name}: RetirementBanner says it by itself while the replacement carries the BETA badge`,
      );
    }
  }
});
