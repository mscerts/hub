// Runs the tests of one file side by side instead of one after the other.
//
// node --test runs the files of the suite in parallel, but the top-level tests of
// one file one at a time, so the suite lasts as long as its slowest file. The
// monitors' test files run their script end to end against a local server in
// almost every test (well over a minute each, one at a time). Their tests are
// independent: each has its own sandbox folder, server on a free port and child
// process, and nothing at module level is changed by a test.
//
// Usage, in place of `import test from "node:test"`:
//
//   import { concurrentTests } from "./helpers/concurrent-tests.mjs";
//   const { test, register } = concurrentTests("new exam monitor");
//   test("...", async () => { ... });   // as before
//   register();                          // last line of the file
//
// `test` collects the arguments of each test; `register` adds them all to one
// describe block that runs them side by side, one per core and at least 4 (the
// GitHub runner has 4). A file that collects tests and never registers them fails
// the run instead of passing with no tests.
//
// `test.serial` is node's own test: it runs at once, one at a time, before the
// side-by-side block starts. It is for a test that measures time (a request
// timeout of a few hundred milliseconds), which a busy machine would turn into a
// failure.
import { availableParallelism } from "node:os";
import { describe, test as nodeTest } from "node:test";

export const CONCURRENCY = Math.max(4, availableParallelism());

/**
 * @param {string} name the name of the describe block the tests run in
 * @param {{ concurrency?: number }} [options]
 */
export function concurrentTests(name, { concurrency = CONCURRENCY } = {}) {
  const cases = [];
  let registered = false;
  process.once("beforeExit", () => {
    if (!registered && cases.length > 0) {
      console.error(
        `${name}: ${cases.length} test(s) were collected but register() was never called, so none of them ran`,
      );
      process.exitCode = 1;
    }
  });
  const test = (...args) => {
    if (registered) throw new Error(`${name}: test() after register()`);
    cases.push(args);
  };
  test.serial = nodeTest;
  return {
    test,
    register() {
      registered = true;
      describe(name, { concurrency }, () => {
        for (const args of cases) nodeTest(...args);
      });
    },
    get count() {
      return cases.length;
    },
  };
}
