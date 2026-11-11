#!/usr/bin/env node
// check-ai-invariant-12: the I12 structural guard for the AI satellite.
//
// I12 (packages/ai/ARCHITECTURE.md): "A capability the manifest advertises as `enforce`
// is decided by the module its descriptor names, and that module is reached from the
// single guard emission site. No capability is ever advertised but unenforced."
//
// This is the guard that keeps the regulation-as-data engine honest. The failure it
// exists to prevent is not a crash and not a leak: it is an operator reading a
// generated compliance matrix, seeing a control listed against a citation, and
// believing traffic is being refused when nothing is checking. That belief is worse
// than having configured nothing at all, because nothing at all is visibly nothing.
//
// It is also the exact failure a future edit produces by accident. Publishing a
// capability id is one line in a data table; deciding it is a function somewhere else.
// Adding the first without the second reads as progress in a diff, passes every test
// that does not know the id exists, and ships a control that is pure decoration.
//
// Four rules, each closing a different way in:
//
//   1. Every `enforce` descriptor names a `boundAt` file that exists. A capability
//      pointing at a moved or deleted module is unenforced from the next refactor on.
//   2. Every `enforce` descriptor's id appears in that file. The dispatch table is
//      keyed by literal id, so absence means nothing decides it.
//   3. The decided set and the advertised `enforce` set are EQUAL. One direction
//      catches an advertised-but-unenforced capability; the other catches a decider
//      for an id the manifest never published, which would be enforcement an operator
//      cannot see, discover, or write a profile against.
//   4. The deciding module is imported by the single guard emission site, directly or
//      through the request-path module that is. A decision that never reaches a refusal
//      is an opinion.
//
// Pure auditor exported for a focused unit test; the runner reads the real files.

import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const PKG = 'packages/ai'
const MANIFEST = 'src/compliance/capabilities.ts'
const EVALUATOR = 'src/compliance/evaluate.ts'
/** The single `guard.ai_residency_denied` emission site: where a refusal actually happens. */
const GATE = 'src/services/residency_gate.ts'

/** Files that must exist for this guard to mean anything. A move must be loud, not silent. */
const PINNED = [MANIFEST, EVALUATOR, GATE]

/**
 * Parse the manifest's descriptors without importing TypeScript.
 *
 * A regex over a hand-written data table is a real trade-off, so it is made safe in one
 * direction: a descriptor this cannot parse is reported as a problem rather than
 * skipped. A guard that quietly sees fewer entries than exist is the same class of bug
 * it was written to catch.
 */
export function parseManifest(source) {
  const problems = []
  const descriptors = []

  const idListMatch = source.match(/export const AI_CAPABILITY_IDS = \[([\s\S]*?)\] as const/)
  if (!idListMatch) {
    problems.push(`${MANIFEST}: AI_CAPABILITY_IDS is not declared in the expected shape`)
    return { descriptors, publishedIds: [], problems }
  }
  const publishedIds = [...idListMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1])

  const body = source.slice(source.indexOf('export const AI_CAPABILITY_MANIFEST'))
  // Each entry opens with `id:` and carries `kind:` and `boundAt:` before the next one.
  const entries = [...body.matchAll(/\n\s{4}id:\s*'([^']+)',([\s\S]*?)(?=\n\s{4}id:\s*'|\n\]\n)/g)]
  if (entries.length === 0) {
    problems.push(`${MANIFEST}: AI_CAPABILITY_MANIFEST parsed to zero descriptors`)
  }
  for (const [, id, rest] of entries) {
    const kind = rest.match(/\n\s+kind:\s*'(enforce|attest)'/)
    const boundAt = rest.match(/\n\s+boundAt:\s*'([^']+)'/)
    if (!kind || !boundAt) {
      problems.push(
        `${MANIFEST}: descriptor "${id}" is missing a parseable kind or boundAt; this guard cannot ` +
          `verify it, which it treats as a failure rather than as a pass`
      )
      continue
    }
    descriptors.push({ id, kind: kind[1], boundAt: boundAt[1] })
  }
  return { descriptors, publishedIds, problems }
}

/** The enforce ids the evaluator's dispatch table actually decides. */
export function parseDeciders(source) {
  const table = source.match(/const DECIDERS: Record<[\s\S]*?\n\}\n/)
  if (!table) return null
  // Keys at the table's own indentation level, quoted, followed by a colon.
  return [...table[0].matchAll(/\n {2}'([^']+)':/g)].map((m) => m[1])
}

/**
 * @param files map of repo-relative path to source text (must include PINNED)
 */
export function auditCapabilityBinding(files) {
  const problems = []

  for (const rel of PINNED) {
    if (typeof files[`${PKG}/${rel}`] !== 'string') {
      problems.push(
        `${PKG}/${rel} is missing; I12 pins this path, so a move must update this guard rather than ` +
          `silently disable it`
      )
    }
  }
  if (problems.length > 0) return problems

  const manifestSource = files[`${PKG}/${MANIFEST}`]
  const evaluatorSource = files[`${PKG}/${EVALUATOR}`]
  const gateSource = files[`${PKG}/${GATE}`]

  const { descriptors, publishedIds, problems: parseProblems } = parseManifest(manifestSource)
  problems.push(...parseProblems)

  // Every descriptor is in the published id list, and vice versa. A descriptor for an
  // unpublished id would not typecheck, but a published id with no descriptor would,
  // and it would be an id a profile may cite that nothing describes or decides.
  const described = new Set(descriptors.map((d) => d.id))
  for (const id of publishedIds) {
    if (!described.has(id)) {
      problems.push(
        `${MANIFEST}: "${id}" is in AI_CAPABILITY_IDS with no manifest descriptor; a profile could cite ` +
          `it and boot would accept it, with nothing describing or deciding it`
      )
    }
  }

  const enforce = descriptors.filter((d) => d.kind === 'enforce')

  // Rules 1 and 2.
  for (const descriptor of enforce) {
    const boundPath = `${PKG}/${descriptor.boundAt}`
    const source = files[boundPath]
    if (typeof source !== 'string') {
      problems.push(
        `${MANIFEST}: capability "${descriptor.id}" is advertised as enforce and names boundAt ` +
          `"${descriptor.boundAt}", which does not exist`
      )
      continue
    }
    if (!source.includes(`'${descriptor.id}'`)) {
      problems.push(
        `${boundPath} does not mention "${descriptor.id}", which the manifest advertises as ENFORCED ` +
          `and bound here; an advertised-but-unenforced capability reads as a live control in the ` +
          `generated matrix and refuses nothing`
      )
    }
  }

  // Rule 3.
  const decided = parseDeciders(evaluatorSource)
  if (decided === null) {
    problems.push(`${PKG}/${EVALUATOR}: the DECIDERS dispatch table is not in the expected shape`)
  } else {
    const decidedSet = new Set(decided)
    for (const descriptor of enforce) {
      if (!decidedSet.has(descriptor.id)) {
        problems.push(
          `${PKG}/${EVALUATOR}: no decider for "${descriptor.id}", which the manifest advertises as enforce`
        )
      }
    }
    const advertised = new Set(enforce.map((d) => d.id))
    for (const id of decided) {
      if (!advertised.has(id)) {
        problems.push(
          `${PKG}/${EVALUATOR}: decides "${id}", which the manifest does not advertise as enforce; ` +
            `enforcement an operator cannot discover is enforcement they cannot write a profile against`
        )
      }
    }
  }

  // Rule 4.
  if (!/from '\.\.\/compliance\//.test(gateSource)) {
    problems.push(
      `${PKG}/${GATE} does not import the compliance modules; the enforced capabilities are decided ` +
        `somewhere that never emits guard.ai_residency_denied, so a refusal is an opinion`
    )
  }

  return problems
}

function run() {
  const files = {}
  const wanted = new Set(PINNED)
  // Every boundAt a descriptor names, so rule 1 can report a missing file rather than
  // crash on reading it.
  const manifestPath = join(repoRoot, PKG, MANIFEST)
  if (existsSync(manifestPath)) {
    const { descriptors } = parseManifest(readFileSync(manifestPath, 'utf8'))
    for (const d of descriptors) wanted.add(d.boundAt)
  }
  for (const rel of wanted) {
    const abs = join(repoRoot, PKG, rel)
    if (existsSync(abs)) files[`${PKG}/${rel}`] = readFileSync(abs, 'utf8')
  }

  const problems = auditCapabilityBinding(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-12: ${problems.length} I12 (capability binding) violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const { descriptors } = parseManifest(files[`${PKG}/${MANIFEST}`])
  const enforced = descriptors.filter((d) => d.kind === 'enforce').length
  console.log(
    `check-ai-invariant-12: OK (${descriptors.length} capabilities published, ${enforced} advertised as ` +
      `enforce and every one of them decided at the seam its descriptor names).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
