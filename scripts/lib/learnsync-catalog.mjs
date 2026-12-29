/**
 * learnsync's two catalogs, for the checks that compare the titles on our courses with Learn's (course-ended-pages.mjs,
 * course-titles.mjs, `course-file.mjs validate`): the documentation pages ([{ url, title }]) and the training modules
 * ([{ path, title }]). Read from a checkout (LEARNSYNC_DIR), else from the raw files on GitHub, tried three times.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

const RAW = "https://raw.githubusercontent.com/mscerts/learnsync/main/data";

async function readFile(name, { env, fetchImpl }) {
  if (env.LEARNSYNC_DIR)
    return JSON.parse(
      readFileSync(join(env.LEARNSYNC_DIR, "data", name), "utf8"),
    );
  const url = `${env.LEARNSYNC_RAW || RAW}/${name}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(90_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (error) {
      if (attempt === 3) throw new Error(`${url}: ${error.message}`);
      await new Promise((done) =>
        setTimeout(done, Number(env.RETRY_DELAY_MS ?? 5000)),
      );
    }
  }
}

/** { docs, modules }. */
export async function readCatalogs({ env, fetchImpl = globalThis.fetch }) {
  const docs = await readFile("docs-catalog.json", { env, fetchImpl });
  const { modules } = await readFile("learn-catalog.json", { env, fetchImpl });
  return { docs, modules };
}
