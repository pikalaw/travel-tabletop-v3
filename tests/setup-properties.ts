/**
 * Every property test (fast-check) logs its failures, so a failure seen once can be played again.
 *
 * A failing property throws fast-check's usual message (seed, path, counterexample), and also writes
 * them, with the test's name and the error, to test-failures/properties.jsonl (git-ignored: Playwright
 * clears test-results/). To replay one exactly:
 *   FC_SEED=<seed> FC_PATH=<path> npx vitest run <file> -t "<test name>"
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import fc from 'fast-check';
import { expect } from 'vitest';

const seed = process.env.FC_SEED;
const path = process.env.FC_PATH;

fc.configureGlobal({
  ...(seed ? { seed: Number(seed) } : {}),
  ...(path ? { path } : {}),
  reporter(run) {
    if (!run.failed) return;
    const message = fc.defaultReportMessage(run) ?? 'Property failed';
    const { currentTestName, testPath } = expect.getState();
    const error = run.errorInstance instanceof Error ? `${run.errorInstance.message}\n${run.errorInstance.stack ?? ''}` : String(run.errorInstance);
    mkdirSync('test-failures', { recursive: true });
    appendFileSync('test-failures/properties.jsonl', `${JSON.stringify({
      at: new Date().toISOString(), file: testPath, test: currentTestName, seed: run.seed, path: run.counterexamplePath,
      counterexample: run.counterexample, replay: `FC_SEED=${run.seed} FC_PATH=${run.counterexamplePath} npx vitest run ${testPath ?? ''} -t "${currentTestName?.split(' > ').pop() ?? ''}"`, error: error.slice(0, 6000),
    })}\n`);
    throw new Error(message);
  },
});
