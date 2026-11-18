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
// WHAT CHANGED WITH G3, AND WHAT THIS GUARD IS NOW WORTH. Until the decider tables were
// merged, this guard's subject was the seven `enforce` ids and the evaluator's own
// `DECIDERS` table, while sixteen `attest` descriptors all named `attest.ts` as their
// `boundAt` and ten of them were decided by a switch in it that no rule here read. So
// rules 1 and 2 were checking that `evaluate.ts` mentions the ids `evaluate.ts` decides,
// which is nearly a tautology, and the report half was unguarded. The subject is now
// every descriptor carrying `decidedBy: 'library'`, all fourteen, against the one table
// in `deciders.ts` that both the gate and the report call.
//
// AND THE COMPILER NOW REFUSES MOST OF WHAT RULE 3 LOOKS FOR, which is worth saying out
// loud so nobody reads a green run here as the only thing standing. `CapabilityDescriptor`
// is a union whose three arms partition the published ids: the `enforce` arm's `id` is an
// `EnforceCapabilityId`, the library-decided `attest` arm's is an
// `AttestedLibraryCapabilityId`, and the host arm's is `Exclude<CapabilityId,
// DecidedCapabilityId>`. Filing a decided id as `decidedBy: 'host'` therefore does not
// compile, and `CAPABILITY_DECIDERS` being a `Record` over the union means a missing
// decider does not compile either. `10-compliance-erasure.md` G3 expected a source scan
// to carry that whole job, on the correct measurement that `AI_CAPABILITY_MANIFEST` is
// not `as const`; the conclusion was too weak, because the union can constrain the
// manifest instead of being projected out of it.
//
// What is left for this guard is the residue a type cannot see, and it is real:
//
//   - A cast or a suppression comment in the manifest. `as CapabilityDescriptor[]`, a
//     single `as never`, or a `@ts-expect-error` over one descriptor buys back every
//     shape the union forbids, and the build stays green. This guard reads the shipped
//     TEXT, so it still sees the data as written.
//   - `npm run check` runs guards as plain node (`check.mjs:85`), so this runs where no
//     typechecker does, including on a tree somebody has not built.
//   - The boundAt half, which no type expresses at all: that the module a descriptor
//     names is the module that actually carries its id.
//
// FIVE RULES, each closing a different way in:
//
//   1. Every descriptor names a `boundAt` file that exists. A capability pointing at a
//      moved or deleted module is unenforced from the next refactor on.
//   2. Every LIBRARY-DECIDED descriptor's id appears in the file it names. The table is
//      keyed by literal id, so absence means nothing decides it. Host-evidenced
//      descriptors are exempt BY CONSTRUCTION and the exemption is stated rather than
//      quiet: their `boundAt` names the module that renders their `info` line, not one
//      that decides them, so there is no id for it to carry. Rule 5 holds that path.
//   3. The decided set and the advertised library-decided set are EQUAL. One direction
//      catches an advertised-but-unjudged capability; the other catches a decider for an
//      id the manifest does not file as library-decided, which would be enforcement an
//      operator cannot see, discover, or write a profile against.
//   4. The deciding module is imported by the single guard emission site, directly or
//      through the request-path module that is. A decision that never reaches a refusal
//      is an opinion.
//   5. Every host-evidenced descriptor carries a non-empty `hostResponsibility`. The
//      type requires the field on that arm; what the type cannot require is that it says
//      anything, and an empty string is a line item naming no owner, which is the quiet
//      disappearance the field exists to prevent.
//
// Pure auditor exported for a focused unit test; the runner reads the real files.

import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const PKG = 'packages/ai'
const MANIFEST = 'src/compliance/capabilities.ts'
const DECIDERS = 'src/compliance/deciders.ts'
const ATTESTER = 'src/compliance/attest.ts'
/** The single `guard.ai_residency_denied` emission site: where a refusal actually happens. */
const GATE = 'src/egress/residency_gate.ts'

/** Files that must exist for this guard to mean anything. A move must be loud, not silent. */
const PINNED = [MANIFEST, DECIDERS, ATTESTER, GATE]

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
  // Each entry opens with `id:` and carries `kind:`, `decidedBy:` and `boundAt:` before
  // the next one.
  const entries = [...body.matchAll(/\n\s{4}id:\s*'([^']+)',([\s\S]*?)(?=\n\s{4}id:\s*'|\n\]\n)/g)]
  if (entries.length === 0) {
    problems.push(`${MANIFEST}: AI_CAPABILITY_MANIFEST parsed to zero descriptors`)
  }
  for (const [, id, rest] of entries) {
    const kind = rest.match(/\n\s+kind:\s*'(enforce|attest)'/)
    const decidedBy = rest.match(/\n\s+decidedBy:\s*'(library|host)'/)
    const boundAt = rest.match(/\n\s+boundAt:\s*'([^']+)'/)
    if (!kind || !decidedBy || !boundAt) {
      problems.push(
        `${MANIFEST}: descriptor "${id}" is missing a parseable kind, decidedBy or boundAt; this ` +
          `guard cannot verify it, which it treats as a failure rather than as a pass`
      )
      continue
    }
    // A `hostResponsibility` may be absent, and its absence is only a violation on the
    // host arm, which rule 5 decides. Captured here so the rule has something to read.
    //
    // `\s*` crosses the newline on purpose: most of these values are multi-line string
    // concatenations whose first chunk sits on the line below the key. Capturing that
    // first chunk is enough for rule 5, which asks whether the sentence says anything,
    // not what the whole of it says.
    //
    // BOTH quote styles, and the first run of this rule is why. Two of the nine
    // host-evidenced descriptors open their sentence with a double-quoted chunk, because
    // the sentence contains an apostrophe, and a single-quote-only pattern reported them
    // as naming no owner while they name one in the line directly below the key. A guard
    // that reads one spelling of a string is a guard that reports on its own parser.
    const responsibility = rest.match(/\n\s+hostResponsibility:\s*(?:'([^']*)'|"([^"]*)")/)
    descriptors.push({
      id,
      kind: kind[1],
      decidedBy: decidedBy[1],
      boundAt: boundAt[1],
      responsibility: responsibility === null ? null : (responsibility[1] ?? responsibility[2]),
    })
  }
  return { descriptors, publishedIds, problems }
}

/**
 * The ids the shared decider table actually judges.
 *
 * Returns null rather than an empty list when the table is not in the expected shape,
 * because "I could not find the table" and "the table is empty" are different facts and
 * the caller reports them differently. That distinction is the R6 shape this bundle is
 * named after, in a guard.
 */
export function parseDeciders(source) {
  const table = source.match(/export const CAPABILITY_DECIDERS: Record<[\s\S]*?\n\}\n/)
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
  const decidersSource = files[`${PKG}/${DECIDERS}`]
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

  // An `enforce` capability decided by anyone but this library is a gate that cannot
  // run. The type has no spelling for it; this is the same statement over the shipped
  // text, for the cast that buys the spelling back.
  for (const descriptor of descriptors) {
    if (descriptor.kind === 'enforce' && descriptor.decidedBy !== 'library') {
      problems.push(
        `${MANIFEST}: "${descriptor.id}" is advertised as enforce and filed decidedBy ` +
          `"${descriptor.decidedBy}"; a gate that refuses traffic on a fact only the operator can ` +
          `establish is a gate that cannot run, and the descriptor union has no spelling for this, ` +
          `so reaching it means a cast or a suppression`
      )
    }
  }

  const library = descriptors.filter((d) => d.decidedBy === 'library')
  const hosted = descriptors.filter((d) => d.decidedBy === 'host')

  // Rules 1 and 2.
  for (const descriptor of descriptors) {
    const boundPath = `${PKG}/${descriptor.boundAt}`
    const source = files[boundPath]
    if (typeof source !== 'string') {
      problems.push(
        `${MANIFEST}: capability "${descriptor.id}" names boundAt "${descriptor.boundAt}", which ` +
          `does not exist`
      )
      continue
    }
    if (descriptor.decidedBy === 'library' && !source.includes(`'${descriptor.id}'`)) {
      problems.push(
        `${boundPath} does not mention "${descriptor.id}", which the manifest files as decided by ` +
          `this library and bound here; a capability nothing judges reads as a live control in the ` +
          `generated matrix and decides nothing`
      )
    }
  }

  // Rule 3, in both directions, over the library-decided set rather than the enforce set.
  const decided = parseDeciders(decidersSource)
  if (decided === null) {
    problems.push(
      `${PKG}/${DECIDERS}: the CAPABILITY_DECIDERS table is not in the expected shape; this guard ` +
        `reads it as text, so a reshape must update the guard rather than silently empty it`
    )
  } else {
    const decidedSet = new Set(decided)
    for (const descriptor of library) {
      if (!decidedSet.has(descriptor.id)) {
        problems.push(
          `${PKG}/${DECIDERS}: no decider for "${descriptor.id}", which the manifest files as ` +
            `decidedBy: 'library'`
        )
      }
    }
    const advertised = new Set(library.map((d) => d.id))
    for (const id of decided) {
      if (!advertised.has(id)) {
        problems.push(
          `${PKG}/${DECIDERS}: decides "${id}", which the manifest does not file as decidedBy: ` +
            `'library'; a verdict an operator cannot discover is one they cannot write a profile ` +
            `against`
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

  // Rule 5.
  for (const descriptor of hosted) {
    if (descriptor.responsibility === null || descriptor.responsibility.trim() === '') {
      problems.push(
        `${MANIFEST}: "${descriptor.id}" is filed decidedBy: 'host' with no hostResponsibility; a ` +
          `line item that names no owner is the quiet disappearance that field exists to prevent`
      )
    }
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
  const library = descriptors.filter((d) => d.decidedBy === 'library').length
  console.log(
    `check-ai-invariant-12: OK (${descriptors.length} capabilities published, ${enforced} advertised ` +
      `as enforce, ${library} decided by one shared table at the seam its descriptors name).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
