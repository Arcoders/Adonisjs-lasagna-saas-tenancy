#!/usr/bin/env node
// check-ai-companion-brands: the residue every brand in `14-companion.md` has, which is the cast.
//
// P6 of `14-companion.md` (D8-I6): "The pub/sub handle the bus subscribes through is a value only
// this package can mint, and minting it is the `.connection()` hop."
//
// THE INVARIANT IS A TYPE AND THIS IS NOT IT. `AiCompanionBusDeps.redis` answers
// `Promise<CompanionRedis>`, whose brand is keyed on a `unique symbol` that `redis_seam.ts` does
// not export, so no other module can write the type down and therefore none can build a value of
// it. Binding the manager straight to the bus is `TS2322`, verified by planting it.
//
// WHAT IS LEFT IS THE CAST, and for this brand there is a second hole underneath it. A brand is a
// claim the compiler accepts from whoever asserts it, so `manager as CompanionRedis` compiles and
// reinstates the exact defect with the type's blessing. And because the mint's own body is the one
// place a cast is legitimate, a mint REWRITTEN to brand the manager rather than the connection
// passes every other rule here while reproducing the defect perfectly. The hop is the invariant;
// the brand only carries it.
//
// Three rules:
//
//   1. NO CAST TO A BRAND OUTSIDE ITS MINT MODULE. `as CompanionRedis`, `as unknown as
//      CompanionRedis` and the angle-bracket form. Inside the mint module the cast IS the mint.
//   2. THE MINT IS REACHED AND THE BRAND IS NAMED, IN BOTH DIRECTIONS. A mint nothing calls means
//      nothing produces the brand, so every signature naming it is unreachable; a brand named by
//      no type position means the mint's answer is discarded, which is the R4 shape this bundle is
//      named after applied to a type.
//   3. THE MINT PERFORMS ITS HOP. `companionPubSub`'s body calls `.connection()`. This is the rule
//      that holds P6 rather than its packaging: `RedisManager.subscribe(channel, handler)` is
//      arity 2 and `AbstractConnection.subscribe(channel, handler, options?)` is arity 3, a
//      two-parameter function is assignable to a three-parameter signature, and the seam's third
//      parameter is optional besides, so the compiler cannot tell the two objects apart. It is
//      declared as a SPELLING rule and it is the weakest of the three: it reads for a
//      `.connection(` call inside the mint and is defeated by an indirection. What actually holds
//      the behaviour is the real-Redis case asserting the `subscribed` outcome, and that case is
//      in a tier needing a live server.
//
// THE SUBJECT INCLUDES `packages/ai/tests` ON PURPOSE. A fixture launders a brand exactly as well
// as a reader does, and the four test files that reach the bus are the ones with a motive. That is
// also what makes the strip load-bearing rather than tidiness: the mutant corpus writes a defect
// out as TEXT, so a row's `replacement` quotes the forbidden spelling, and a guard reading raw
// source goes red over the row that exists to prove it works. A cast inside a string literal is
// not a cast anywhere, so all three quote forms are blanked along with the comments, and there is
// no admitted-file list.
//
// WHAT THIS CANNOT DO, in those words. A `.connection()` whose `subscribe` takes three arguments
// and ignores the third satisfies every rule here and reproduces the defect exactly. A brand
// forces a shape and never a behaviour. P6 carries that as known-uncaught and so does this.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner scans via git
// ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The brands of this rail, each with the module whose casts are its mints.
 *
 * A table rather than a constant, because the rail landed more of them: P1's
 * `AiRateLimitFingerprint` and P3's `CompanionStreamId` and `CompanionLease` each added a row in
 * the commit that landed them, and a brand with no row here is a brand with no cast rule.
 *
 * TWO OF THE FOUR DECLARE NO `hop`, which is why rule 3 skips a row that names none rather than
 * inventing a spelling for it. P6's brand exists to force a `.connection()` call; P3's two exist to
 * force a PROVENANCE, one that a value was minted here and not presented, the other that an
 * admission happened before a write. There is nothing for either of them to reach.
 */
export const BRANDS = Object.freeze([
  Object.freeze({
    brand: 'CompanionRedis',
    mint: 'companionPubSub',
    mintModule: 'packages/ai/src/runtime/redis_seam.ts',
    hop: '.connection(',
    // The module the brand EXISTS for, named rather than left to a package-wide count.
    //
    // Rule 2 asked "does any production module name this brand" before, and that is both weaker
    // and unattributable. Weaker, because the brand's whole job is that THIS consumer cannot be
    // handed the wrong object, and a count is satisfied by any other file that happens to mention
    // it. Unattributable, because the finding is an ABSENCE and an absence can only name the
    // module it looked in, which is the mint: `check-ai-mutants.mjs` rule 5 filters a finding that
    // does not name the planted file, so the guard caught D8-I6's mutant while the corpus read it
    // as uncaught. Naming the consumer fixes both at once.
    consumer: 'packages/ai/src/companion/companion_bus.ts',
  }),
  Object.freeze({
    brand: 'AiRateLimitFingerprint',
    // The tenant-wide producer, which is the one P1 calls the PRIMARY bound: its answer is a
    // constant, so there is nothing in it for a caller to vary. The brand has four producers and
    // this table holds one per row, so the row names the one whose absence would mean the bound
    // that actually holds has no mint; `check-ai-rate-limit-fingerprints.mjs` is what holds the set
    // closed, in both directions, and holds the untrusted fourth to its single operation.
    mint: 'tenantWideFingerprint',
    mintModule: 'packages/ai/src/cost/ai_rate_limiter.ts',
    // NO `hop`. The brand carries no second object to reach, which is why rule 3 skips a row that
    // declares none rather than inventing a spelling for it.
    //
    // The consumer IS the mint module, and that is honest here rather than a shortcut. The thing
    // this brand exists to protect is `check`'s own signature: `fingerprint: sessionId` arriving
    // from a request header is the defect, and the parameter that refuses it is declared in the
    // same file as the producers. Rule 2's caller arm still reaches outside, because the five
    // controllers that bound a request are what call the producers.
    consumer: 'packages/ai/src/cost/ai_rate_limiter.ts',
  }),
  Object.freeze({
    brand: 'CompanionStreamId',
    mint: 'mintCompanionStreamId',
    mintModule: 'packages/ai/src/companion/companion_token.ts',
    // NO `hop`. There is no second object to reach: the mint is a `randomUUID` and the brand's
    // whole job is that the value cannot have come from a request.
    //
    // The consumer is the LIMITER rather than the controller, and the row names the module whose
    // signature would otherwise accept the wrong value. `acquire`'s member used to be the session
    // id, which is resumable, so two attaches presenting one handle wrote one ZSET member and the
    // cap counted them as one stream. That parameter is what the brand exists to protect.
    consumer: 'packages/ai/src/companion/companion_limiter.ts',
  }),
  Object.freeze({
    brand: 'CompanionLease',
    mint: 'mintCompanionLease',
    mintModule: 'packages/ai/src/companion/companion_lease.ts',
    // NO `hop` here either: what this brand carries is a PRECONDITION rather than a hop. The value
    // cannot exist before `AiCompanionLimiter.acquire` has admitted the attach, which is what makes
    // the session write unreachable until the cap has said yes.
    //
    // THE MINT LIVES IN A MODULE OF ITS OWN AND THAT IS WHAT THIS ROW PINS. It cannot sit in the
    // limiter, which imports `companionLeaseKey` from the store, because the store needs the type
    // and a type-only cycle is a cycle a later author breaks by moving the wrong half; and it
    // cannot sit in the store, which is the module the proof is shown TO, since a consumer able to
    // mint its own proof proves nothing. So rule 1 confines the cast to a third module, and
    // `check-ai-companion-lease-before-write.mjs` rule 3 is what holds the mint to ONE caller,
    // because the function is importable from anywhere in the package.
    consumer: 'packages/ai/src/companion/companion_session.ts',
  }),
  Object.freeze({
    brand: 'AdmittedTask',
    // `resolveTaskRequirements` AND NOT `mintAdmittedTask`, which this guard corrected on its
    // first run. The cast sits in a module-private `mintAdmittedTask(shape: TaskRequirements)`,
    // for a reason the compiler insists on (a fresh object literal cast straight to the branded
    // intersection is `TS2352`), and naming THAT as the mint made rule 2 unsatisfiable: it wants
    // a caller outside the mint module, and a private helper by definition has none. The function
    // that PRODUCES the brand is the exported resolver; the assertion inside it is an
    // implementation detail. Rule 1 is unaffected either way, being scoped to the module.
    mint: 'resolveTaskRequirements',
    mintModule: 'packages/ai/src/async/task_requirements.ts',
    // X7(c), and the FIFTH row in a table whose name still says `companion`. That name has been
    // narrower than the subject since `AiRateLimitFingerprint` joined it, and the reason to keep
    // extending this table rather than writing a fifth single-brand guard is the rule this bundle
    // punishes breaking: a guard holding what another guard already holds is the redundant device.
    // Every rule here is about a residue a brand always has, the cast, and that residue is the
    // same whatever the brand carries.
    //
    // NO `hop`. There is no second object to reach. What this brand carries is that
    // `resolveTaskRequirements` RAN: `#route` used to resolve the task BELOW its no-catalog early
    // return, so on a deployment with no `models` block a request declaring
    // `task: "invoice_extraction"` was never validated against anything and was answered by
    // whatever `registry.forTenant` handed back. The branded return makes that branch unwritable,
    // since the only function producing the type is the one it was skipping.
    //
    // The consumer is the CONTROLLER, because `#route`'s return type is the signature the brand
    // exists to constrain: deleting the `task:` line from either of its two returns is `TS2741`,
    // and the router itself takes plain `requirements` and always did.
    consumer: 'packages/ai/src/extraction/ai_extract_controller.ts',
  }),
  Object.freeze({
    brand: 'RetrievalLimit',
    mint: 'resolveRetrievalLimit',
    mintModule: 'packages/ai/src/retrieval/retrieval_limit.ts',
    // NO `hop`. There is no second object to reach: the brand is a NUMBER, and what it carries is
    // that the number came from the one resolver rather than from a clamp somebody wrote again.
    // B2 (D10-I2)'s subject is that the clamp WAS written again, in `ai_retrieve_controller.ts`
    // and in `ai_chat_controller.ts`, and both copies clamped the branch the client named and
    // left the fallback branch alone, so `{ maxLimit: 5 }` with `defaultLimit` unset served the
    // resolved default of 8 to every request that asked for nothing, on both paths.
    //
    // THE CONSUMER IS THE STORE AND THAT IS THE POINT OF PUTTING THE BRAND ON THE CARRIERS.
    // `search` has exactly one caller, so once `RetrieveBody.limit`, `RetrievalRequest.limit` and
    // `search`'s `opts.limit` are all branded, no unminted number can reach `LIMIT ?`. Rule 2's
    // caller arm reaches outside the mint because the two controllers are what resolve a request.
    //
    // What rule 1 buys and what it does not: the invariant's own words are that the brand forces
    // the PATH and not the clamp. It does not make the resolver compute correctly, which is what
    // `behavior_retrieval_limit.spec.ts` is for, and that spec's docblock says why it must keep
    // constructing the resolver's arguments directly instead of going through `assertAiConfig`.
    consumer: 'packages/ai/src/retrieval/vector_store_service.ts',
  }),
])

/**
 * Blank comments and string literals, so a mention in prose or in a corpus row is never a finding.
 *
 * Length is preserved, so a line number is still a line number.
 */
export function stripCommentsAndStrings(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (hit) => ' '.repeat(hit.length))
    .replace(/`(?:\\[\s\S]|[^\\`])*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/'(?:\\.|[^\\'])*'/g, (hit) => ' '.repeat(hit.length))
    .replace(/"(?:\\.|[^\\"])*"/g, (hit) => ' '.repeat(hit.length))
}

/** Rule 1: the cast is banned outside the brand's own mint module. */
export function checkNoForeignCast(files) {
  const problems = []
  const patterns = BRANDS.map((row) => ({
    ...row,
    direct: new RegExp(`as\\s+${row.brand}\\b`),
    laundered: new RegExp(`as\\s+unknown\\s+as\\s+${row.brand}\\b`),
    // The lookbehind is not decoration: `<CompanionRedis>` without it matches
    // `Promise<CompanionRedis>`, which is a type ARGUMENT and the very spelling the bus is
    // required to use, so the first version of this rule went red over the clean tree and
    // would have made rule 2's subject unwritable. An angle-bracket cast is preceded by an
    // operator or a bracket, never by an identifier character.
    angled: new RegExp(`(?<![A-Za-z0-9_$])<${row.brand}>`),
  }))
  for (const file of files) {
    stripCommentsAndStrings(file.source)
      .split('\n')
      .forEach((text, index) => {
        for (const row of patterns) {
          if (!row.direct.test(text) && !row.laundered.test(text) && !row.angled.test(text)) {
            continue
          }
          if (file.path === row.mintModule) continue
          problems.push(
            `${file.path}:${index + 1} casts to ${row.brand} outside ${row.mintModule}. That is ` +
              `the cheapest escape from the compile error the brand produces, and it reinstates ` +
              `the defect with the type's blessing: the invariant does not exist without this rule`
          )
        }
      })
  }
  return problems
}

/** Rule 2: every mint is reached, and every brand is named in a type position. Both directions. */
export function checkMintsAreReached(files) {
  const problems = []
  for (const row of BRANDS) {
    const owner = files.find((file) => file.path === row.mintModule)
    if (owner === undefined) {
      problems.push(
        `${row.mintModule} is not among the scanned files, so this rule has no subject and ` +
          `reports nothing rather than nothing being wrong. Either the module moved, in which ` +
          `case its row in BRANDS moves with it in the same commit, or it is new and unstaged: ` +
          `every gate here reads git ls-files`
      )
      continue
    }
    const ownerSource = stripCommentsAndStrings(owner.source)
    if (!ownerSource.includes(`function ${row.mint}(`)) {
      problems.push(
        `${row.mintModule} does not declare ${row.mint}, so nothing can produce ${row.brand} and ` +
          `every signature naming it is unreachable`
      )
    }
    let callers = 0
    for (const file of files) {
      const source = stripCommentsAndStrings(file.source)
      if (file.path !== row.mintModule && source.includes(`${row.mint}(`)) callers += 1
    }
    if (callers === 0) {
      problems.push(
        `${row.mint} has no caller outside ${row.mintModule}, so ${row.brand} is produced by ` +
          `nothing and the hop it exists to force happens nowhere`
      )
    }

    // The consumer half. A type position: a declaration, an annotation or a parameter, never a
    // cast, which rule 1 already owns and which would otherwise let a file satisfy both rules by
    // breaking one.
    const consumer = files.find((file) => file.path === row.consumer)
    if (consumer === undefined) {
      problems.push(
        `${row.consumer} is not among the scanned files, so the half of this rule that holds ` +
          `${row.brand} to the module it exists for has no subject and reports nothing rather ` +
          `than nothing being wrong`
      )
    } else {
      const typePosition = new RegExp(
        `(?::|<|\\bPromise<)\\s*${row.brand}\\b|\\b${row.brand}\\s*[=|&]`
      )
      if (!typePosition.test(stripCommentsAndStrings(consumer.source))) {
        problems.push(
          `${row.consumer} does not name ${row.brand} in a type position, so the mint's answer is ` +
            `thrown away and the module the brand exists for can be handed anything that satisfies ` +
            `the unbranded seam. That is the defect itself: the manager satisfies every command ` +
            `this consumer issues and silently drops the third argument of subscribe`
        )
      }
    }
  }
  return problems
}

/** Rule 3: the mint performs its hop, which is the thing the brand only carries. */
export function checkMintPerformsHop(files) {
  const problems = []
  for (const row of BRANDS) {
    if (row.hop === undefined) continue
    const owner = files.find((file) => file.path === row.mintModule)
    if (owner === undefined) continue
    const source = stripCommentsAndStrings(owner.source)
    const at = source.indexOf(`function ${row.mint}(`)
    if (at < 0) continue
    // The body, read to the end of the function's braces, so a `.connection(` somewhere else in
    // the module is not mistaken for the mint doing its job.
    //
    // The body brace is found PAST the parameter list, and that is the fix for the second bug
    // this rule's own fixtures caught: `companionPubSub(manager: { connection(): AiRedisCompanion })`
    // declares an object type in its parameter, so the first `{` after the name is the
    // PARAMETER's, the span ended at its close, and the body read was `{ connection():
    // AiRedisCompanion `, which contains `connection(` and not `.connection(`. The rule went red
    // over a mint that does exactly what it demands.
    const paramsOpen = source.indexOf('(', at)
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
    let depth = 0
    let end = -1
    for (let i = open; i < source.length; i += 1) {
      if (source[i] === '{') depth += 1
      if (source[i] === '}') {
        depth -= 1
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    const body = source.slice(open, end < 0 ? source.length : end)
    if (!body.includes(row.hop)) {
      problems.push(
        `${row.mintModule}: ${row.mint}'s body does not call ${row.hop}), so it brands whatever ` +
          `it was handed. That is P6's defect wearing the brand that exists to prevent it: the ` +
          `manager satisfies every command the bus issues and silently drops subscribe's third ` +
          `argument, so the bound object must be the CONNECTION and the hop is what makes it one`
      )
    }
  }
  return problems
}

/** All three rules. */
export function auditCompanionBrands(files) {
  return [
    ...checkNoForeignCast(files),
    ...checkMintsAreReached(files),
    ...checkMintPerformsHop(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src and tests (P6, the companion pub/sub brand)',
    dirs: ['packages/ai/src', 'packages/ai/tests'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditCompanionBrands(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-companion-brands: ${problems.length} violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-companion-brands: OK (${files.length} AI file(s); ${BRANDS.length} brand(s), each ` +
      'cast only in its mint module, reached, named, and minting through its hop).'
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (name, ok) => {
    if (ok) pass += 1
    else {
      fail += 1
      console.error(`  FAIL ${name}`)
    }
  }

  const MINT = BRANDS[0].mintModule
  const CONSUMER = BRANDS[0].consumer
  const mint = {
    path: MINT,
    source:
      'export type CompanionRedis = AiRedisCompanion & { readonly [brand]: true }\n' +
      'export function companionPubSub(manager: { connection(): AiRedisCompanion }): CompanionRedis {\n' +
      '  return manager.connection() as CompanionRedis\n' +
      '}\n',
  }
  const bus = {
    path: CONSUMER,
    source:
      'export interface AiCompanionBusDeps {\n  readonly redis: () => Promise<CompanionRedis>\n}\n',
  }
  const provider = {
    path: 'packages/ai/src/boot/ai_provider.ts',
    source: 'const deps = { redis: async () => companionPubSub(await make()) }\n',
  }
  /**
   * A clean fixture set for every row but the first, DERIVED from the table rather than written
   * out, so a rail that adds a brand cannot leave the other rows' subjects missing and turn every
   * rule-2 case into a measurement of the absence arm.
   *
   * THAT IS NOT HYPOTHETICAL: P3 added two rows and eleven cases below went red at once, all for
   * the same reason, because the fixtures named P1's row by hand. Three shapes have to be right per
   * row and the builder takes all three from the row itself: the mint module declares the mint and
   * performs its own cast, the consumer names the brand in a type position, and a caller outside
   * the mint module reaches it. Sources are MERGED by path, because a row whose mint module IS its
   * consumer is a real arrangement in this table, which P1's row declares and explains.
   */
  const rowFixtures = (row) => [
    {
      path: row.mintModule,
      source:
        `export type ${row.brand} = Carrier & { readonly [brandKey]: true }\n` +
        `export function ${row.mint}(carrier: Carrier): ${row.brand} {\n` +
        (row.hop === undefined ? '' : `  void carrier${row.hop})\n`) +
        `  return carrier as ${row.brand}\n` +
        '}\n',
    },
    {
      path: row.consumer,
      source: `export interface Deps {\n  readonly held: () => Promise<${row.brand}>\n}\n`,
    },
    {
      path: `packages/ai/src/boot/reach_${row.mint}.ts`,
      source: `const held = ${row.mint}(carrier)\n`,
    },
  ]
  /** Every row but the first, so a case about CompanionRedis is not also a case about the others. */
  const others = (() => {
    const byPath = new Map()
    for (const row of BRANDS.slice(1)) {
      for (const fixture of rowFixtures(row)) {
        const seen = byPath.get(fixture.path)
        byPath.set(fixture.path, {
          path: fixture.path,
          source: seen === undefined ? fixture.source : `${seen.source}${fixture.source}`,
        })
      }
    }
    return [...byPath.values()]
  })()
  const clean = [mint, bus, provider, ...others]
  const one = (problems) => problems.length === 1

  // Rule 1.
  check('1 the clean tree passes', checkNoForeignCast(clean).length === 0)
  check("1 the mint's OWN cast is not a finding", checkNoForeignCast([mint]).length === 0)
  check(
    '1 a foreign `as CompanionRedis` is a finding',
    one(
      checkNoForeignCast([
        { path: 'packages/ai/src/a.ts', source: 'const x = y as CompanionRedis' },
      ])
    )
  )
  check(
    '1 a double cast is a finding',
    one(
      checkNoForeignCast([
        { path: 'packages/ai/src/a.ts', source: 'const x = y as unknown as CompanionRedis' },
      ])
    )
  )
  check(
    '1 the angle-bracket form is a finding',
    one(
      checkNoForeignCast([{ path: 'packages/ai/src/a.ts', source: 'const x = <CompanionRedis>y' }])
    )
  )
  check(
    '1 a TEST file casting is a finding, because a fixture launders as well as a reader',
    one(
      checkNoForeignCast([
        {
          path: 'packages/ai/tests/helpers/companion_doubles.ts',
          source: 'const r = f as CompanionRedis',
        },
      ])
    )
  )
  check(
    '1 a cast inside a SINGLE-quoted string is not a cast anywhere',
    checkNoForeignCast([
      {
        path: 'packages/ai/tests/@architecture/mutants/corpus/d8.mutants.ts',
        source: "const replacement = 'return manager as CompanionRedis'",
      },
    ]).length === 0
  )
  check(
    '1 a cast inside a DOUBLE-quoted string is not either',
    checkNoForeignCast([
      { path: 'packages/ai/tests/x.ts', source: 'const r = "y as CompanionRedis"' },
    ]).length === 0
  )
  check(
    '1 a cast inside a TEMPLATE literal is not either',
    checkNoForeignCast([
      { path: 'packages/ai/tests/x.ts', source: 'const r = `y as CompanionRedis`' },
    ]).length === 0
  )
  check(
    '1 a cast in a COMMENT is not a finding',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: '// this used to be y as CompanionRedis' },
    ]).length === 0
  )
  check(
    '1 `Promise<CompanionRedis>` is a type ARGUMENT and not an angle-bracket cast',
    checkNoForeignCast([
      {
        path: 'packages/ai/src/companion/companion_bus.ts',
        source: 'readonly redis: () => Promise<CompanionRedis>\n',
      },
    ]).length === 0
  )
  check(
    '1 a bare `Record<CompanionRedis, x>` argument is not a cast either',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: 'type M = Record<CompanionRedis, number>\n' },
    ]).length === 0
  )
  check(
    '1 a name the brand is a PREFIX of is not a finding',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: 'const x = y as CompanionRedisHandle' },
    ]).length === 0
  )
  check(
    '1 the message names the file and the line',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: 'const ok = 1\nconst x = y as CompanionRedis' },
    ])[0].includes('packages/ai/src/a.ts:2')
  )

  // Rule 2.
  check('2 the clean tree passes', checkMintsAreReached(clean).length === 0)
  check(
    '2 a missing mint module is one finding and names the module',
    (() => {
      const problems = checkMintsAreReached([bus, provider, ...others])
      return problems.length === 1 && problems[0].includes(MINT)
    })()
  )
  check(
    '2 a mint with no caller is a finding',
    (() => {
      const problems = checkMintsAreReached([mint, bus, ...others])
      return problems.length === 1 && problems[0].includes('has no caller')
    })()
  )
  check(
    '2 a CONSUMER that stops naming the brand is a finding, and the finding NAMES the consumer',
    (() => {
      // D8-I6's own mutant: the bus weakened back to the unbranded carrier. The message has to
      // name the consumer rather than the mint, or `check-ai-mutants.mjs` rule 5 filters it and
      // the corpus reads a caught mutant as uncaught, which is how this rule was found wrong.
      const weakened = {
        path: CONSUMER,
        source:
          'export interface AiCompanionBusDeps {\n' +
          "  readonly redis: () => Promise<import('../runtime/redis_seam.js').AiRedisCompanion>\n" +
          '}\n',
      }
      const problems = checkMintsAreReached([mint, weakened, provider, ...others])
      return problems.length === 1 && problems[0].includes(CONSUMER)
    })()
  )
  check(
    '2 a missing CONSUMER is a finding too, so the rule cannot pass over an absent subject',
    (() => {
      const problems = checkMintsAreReached([mint, provider, ...others])
      return problems.length === 1 && problems[0].includes('not among the scanned files')
    })()
  )
  check(
    '2 a CAST in the consumer does not count, or rule 1 would be satisfiable by breaking it',
    (() => {
      const casty = {
        path: CONSUMER,
        source: 'const r = companionPubSub(m) as CompanionRedis\n',
      }
      const problems = checkMintsAreReached([mint, casty, provider, ...others])
      return problems.length === 1 && problems[0].includes('does not name CompanionRedis')
    })()
  )
  check(
    '2 a declaration in a COMMENT does not count as naming it',
    (() => {
      const commented = {
        path: CONSUMER,
        source: '// readonly redis: () => Promise<CompanionRedis>\nconst x = 1\n',
      }
      return checkMintsAreReached([mint, commented, provider, ...others]).length === 1
    })()
  )
  check(
    '2 a TEST naming the brand does not satisfy the consumer, which planting D8-I6’s mutant measured',
    (() => {
      const spec = {
        path: 'packages/ai/tests/@guarantees/resilience/integration/resilience_companion_bus_real_redis.spec.ts',
        source:
          'async function redisOf(): Promise<CompanionRedis> {\n  return companionPubSub(m)\n}\n',
      }
      const weakened = { path: CONSUMER, source: 'const x = 1\n' }
      const problems = checkMintsAreReached([mint, weakened, spec, ...others])
      return problems.length === 1 && problems[0].includes(CONSUMER)
    })()
  )
  check(
    '2 a PARAMETER position in the consumer counts as naming the brand',
    checkMintsAreReached([
      mint,
      { path: CONSUMER, source: 'function f(r: CompanionRedis) { return r }\n' },
      provider,
      ...others,
    ]).length === 0
  )
  check(
    '2 a deleted mint declaration is a finding',
    (() => {
      const half = { path: MINT, source: 'export type CompanionRedis = X\n' }
      const problems = checkMintsAreReached([half, bus, provider, ...others])
      return problems.some((p) => p.includes('does not declare companionPubSub'))
    })()
  )

  // Rule 3.
  check('3 the clean tree passes', checkMintPerformsHop(clean).length === 0)
  check(
    '3 a mint that brands what it was handed is a finding',
    (() => {
      const flat = {
        path: MINT,
        source:
          'export function companionPubSub(manager: { connection(): AiRedisCompanion }): CompanionRedis {\n' +
          '  return manager as CompanionRedis\n' +
          '}\n',
      }
      const problems = checkMintPerformsHop([flat])
      return problems.length === 1 && problems[0].includes('does not call .connection()')
    })()
  )
  check(
    '3 a `.connection(` OUTSIDE the mint body does not satisfy it',
    (() => {
      const elsewhere = {
        path: MINT,
        source:
          'function other(m) {\n  return m.connection()\n}\n' +
          'export function companionPubSub(manager): CompanionRedis {\n' +
          '  return manager as CompanionRedis\n' +
          '}\n',
      }
      return one(checkMintPerformsHop([elsewhere]))
    })()
  )
  check(
    '3 a `.connection(` named only in the mint docblock does not satisfy it',
    (() => {
      const prose = {
        path: MINT,
        source:
          'export function companionPubSub(manager): CompanionRedis {\n' +
          '  // the .connection() hop\n  return manager as CompanionRedis\n' +
          '}\n',
      }
      return one(checkMintPerformsHop([prose]))
    })()
  )
  check(
    "3 a parameter declaring an OBJECT TYPE does not hide the mint's body",
    checkMintPerformsHop([
      {
        path: MINT,
        source:
          'export function companionPubSub(manager: { connection(): AiRedisCompanion }): CompanionRedis {\n' +
          '  return manager.connection() as CompanionRedis\n' +
          '}\n',
      },
    ]).length === 0
  )
  check(
    '3 a missing mint module is not rule 3’s finding to report',
    checkMintPerformsHop([bus, provider]).length === 0
  )

  // All three.
  check('all pass over the clean tree', auditCompanionBrands(clean).length === 0)
  check(
    'the rules report together',
    auditCompanionBrands([
      {
        path: MINT,
        source:
          'export function companionPubSub(manager): CompanionRedis {\n' +
          '  return manager as CompanionRedis\n}\n',
      },
      { path: 'packages/ai/src/a.ts', source: 'const x = y as CompanionRedis' },
      ...others,
    ]).length === 4
  )

  console.log(`check-ai-companion-brands self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
