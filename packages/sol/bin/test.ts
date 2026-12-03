import { fileURLToPath } from 'node:url'
import { runUnitSuite } from '../tests/helpers/runner_entries.js'
import { guaranteeGlobs } from '../tests/helpers/guarantees.js'
import { resolveOrderedSpecFiles } from '../tests/helpers/spec_order.js'
import {
  auditSuite,
  everySpecFile,
  COVERED_GUARANTEES,
  INTEGRATION_SUITE,
  UNIT_SUITE,
} from '../tests/helpers/suite.js'

// The unit and architectural specs run as a test environment. Without this NODE_ENV is unset, which
// the kernel's resolution-safety reads treat as fail-closed like production, so a fixture config
// with a client-controlled strategy would hard-fail in the ambient env. `??=` respects an env set
// by CI.
process.env.NODE_ENV ??= 'test'

const cwd = fileURLToPath(new URL('..', import.meta.url))
const globs = guaranteeGlobs(UNIT_SUITE).unit

// THE AUDIT RUNS BEFORE THE SUITE, and it is the only thing that pins WHAT is about to run rather
// than only that something did. `tests/helpers/suite.ts` carries the measurement that produced it:
// deleting a whole guarantee's directory left `npm test` and `npm run check` both green.
const selected = (await resolveOrderedSpecFiles(globs, cwd)).map((url) => fileURLToPath(url))
// THE ORPHAN RULE READS BOTH SUITES AS OF 2026-12-03 AND THE GUARANTEE RULE READS THIS ONE.
// `claimed` is the union, because an `@integration` spec is selected by the other runner and is not
// an orphan; `selected` stays this run's own, because the guarantee rule is about a `unit/` leaf
// having a spec and the integration globs can say nothing about that. Passing one set for both
// would have made every `npm test` refuse the moment the integration tier had its first file,
// which is a true statement about this run and the wrong finding. What stops the union from
// excusing a spec nobody runs is the suite rule below it: a declared suite that selects nothing is
// itself a problem, reported on every run of either entry.
const integrationGlobs = guaranteeGlobs(INTEGRATION_SUITE).integration
const integrationSelected = (await resolveOrderedSpecFiles(integrationGlobs, cwd)).map((url) =>
  fileURLToPath(url)
)
const problems = auditSuite({
  allSpecs: await everySpecFile(cwd),
  selected,
  claimed: [...selected, ...integrationSelected],
  required: COVERED_GUARANTEES,
  suites: [{ name: 'integration', selected: integrationSelected, globs: integrationGlobs }],
})
if (problems.length > 0) {
  // `sol harness note:` and NOT `sol test harness:`, which is root 13 of the round of 2026-11-07:
  // the tally line's marker is how a RUN is counted when the exit code cannot be read, and this
  // line made `grep -c` answer two for one run. The tally owns that marker alone now.
  console.error('sol harness note: the suite about to run is not the suite this package declares.')
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}

// Unit plus architectural specs (the no-DB, source harness). The globs and the Japa config live in
// the harness so every package's unit runner collapses to one identical line; see runUnitSuite.
// Imported from SOURCE (not from a build) so the fast unit loop still needs no build step.
runUnitSuite(UNIT_SUITE)
