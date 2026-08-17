#!/usr/bin/env node
/**
 * The chaos tiers CI runs must be the chaos tiers the repo has.
 *
 * `npm run test:fault` chains one `test:fault:run` per package that owns a tier, and
 * the CI step re-lists them by hand. The two drifted: the AI package's tier was added
 * to the root chain and never to the workflow, so for the whole of its life it ran
 * only on a maintainer's machine, and the CI step it was supposed to be part of went
 * green without it. Nothing could notice, because a list nobody compares is not a
 * list, it is two lists.
 *
 * So this compares them, in both directions. A tier in the root chain and not in CI
 * is a tier CI does not run; a tier in CI and not in the chain is a step invoking a
 * script that may not exist.
 *
 * It also pins REQUIRE_FAULT_INFRA on the step. Those specs self-skip when Postgres
 * or Redis is unreachable, which on a job that provisions both is not kindness but a
 * silent pass, and the flag is what turns it back into a failure.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const NAME = 'check-chaos-tiers-in-ci'

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')

const problems = []

/** Workspaces named by a `test:fault:run --workspace <name>` invocation in a string. */
function faultWorkspaces(text) {
  return [...text.matchAll(/test:fault:run\s+--workspace\s+(\S+)/g)].map((m) => m[1])
}

const chained = faultWorkspaces(pkg.scripts?.['test:fault'] ?? '')

// The chaos step, from its name to the start of the next step at the same indent.
const stepAt = workflow.indexOf('- name: Test (fault injection)')
if (stepAt < 0) problems.push('the workflow no longer has a "Test (fault injection)" step')
const rest = stepAt < 0 ? '' : workflow.slice(stepAt + 1)
const nextStepAt = rest.search(/\n {6}- name:/)
const step = stepAt < 0 ? '' : rest.slice(0, nextStepAt < 0 ? undefined : nextStepAt)

const inCi = faultWorkspaces(step)

// Anti-inert, both sides. Either list going empty would make the comparison below
// pass while proving nothing, which is the exact failure this guard is about.
if (chained.length === 0) problems.push('the root `test:fault` script chains no tier')
if (inCi.length === 0 && stepAt >= 0) problems.push('the CI chaos step invokes no tier')

for (const ws of chained) {
  if (!inCi.includes(ws)) problems.push(`\`${ws}\` has a chaos tier the CI step never runs`)
}
for (const ws of inCi) {
  if (!chained.includes(ws)) problems.push(`CI runs a chaos tier for \`${ws}\`, absent from the root chain`)
}

if (stepAt >= 0 && !/REQUIRE_FAULT_INFRA:\s*'?1'?/.test(step)) {
  problems.push(
    'the CI chaos step does not set REQUIRE_FAULT_INFRA=1; on a job with Postgres and Redis, ' +
      'a self-skip is a false green'
  )
}

if (problems.length > 0) {
  console.error(`${NAME}: FAILED`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}

console.log(
  `${NAME}: OK (${chained.length} chaos tier(s) chained and run in CI, fail-loud on a skip).`
)
