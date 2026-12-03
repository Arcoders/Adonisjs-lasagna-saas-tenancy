import { fileURLToPath } from 'node:url'
import { runIntegrationSuite } from '../tests/helpers/integration_runner.js'
import { guaranteeGlobs } from '../tests/helpers/guarantees.js'
import { resolveOrderedSpecFiles } from '../tests/helpers/spec_order.js'
import {
  auditSuite,
  everySpecFile,
  COVERED_GUARANTEES,
  INTEGRATION_SUITE,
  UNIT_SUITE,
} from '../tests/helpers/suite.js'

// The same `NODE_ENV` line `bin/test.ts` carries and for the same reason: unset, the kernel's
// resolution-safety reads treat the ambient environment as fail-closed like production.
process.env.NODE_ENV ??= 'test'

const cwd = fileURLToPath(new URL('..', import.meta.url))

// THE AUDIT RUNS HERE TOO, over BOTH suites, which is the half that makes the widening of
// `unselectedSpecs` safe. The unit entry asks the same question from the other side, so a spec that
// no suite selects is a refusal whichever runner a person types, and an integration tier whose
// globs select nothing is a refusal rather than a quiet zero.
const unitSelected = (await resolveOrderedSpecFiles(guaranteeGlobs(UNIT_SUITE).unit, cwd)).map(
  (url) => fileURLToPath(url)
)
const integrationSelected = (
  await resolveOrderedSpecFiles(guaranteeGlobs(INTEGRATION_SUITE).integration, cwd)
).map((url) => fileURLToPath(url))

const problems = auditSuite({
  allSpecs: await everySpecFile(cwd),
  selected: integrationSelected,
  claimed: [...unitSelected, ...integrationSelected],
  required: [],
  suites: [
    {
      name: 'integration',
      selected: integrationSelected,
      globs: guaranteeGlobs(INTEGRATION_SUITE).integration,
    },
  ],
})
if (problems.length > 0) {
  // `sol harness note:` and not the tally's marker, for the reason `bin/test.ts` carries: the tally
  // marker is how a run is counted and must appear once.
  console.error('sol harness note: the suite about to run is not the suite this package declares.')
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}

// `required: []` ABOVE AND NOT `COVERED_GUARANTEES`, which is a decision rather than an omission.
// That list is about the `@guarantees/<name>/unit/` tree and the rule is that a guarantee declared
// covered has a UNIT spec; asking it of an integration run would report `isolation` and `behavior`
// missing on every run of this tier, which is true of these globs and says nothing about coverage.
// The import stays so the two entries read as one pair and a reader sees which list each one uses.
void COVERED_GUARANTEES

await runIntegrationSuite(INTEGRATION_SUITE)
