// The data behind the examples in the tests of the Certification Roadmap and the Certification Poster.
//
// An example shows a rule on certain certifications ("after AZ-104, AZ-305 is the next step"). On the live data it
// would fail whenever the maintainers change a level or a label, or when one of its exams retires, although nothing
// is wrong. The examples therefore read a frozen copy, tests/fixtures/cert-sample.json; the rules that have to hold
// for any data are checked on the live files.
//
// To freeze the data of today again (when the shape of a data file changes):
//   node tests/scripts/helpers/cert-sample.mjs --write
// The examples whose certifications changed since then fail afterwards: correct them in the same change.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadCertPoster } from "../../../src/utils/cert-poster-data.mjs";
import { certNextSteps } from "../../../src/utils/cert-poster.mjs";
import { examNextSteps } from "../../../src/utils/cert-relations.mjs";
import { withOneCertification } from "../../../src/utils/cert-roadmap-one.mjs";
import {
  activePrerequisitesMap,
  certificationTitles,
  examCodesOf,
  examTiers,
  readPlan,
  readRelations,
  withHeldResults,
  withTitles,
} from "../../../src/utils/cert-roadmap.mjs";

const root = resolve(import.meta.dirname, "../../..");
const file = resolve(root, "tests/fixtures/cert-sample.json");

if (
  process.argv[1] === import.meta.filename &&
  process.argv.includes("--write")
) {
  const firstSentence = (text) =>
    /^.*?[.!?](?=\s+[A-Z]|$)/s.exec(text)?.[0] ?? text;
  const { levels, rules, areas, relations } = readRelations(root);
  const sample = {
    _readme:
      "Frozen data for the examples of the roadmap and poster tests; not what the site shows. Written by tests/scripts/helpers/cert-sample.mjs --write.",
    relations: {
      levels: Object.fromEntries(
        Object.entries(levels).map(([level, { name, lead }]) => [
          level,
          { name, lead },
        ]),
      ),
      rules,
      areas,
      relations: relations.map(({ unreviewed: _, ...relation }) => ({
        ...relation,
        text: firstSentence(relation.text),
      })),
    },
    certifications: loadCertPoster(root).certifications.map(
      ({
        focus: _,
        learnUrl: _url,
        products: _products,
        partner: _partner,
        ...cert
      }) => cert,
    ),
    roadmap: JSON.parse(
      readFileSync(resolve(root, "src/data_files/cert-roadmap.json"), "utf8"),
    ),
    titles: Object.fromEntries(certificationTitles(root)),
    tiers: examTiers(examCodesOf(readPlan(root)), root),
    prerequisites: activePrerequisitesMap(root),
  };
  writeFileSync(file, `${JSON.stringify(sample, null, 1)}\n`);
}

const sample = JSON.parse(readFileSync(file, "utf8"));

/** The poster's certifications (loadCertPoster). */
export const sampleCertifications = sample.certifications;
/** The tier of each exam (examTiers). */
export const sampleTiers = sample.tiers;
/** The prerequisites of the Expert exams (activePrerequisitesMap). */
export const samplePrerequisites = sample.prerequisites;

const titles = new Map(Object.entries(sample.titles));
const { oneCertification, nextStepButtons, ...questions } = sample.roadmap;

/** The learning plan, put together as readPlan does. */
export const samplePlan = withHeldResults(
  withTitles(
    {
      ...questions,
      nextSteps: examNextSteps(
        sample.relations,
        sampleCertifications,
        nextStepButtons,
      ),
    },
    titles,
  ),
);
/** The whole roadmap with the short route, as readRoadmap puts it together. */
export const sampleRoadmap = withOneCertification(
  samplePlan,
  oneCertification,
  {
    titles,
    experts: new Set(Object.keys(samplePrerequisites)),
  },
);
/** What comes next after each certification of the poster (certNextSteps). */
export const sampleNextSteps = certNextSteps(
  sampleCertifications,
  samplePlan.nextSteps,
);
