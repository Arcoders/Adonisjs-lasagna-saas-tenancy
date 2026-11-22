#!/usr/bin/env node
// check-ai-companion-lease-before-write: the admission is a PRECONDITION of the write, and the
// proof that carries it has exactly one source.
//
// D8-I3 (P3) of `14-companion.md`: "The stream cap is a lease on a stream, and no companion state
// is written before a lease is held."
//
// WHAT THE TYPE ALREADY DOES, so this guard does not claim it and the register row says so too.
// `AiCompanionSessionStore.open` takes a `CompanionLease`, whose brand key is a `unique symbol`
// that `companion/companion_lease.ts` does not export, so no other module can write the type down
// and none can build a value of it. The ordering therefore is not a statement order a tidy can
// reverse: `open` cannot be reached until `AiCompanionLimiter.acquire` has resolved and admitted
// the attach, because the value it demands does not exist before then. A line-order scan over that
// is the redundant device this bundle punishes, and the first draft of this file was one.
//
// WHAT NO TYPE REACHES is the mechanism's own shape, and every rule below is one way the mechanism
// goes away while the package still compiles and every spec still passes:
//
//   1. THE WRITE STILL DEMANDS THE PROOF. `open`'s `lease` must be declared with no question
//      token. `lease?: CompanionLease` compiles everywhere, changes no behaviour, and deletes the
//      invariant: the write becomes reachable again with nothing admitted. It is the same latent
//      shape D8-I6 shipped in, where the brand was correct at the call site and absent from the
//      declaration.
//   2. THE CARRIER STILL DEMANDS IT TOO. `#openOrResume` is what hands the lease down to the
//      write, so an optional parameter there is the same deletion one level up.
//   3. THE PROOF HAS ONE SOURCE. `mintCompanionLease` is reachable from any module in the package,
//      which is the price of keeping it out of a type-only import cycle, so the rule that makes it
//      a proof at all is that its ONE caller is `AiCompanionLimiter.acquire`. Held in both
//      directions: a second caller is a forged admission, and ZERO callers means the limiter has
//      stopped minting and some other object is being asserted into the type. A rule forbidding
//      extra callers passes happily over none, which is what `check-ai-invariant-15.mjs` measured
//      for the confirmation verifier.
//   4. THE ADMISSION IS STILL FIRST IN THE ATTACH. `limiter.acquire(` sits above `#openOrResume(`
//      in the controller. THIS RULE IS THE WEAK ONE AND IS DECLARED WEAK: given rules 1 to 3 the
//      compiler already forces it, so what it buys is a finding at the line a reader will look at
//      when the three above have been edited together, and it is defeated by any indirection. It
//      compares the line numbers of two call expressions and reads no phrase, so renaming a local,
//      reflowing the call or writing a comment about the old order moves nothing.
//
// WHAT THIS CANNOT DO, in those words. It says nothing about WHICH attach a lease was for: a
// caller holding a live lease for tenant A can still open a session for tenant B, because a brand
// proves a derivation's shape and never its intent, and `companion_lease.ts` carries that as
// known-uncaught with the reason closing it is declined. Nor does it see a write added to the
// store under some other method name: the rule is about `open`, which is the one write the attach
// path performs, and a second one would be a new location rather than a regression of this one.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner scans via git
// ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The brand, named so the rules can require it by type rather than by position. */
export const LEASE = 'CompanionLease'

/** The module that owns the brand and the one cast that produces it. */
export const LEASE_MODULE = 'packages/ai/src/companion/companion_lease.ts'

/** The mint, whose sole admitted caller is rule 3's subject. */
export const MINT = 'mintCompanionLease'

/** The limiter, which is where the sole call must live. */
export const LIMITER = 'packages/ai/src/companion/companion_limiter.ts'

/** The function inside the limiter that may call the mint. */
export const ADMISSION = 'acquire'

/** The store whose write demands the proof. */
export const STORE = 'packages/ai/src/companion/companion_session.ts'

/** The controller that carries the proof from the admission to the write. */
export const CONTROLLER = 'packages/ai/src/companion/ai_companion_controller.ts'

/**
 * Blank comments and string contents, so prose and a corpus row are never findings.
 *
 * Length is preserved, so a line number is still a line number. The string arms are load-bearing
 * rather than tidy: the mutant corpus writes a defect out as TEXT, so a row's `replacement` quotes
 * the very spellings rule 1 and rule 3 forbid, and a guard reading raw source goes red over the
 * row that exists to prove it works. That is a measured lesson from this rail's own D9 guards.
 */
export function stripCommentsAndStrings(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (hit) => ' '.repeat(hit.length))
    .replace(/`(?:\\[\s\S]|[^\\`])*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/'(?:\\.|[^\\'])*'/g, (hit) => ' '.repeat(hit.length))
    .replace(/"(?:\\.|[^\\"])*"/g, (hit) => ' '.repeat(hit.length))
}

/** The source of one file, stripped, or `undefined` when the corpus does not carry it. */
function sourceOf(files, path) {
  const file = files.find((entry) => entry.path === path)
  return file === undefined ? undefined : stripCommentsAndStrings(file.source)
}

/**
 * The body of the named function or method, read to its matching brace past the parameter list.
 *
 * Past the PARAMETER LIST, which is the bug `check-ai-companion-brands.mjs` rule 3 hit twice: a
 * parameter that declares an object type puts the first `{` before the body, so the span read was
 * the parameter's and the rule judged the wrong text.
 */
export function bodyOf(source, declaration) {
  const at = source.indexOf(declaration)
  if (at < 0) return undefined
  const paramsOpen = source.indexOf('(', at)
  if (paramsOpen < 0) return undefined
  let parens = 0
  let paramsEnd = -1
  for (let i = paramsOpen; i < source.length; i += 1) {
    if (source[i] === '(') parens += 1
    if (source[i] === ')') {
      parens -= 1
      if (parens === 0) {
        paramsEnd = i
        break
      }
    }
  }
  const open = source.indexOf('{', paramsEnd < 0 ? at : paramsEnd)
  if (open < 0) return undefined
  let depth = 0
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1
    if (source[i] === '}') {
      depth -= 1
      if (depth === 0) return source.slice(open, i)
    }
  }
  return source.slice(open)
}

/** Rules 1 and 2: the write and its carrier both demand the proof, and neither may be optional. */
export function checkProofIsRequired(files) {
  const problems = []
  const subjects = [
    {
      path: STORE,
      what: 'the session write',
      why:
        'a session record and a live pairing token were written before the cap was consulted, ' +
        'so an attach refused as over the cap left two Redis keys behind, one of them a write ' +
        'capability for a stream that would never exist',
    },
    {
      path: CONTROLLER,
      what: 'the attach that carries the proof to the write',
      why:
        'the lease is threaded from the admission down to `store.open`, so an optional ' +
        'parameter here deletes the same invariant one level up while everything still compiles',
    },
  ]
  for (const subject of subjects) {
    const source = sourceOf(files, subject.path)
    if (source === undefined) {
      problems.push(
        `${subject.path} is not in the scanned set, so the rule that holds ${subject.what} has ` +
          'no subject and reports nothing rather than nothing being wrong. Either the module ' +
          'moved, in which case this guard moves with it in the same commit, or it is unstaged: ' +
          'every gate here reads git ls-files.'
      )
      continue
    }
    const required = new RegExp(`lease\\s*:\\s*${LEASE}\\b`)
    const optional = new RegExp(`lease\\s*\\?\\s*:\\s*${LEASE}\\b`)
    if (optional.test(source)) {
      problems.push(
        `${subject.path} declares \`lease?: ${LEASE}\`, an OPTIONAL proof, which deletes D8-I3 ` +
          `while the package still compiles and every spec still passes: ${subject.why}. ` +
          'Absence must never be permission.'
      )
      continue
    }
    if (!required.test(source)) {
      problems.push(
        `${subject.path} does not declare \`lease: ${LEASE}\`, so nothing makes the admission a ` +
          `precondition of ${subject.what}: ${subject.why}.`
      )
    }
  }
  return problems
}

/** Rule 3: the mint has exactly one caller and it is the admission. Both directions. */
export function checkMintHasOneCaller(files) {
  const problems = []
  const owner = sourceOf(files, LEASE_MODULE)
  if (owner === undefined) {
    problems.push(
      `${LEASE_MODULE} is not in the scanned set, so rule 3 has no subject. The brand and its ` +
        'one cast live there, and a rule about the mint that cannot read the mint reports OK ' +
        'over a package where anything may be asserted into the type.'
    )
  } else if (!owner.includes(`export function ${MINT}(`)) {
    problems.push(
      `${LEASE_MODULE} does not export \`${MINT}\`, so the proof D8-I3 rests on is produced by ` +
        'something this rule cannot see. Either it was renamed, in which case MINT moves with it ' +
        'in the same commit, or the cast now lives at a call site, which is the escape ' +
        '`check-ai-companion-brands.mjs` rule 1 owns.'
    )
  }

  const callers = []
  for (const file of files) {
    if (file.path === LEASE_MODULE) continue
    const source = stripCommentsAndStrings(file.source)
    let at = source.indexOf(`${MINT}(`)
    while (at >= 0) {
      callers.push({ path: file.path, line: source.slice(0, at).split('\n').length })
      at = source.indexOf(`${MINT}(`, at + MINT.length)
    }
  }

  if (callers.length === 0) {
    problems.push(
      `\`${MINT}\` has no caller outside ${LEASE_MODULE}, so no lease in this package comes from ` +
        'an admission. Either the limiter stopped minting, in which case whatever reaches ' +
        '`store.open` is some other object asserted into the type, or the mint is dead and the ' +
        'proof is a parameter nobody can satisfy. A rule forbidding EXTRA callers passes happily ' +
        'over none, which is why this arm exists.'
    )
    return problems
  }

  const limiter = sourceOf(files, LIMITER)
  const admission = limiter === undefined ? undefined : bodyOf(limiter, `async ${ADMISSION}(`)
  for (const caller of callers) {
    if (caller.path !== LIMITER) {
      problems.push(
        `${caller.path}:${caller.line} calls \`${MINT}\`, and only ` +
          `${LIMITER}'s \`${ADMISSION}\` may. A lease is the proof that the stream cap admitted ` +
          'this attach, so a second producer of it is a forged admission: the write it unlocks ' +
          'is the one D8-I3 exists to put behind the cap, and nothing else in this package can ' +
          'tell the two leases apart.'
      )
      continue
    }
    if (admission === undefined) {
      problems.push(
        `${LIMITER} does not declare \`async ${ADMISSION}(\`, so this rule cannot say whether ` +
          'the mint is called from the admission or from somewhere else in the limiter.'
      )
      continue
    }
    if (!admission.includes(`${MINT}(`)) {
      problems.push(
        `${LIMITER}:${caller.line} calls \`${MINT}\` from outside \`${ADMISSION}\`'s own body. ` +
          'The admission is the only place that knows the pipeline said yes, so a lease minted ' +
          'anywhere else in this module carries no such knowledge while satisfying every ' +
          'signature that asks for one.'
      )
    }
  }
  return problems
}

/**
 * Rule 4: the admission precedes the carrier in the attach. The weak one, declared weak.
 *
 * Given rules 1 to 3 the compiler forces this, because the value the carrier takes does not exist
 * until the admission resolves. It is here for the reader rather than for the compiler: an author
 * who has just edited the three rules above will be looking at these two lines, and a finding
 * anchored on them says what the order is for.
 */
export function checkAdmissionComesFirst(files) {
  const problems = []
  const source = sourceOf(files, CONTROLLER)
  if (source === undefined) {
    problems.push(
      `${CONTROLLER} is not in the scanned set, so rule 4 has no subject and reports nothing ` +
        'rather than nothing being wrong.'
    )
    return problems
  }
  const lineOf = (needle) => {
    const at = source.indexOf(needle)
    return at < 0 ? -1 : source.slice(0, at).split('\n').length
  }
  const acquire = lineOf('limiter.acquire(')
  const resume = lineOf('this.#openOrResume(')
  if (acquire < 0 || resume < 0) {
    problems.push(
      `${CONTROLLER} carries ${acquire < 0 ? 'no `limiter.acquire(`' : 'no `this.#openOrResume(`'}` +
        ', so the two calls whose order IS the invariant cannot both be found. A rule that ' +
        'cannot locate its subject must say so rather than pass.'
    )
    return problems
  }
  if (acquire > resume) {
    problems.push(
      `${CONTROLLER}:${resume} opens or resumes the session at line ${resume} and takes the cap's ` +
        `admission at line ${acquire}, which is the shipped defect: the write happens before the ` +
        'control that is supposed to refuse it. The admission is cheap and the write is not, and ' +
        'a refused attach must cost no Redis key at all.'
    )
  }
  return problems
}

/** All four rules. */
export function auditCompanionLeaseOrdering(files) {
  return [
    ...checkProofIsRequired(files),
    ...checkMintHasOneCaller(files),
    ...checkAdmissionComesFirst(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D8-I3)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditCompanionLeaseOrdering(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-companion-lease-before-write: ${problems.length} D8-I3 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-companion-lease-before-write: OK (${files.length} file(s); the write and its ` +
      `carrier both demand \`${LEASE}\`, \`${MINT}\` is called only by ${ADMISSION}, and the ` +
      'admission precedes the session open).'
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (label, ok) => {
    if (ok) pass++
    else {
      fail++
      console.error(`  FAIL ${label}`)
    }
  }

  const leaseModule = (
    body = `export function ${MINT}(ops: Ops): ${LEASE} {\n  return ops as ${LEASE}\n}\n`
  ) => ({
    path: LEASE_MODULE,
    source: body,
  })
  const store = (
    declaration = `  async open(options: {\n    readonly lease: ${LEASE}\n  }): Promise<R> {\n    return write(options)\n  }\n`
  ) => ({
    path: STORE,
    source: `class S {\n${declaration}}\n`,
  })
  const limiter = (body = `    return { ok: true, lease: ${MINT}({ refresh, release }) }\n`) => ({
    path: LIMITER,
    source: `class L {\n  async ${ADMISSION}(options: { readonly streamId: Id }): Promise<A> {\n${body}  }\n}\n`,
  })
  const controller = (
    order = `      const admission = await this.deps.limiter.acquire({ streamId })\n      const opened = await this.#openOrResume(tenant, auth, body, settings, admission.lease)\n`,
    signature = `  async #openOrResume(tenant: T, identity: I, body: B, settings: S, lease: ${LEASE}): Promise<O> {\n    return this.deps.store.open({ lease })\n  }\n`
  ) => ({
    path: CONTROLLER,
    source: `class C {\n  async attach() {\n${order}  }\n${signature}}\n`,
  })
  const corpus = (...rows) => {
    const by = new Map(
      [leaseModule(), store(), limiter(), controller()].map((row) => [row.path, row])
    )
    for (const row of rows) by.set(row.path, row)
    return [...by.values()]
  }

  check('the clean corpus passes', auditCompanionLeaseOrdering(corpus()).length === 0)

  // Rule 1, which is the latent mutant: optional, compiling, behaviour-neutral, invariant gone.
  check(
    'AN OPTIONAL PROOF ON THE WRITE FAILS, which is the latent shape D8-I6 shipped in',
    auditCompanionLeaseOrdering(
      corpus(
        store(
          `  async open(options: {\n    readonly lease?: ${LEASE}\n  }): Promise<R> {\n    return write(options)\n  }\n`
        )
      )
    ).some((p) => p.includes('OPTIONAL proof') && p.includes(STORE))
  )
  check(
    'a write that stops asking for the proof at all fails',
    auditCompanionLeaseOrdering(
      corpus(
        store(
          '  async open(options: { readonly tenantId: string }): Promise<R> {\n    return write(options)\n  }\n'
        )
      )
    ).some((p) => p.includes('does not declare') && p.includes(STORE))
  )
  // Rule 2, the same deletion one level up.
  check(
    'AN OPTIONAL PROOF ON THE CARRIER FAILS TOO',
    auditCompanionLeaseOrdering(
      corpus(
        controller(
          undefined,
          `  async #openOrResume(tenant: T, identity: I, body: B, settings: S, lease?: ${LEASE}): Promise<O> {\n    return this.deps.store.open({ lease })\n  }\n`
        )
      )
    ).some((p) => p.includes('OPTIONAL proof') && p.includes(CONTROLLER))
  )
  // Rule 3, both directions.
  check(
    'A SECOND CALLER OF THE MINT FAILS, which is a forged admission',
    auditCompanionLeaseOrdering(
      corpus({
        path: 'packages/ai/src/companion/companion_stream.ts',
        source: `const forged = ${MINT}({ refresh: async () => {}, release: async () => {} })\n`,
      })
    ).some((p) => p.includes('only') && p.includes(ADMISSION))
  )
  check(
    'and ZERO callers fails too, because a rule about extra callers passes over none',
    auditCompanionLeaseOrdering(
      corpus(limiter('    return { ok: true, lease: { refresh, release } as never }\n'))
    ).some((p) => p.includes('no caller outside'))
  )
  check(
    'a mint called from the limiter but OUTSIDE the admission fails',
    auditCompanionLeaseOrdering(
      corpus({
        path: LIMITER,
        source:
          `class L {\n  async ${ADMISSION}(options: { readonly streamId: Id }): Promise<A> {\n    return { ok: true, lease: this.#spare() }\n  }\n` +
          `  #spare() {\n    return ${MINT}({ refresh, release })\n  }\n}\n`,
      })
    ).some((p) => p.includes('from outside'))
  )
  check(
    'the mint missing from its own module fails',
    auditCompanionLeaseOrdering(
      corpus(leaseModule('export type Ops = { refresh(): void }\n'))
    ).some((p) => p.includes('does not export'))
  )
  // Rule 4.
  check(
    'THE SHIPPED ORDER FAILS: the session opens before the cap admits',
    auditCompanionLeaseOrdering(
      corpus(
        controller(
          `      const opened = await this.#openOrResume(tenant, auth, body, settings, lease)\n      const admission = await this.deps.limiter.acquire({ streamId: opened.sessionId })\n`
        )
      )
    ).some((p) => p.includes('which is the shipped defect'))
  )
  check(
    'NULL MUTANT: renaming the local, reflowing the call and writing a comment about the old ' +
      'order changes nothing, because the rule compares two line numbers',
    auditCompanionLeaseOrdering(
      corpus(
        controller(
          '      // the member used to be opened.sessionId\n' +
            '      const slot = await this.deps.limiter.acquire({\n        streamId,\n      })\n' +
            '      const opened = await this.#openOrResume(tenant, auth, body, settings, slot.lease)\n'
        )
      )
    ).length === 0
  )
  check(
    'a controller missing one of the two calls is REPORTED rather than passed over',
    auditCompanionLeaseOrdering(
      corpus(
        controller(
          `      const opened = await this.#openOrResume(tenant, auth, body, settings, lease)\n`
        )
      )
    ).some((p) => p.includes('cannot locate its subject'))
  )
  // Anti-inert arms: an absent subject is a finding, never a free pass.
  for (const [label, path] of [
    ['the store', STORE],
    ['the controller', CONTROLLER],
  ]) {
    check(
      `ANTI-INERT: ${label} missing from the corpus fails`,
      auditCompanionLeaseOrdering(corpus().filter((row) => row.path !== path)).some((p) =>
        p.includes('no subject')
      )
    )
  }
  check(
    'ANTI-INERT: the lease module missing from the corpus fails',
    auditCompanionLeaseOrdering(corpus().filter((row) => row.path !== LEASE_MODULE)).some((p) =>
      p.includes('rule 3 has no subject')
    )
  )
  check(
    'ANTI-INERT: the limiter missing is reported, and I expected the WRONG message. The absent ' +
      'module takes the only caller with it, so rule 3 reports the stronger thing first: no lease ' +
      'in this package comes from an admission at all',
    auditCompanionLeaseOrdering(corpus().filter((row) => row.path !== LIMITER)).some((p) =>
      p.includes('no caller outside')
    )
  )
  // The strips, which the mutant corpus depends on.
  check(
    'a forbidden spelling inside a STRING is not a finding, which the mutant corpus needs',
    auditCompanionLeaseOrdering(
      corpus({
        path: 'packages/ai/src/companion/companion_envelope.ts',
        source: `const row = 'lease?: ${LEASE} and ${MINT}({})'\n`,
      })
    ).length === 0
  )
  check(
    'and inside a COMMENT it is not a finding either',
    auditCompanionLeaseOrdering(
      corpus({
        path: 'packages/ai/src/companion/companion_envelope.ts',
        source: `// ${MINT}({ refresh, release }) used to be called here\n`,
      })
    ).length === 0
  )
  check(
    'the body reader skips the PARAMETER list, which is the bug the sibling guard hit twice',
    bodyOf(
      `function f(ops: { a(): void }): X {\n  return ${MINT}(ops)\n}\n`,
      'function f('
    ).includes(`${MINT}(ops)`)
  )
  check(
    'two independent violations are reported as two findings',
    auditCompanionLeaseOrdering(
      corpus(
        store(
          `  async open(options: {\n    readonly lease?: ${LEASE}\n  }): Promise<R> {\n    return write(options)\n  }\n`
        ),
        {
          path: 'packages/ai/src/companion/companion_stream.ts',
          source: `const forged = ${MINT}({ refresh, release })\n`,
        }
      )
    ).length === 2
  )

  console.log(
    `check-ai-companion-lease-before-write self-test: ${pass}/${pass + fail} cases passed`
  )
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
