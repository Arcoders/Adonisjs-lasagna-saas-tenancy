#!/usr/bin/env node
/**
 * The optional tiers CI runs must be the optional tiers the repo has.
 *
 * A package can own a tier that is not part of any gating run: the chaos tier
 * (`@integration/fault_injection`) and the evaluation tier (`@integration/evals`).
 * Each is chained from a root script that names one workspace per owner, and the
 * CI step re-lists them by hand. The two drifted once already: the AI package's
 * chaos tier was added to the root chain and never to the workflow, so for the
 * whole of its life it ran only on a maintainer's machine and the CI step it was
 * supposed to be part of went green without it. Nothing could notice, because a
 * list nobody compares is not a list, it is two lists.
 *
 * So this compares them, in both directions, for EVERY optional tier. It is one
 * table rather than one file per tier: the second tier arrived within a year of
 * the first, and a copied guard is a guard that gets fixed in one copy.
 *
 * It also pins each tier's fail-loud env var on its step, and the two tiers want
 * OPPOSITE things there — which is the part worth reading before editing:
 *
 *  - The chaos step MUST set `REQUIRE_FAULT_INFRA=1`. That job provisions
 *    Postgres and Redis, so a self-skip there is not kindness, it is a silent
 *    pass, and the flag turns it back into a failure.
 *  - The evaluation step MUST NOT set `REQUIRE_EVAL_SET=1`. Its corpus is
 *    git-ignored and its provider key costs money, so that tier ALWAYS skips in
 *    this repository's CI. Arming the gate would make CI permanently red. The
 *    step still earns its place: it proves the runner boots, the glob matches and
 *    the corpus loader parses, which is exactly what breaks between the rare runs
 *    that have a corpus.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const NAME = 'check-optional-tiers-in-ci'

/**
 * One non-gating tier: the root script that chains it, the per-package script it
 * invokes, the CI step that re-lists it, and what its fail-loud gate must do
 * there.
 */
const TIERS = [
  {
    label: 'chaos',
    rootScript: 'test:fault',
    runScript: 'test:fault:run',
    stepName: '- name: Test (fault injection)',
    env: 'REQUIRE_FAULT_INFRA',
    // The job provisions the infrastructure, so a skip is a false green.
    envMustBeSet: true,
  },
  {
    label: 'evaluation',
    rootScript: 'test:evals',
    runScript: 'test:evals:run',
    stepName: '- name: Test (model evaluation)',
    env: 'REQUIRE_EVAL_SET',
    // The corpus is git-ignored and the key costs money, so this tier always
    // skips here. Arming the gate would fail every run forever.
    envMustBeSet: false,
  },
]

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')

const problems = []

/** Workspaces named by a `<script> --workspace <name>` invocation in a string. */
function workspacesRunning(text, runScript) {
  const pattern = new RegExp(`${runScript.replace(/:/g, '\\:')}\\s+--workspace\\s+(\\S+)`, 'g')
  return [...text.matchAll(pattern)].map((m) => m[1])
}

/** The body of a workflow step, from its name to the next step at the same indent. */
function stepBody(stepName) {
  const at = workflow.indexOf(stepName)
  if (at < 0) return null
  const rest = workflow.slice(at + 1)
  const next = rest.search(/\n {6}- name:/)
  return next < 0 ? rest : rest.slice(0, next)
}

for (const tier of TIERS) {
  const chained = workspacesRunning(pkg.scripts?.[tier.rootScript] ?? '', tier.runScript)
  const step = stepBody(tier.stepName)

  if (step === null) {
    problems.push(`the workflow has no "${tier.stepName.replace('- name: ', '')}" step`)
    continue
  }
  const inCi = workspacesRunning(step, tier.runScript)

  // Anti-inert, both sides. Either list going empty would make the comparison
  // below pass while proving nothing, which is the exact failure this is about.
  if (chained.length === 0) {
    problems.push(`the root \`${tier.rootScript}\` script chains no ${tier.label} tier`)
  }
  if (inCi.length === 0) {
    problems.push(`the CI ${tier.label} step invokes no tier`)
  }

  for (const ws of chained) {
    if (!inCi.includes(ws)) {
      problems.push(`\`${ws}\` has a ${tier.label} tier the CI step never runs`)
    }
  }
  for (const ws of inCi) {
    if (!chained.includes(ws)) {
      problems.push(`CI runs a ${tier.label} tier for \`${ws}\`, absent from the root chain`)
    }
  }

  const armed = new RegExp(`${tier.env}:\\s*'?(1|true)'?`).test(step)
  if (tier.envMustBeSet && !armed) {
    problems.push(
      `the CI ${tier.label} step does not set ${tier.env}=1; on a job that provides what ` +
        `the tier needs, a self-skip is a false green`
    )
  }
  if (!tier.envMustBeSet && armed) {
    problems.push(
      `the CI ${tier.label} step sets ${tier.env}; that tier's inputs are not in this ` +
        `repository, so arming its gate makes every run fail. It runs here to prove the ` +
        `tier still loads and skips cleanly, nothing more`
    )
  }
}

// Anti-inert on the table itself: a TIERS list that lost its rows would report a
// clean run having compared nothing at all.
if (TIERS.length === 0) problems.push('the TIERS table is empty, so this guard checks nothing')

if (problems.length > 0) {
  console.error(`${NAME}: FAILED`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}

console.log(
  `${NAME}: OK (${TIERS.length} optional tier(s) chained and run in CI, each with the ` +
    `fail-loud posture its inputs allow).`
)
