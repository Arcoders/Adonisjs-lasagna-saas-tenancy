#!/usr/bin/env node
// check-ai-anonymous-route-scoped: K5's half, which is the one the compiler cannot reach.
//
// K5 of `12-conformance-and-guards.md`: "Reach is declared at the mount, the scope ends at the
// fence by construction, and the count-only set is derived from a drive."
//
// WHAT THE COMPILER ALREADY DOES, so this guard does not claim it. `AI_ROUTE_REACH` is
// `Record<AiRouteOperation, AiRouteReach>` over a seven-member union with no `(string & {})` tail,
// so a seventh operation with no reach declaration is a compile error. `FenceCrossed` is branded
// on a `unique symbol` that `ai_guard_audit.ts` does not export, so `leaveAnonymousReach`'s
// argument cannot be written down anywhere else. And `mountUnauthenticated` REFUSES THE BOOT for
// an operation declared `'authenticated'`, which is a runtime read of the record and the reason
// the record is not the resolved-validated-documented-and-unread shape this bundle is named after.
//
// WHAT IS LEFT IS FOUR THINGS A TYPE CANNOT SEE:
//
//   1. A SECOND ROUTE MOUNTED OUTSIDE THE GROUP WITHOUT THE SCOPE. Every `router.post(`,
//      `router.get(` and `router.put(` in `routes.ts` that sits lexically outside the
//      `router.group(` callback must be `mountUnauthenticated`'s `handler` argument. This is the
//      rule the invariant rests on: the shipped arrangement classified ONE guard id by hand, and
//      a guard added anywhere inside a prologue inherited nothing.
//   2. THE SCOPE HAS ONE ENTRANCE. `runAnonymouslyReachable` has exactly one caller, held in BOTH
//      directions: a declaration nothing calls means the scope is never armed and every rule here
//      is scanning for a construct with no effect, which is the inert-guard shape the bundle
//      punishes, and a second caller means the arming decision has left the mount.
//   3. THE FENCE IS THE SOLE WRAPPER OF THE TOKEN BURN. `store.claimToken(` appears only inside
//      `crossFence`'s argument. Without this rule the brand proves only that SOMETHING minted it,
//      and the one thing that makes the fence a location rather than an opinion is that the only
//      way to mint the proof is to run the atomic single-use claim.
//   4. NO CAST TO THE BRAND OUTSIDE ITS MINT. `as FenceCrossed`, the laundered form and the
//      angle-bracket form. A brand is a claim the compiler accepts from whoever asserts it, so
//      `{} as FenceCrossed` at a call site disarms the scope with the type's blessing, and inside
//      the mint the cast IS the mint.
//
//   5. AND BOTH DIRECTIONS OF THE REACH RECORD. An operation declared `'anonymous_prologue'` with
//      no `mountUnauthenticated(` call anywhere is a declaration about a route that does not
//      exist. The compiler holds the record total; only a scan can hold it TRUE, and a rule that
//      only forbids goes green the moment its subject leaves.
//
// THE SUBJECTS ARE NAMED RATHER THAN GLOBBED, and there are three, because P6 measured in the
// companion rail that two rules in one guard wanting two subjects produces a finding that cannot
// name the file it is about. Rules 1 and 5 are `MOUNT`, rules 2 and 3 are the whole package, and
// rule 4 is the whole package with `MINT` exempted.
//
// COMMENTS AND STRING LITERALS ARE BLANKED, length-preserving. K5's own null mutant is a comment
// containing `router.post(` inside the group callback, and the mutant corpus writes defects out as
// TEXT, so a guard reading raw source goes red over the row that exists to prove it works.
//
// WHAT THIS CANNOT DO, in those words. It cannot decide static reachability from a route to a
// guard emission: that crosses a dynamic `import()` and a container-resolved rate limiter, so the
// set of guards a prologue can trip comes from a DRIVE in
// `security_anonymous_route_never_broadcasts.spec.ts` and its completeness is that drive's branch
// coverage. It cannot see a route mounted by a host in its own `start/routes.ts`, which is outside
// this package entirely. And it says nothing about whether suppressing a guard is the right answer
// for it, which is K5's argument and is read.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner scans via git ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The file that mounts, and the only place rules 1 and 5 look. */
export const MOUNT = 'packages/ai/src/boot/routes.ts'

/** The module that owns the scope, the brand and the fence. */
export const MINT = 'packages/ai/src/guards/ai_guard_audit.ts'

/** The reach word that admits a route outside the group. */
export const ANONYMOUS = 'anonymous_prologue'

/**
 * Blank comments and KEEP string literals, which is what a rule about a string ARGUMENT needs.
 *
 * Rule 5 reads the operation name out of a `mountUnauthenticated(` call, and the name is a string
 * literal, so the full strip blanks the thing the rule is looking for. Reading the raw source
 * instead is what the first version did, and its own plant showed why that is worse than a false
 * positive: this file's prose contains the sentence "an operation declared `'anonymous_prologue'`
 * with no `mountUnauthenticated(` call is red", and `argumentsFrom` walking from THAT paren
 * balances somewhere deep inside `multitenancyAiRoutes`, so the span swallowed
 * `mounted.has('companion')` and the rule reported nothing over a handoff mounted bare. A guard
 * blinded by its own explanation is the shape `check-ai-companion-brands.mjs`'s null arm exists to
 * forbid, arriving through the reader rather than through a match.
 */
export function stripCommentsOnly(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (hit) => ' '.repeat(hit.length))
}

/** Blank comments and string literals, preserving length so a line number stays a line number. */
export function stripCommentsAndStrings(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (hit) => ' '.repeat(hit.length))
    .replace(/`(?:\\[\s\S]|[^\\`])*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/'(?:\\.|[^\\'])*'/g, (hit) => ' '.repeat(hit.length))
    .replace(/"(?:\\.|[^\\"])*"/g, (hit) => ' '.repeat(hit.length))
}

/** The span of the balanced `(...)` that starts at `open`, or the rest of the text. */
function argumentsFrom(text, open) {
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1
    if (text[i] === ')') {
      depth -= 1
      if (depth === 0) return { start: open, end: i }
    }
  }
  return { start: open, end: text.length }
}

/**
 * The constructs a route registration may sit inside, and what invokes each of them.
 *
 * A WRITTEN CENSUS AND NOT A LEXICAL TEST, which is this rule's own correction. K5 words the
 * mechanism as "every registration lexically outside the `router.group(` callback", and that
 * sentence is FALSE of this tree: the mount table is an object literal declared ABOVE the group,
 * every `router.post(` for the six authenticated operations sits in it, and the group callback is
 * what walks it. The first version of this rule was therefore red over the clean tree at eight
 * sites, which is the same class as the five boundary rules `02-module-map.md` section 3 asserts
 * and the move could not make true.
 *
 * So the spans are declared, each with the span it is invoked FROM, and the scan walks the chain
 * one hop at a time rather than trusting the list: `mountCompanionAttach` is admitted because the
 * mount table calls it, and the mount table is admitted because the group callback walks it. A
 * row whose invocation is not inside its parent is a finding, which is what stops this table from
 * becoming an allowlist somebody appends to.
 *
 * Held in BOTH directions. A declared span that holds neither a registration nor the invocation
 * of its child is a finding too, because a census that only permits goes green the moment its
 * subject leaves.
 */
export const SCOPED_SPANS = Object.freeze([
  Object.freeze({
    name: 'the authenticated group callback',
    opener: /const group = router\.group\(\(\) => \{/,
    invokedFrom: null,
    why: 'Adonis calls it, and `(group as any).use(chain)` is what puts the host chain in front of everything it registers. B6 of `13-config-boot.md` is why that reads `chain` and not `options.middleware`: the raw option is never read in that file now, and `check-ai-route-chain-parsed.mjs` holds that the value reaching this sink came through `parseAiMiddleware`',
  }),
  Object.freeze({
    name: 'the mount table',
    // RE-DECLARED BY B5 OF `13-config-boot.md`, in the commit that moved it, which is what rule 1
    // asks for. The closure's return type went from `void` to `AiMountOutcome`, because a mount
    // that registers nothing had no way to report it, and this opener pinned the old signature.
    // The scan said so by name and reported five registrations as outside every span, which is
    // the right failure: a span it cannot find is a span admitting nothing.
    opener: /const mount: Record<AiRouteOperation, \(\) => AiMountOutcome> = \{/,
    invokedFrom: { parent: 'the authenticated group callback', call: /mount\[/ },
    why: 'an object literal of thunks, walked in the catalogue order from inside the group callback so two deployments asking for the same operations register the same routes in the same order',
  }),
  Object.freeze({
    name: "the companion attach closure",
    opener: /mountCompanionAttach = \(\) => \{/,
    // ALSO RE-DECLARED BY B5. The call was `mountCompanionAttach?.()`, whose `?.` WAS the skip:
    // an undefined thunk meant the companion was switched off and the operation registered
    // nothing, silently, which is the defect. It is a refusal and a named reason now, so the
    // call is unconditional below an explicit `undefined` test.
    invokedFrom: { parent: 'the mount table', call: /mountCompanionAttach\(\)/ },
    why: "the desktop's half of the companion operation, deferred out of the mount table because the phone's half next to it had to be registered before the table existed",
  }),
  Object.freeze({
    name: 'the unauthenticated mount helper',
    opener: /function mountUnauthenticated\(/,
    skipParams: true,
    invokedFrom: null,
    why: 'THE ONE ADMITTED REGISTRATION OUTSIDE THE GROUP, and the whole subject of this guard: it arms the anonymous-reach scope around the handler and refuses the boot for an operation AI_ROUTE_REACH does not declare anonymous',
  }),
])

/**
 * The `{...}` body a declared row opens, or `null` when the row is absent.
 *
 * Every row's `opener` ends AT its brace, except the one that carries `skipParams`, whose brace
 * sits past a parameter list. That split is the fix for the bug this function shipped with and its
 * own run caught: a shared "first `{` or `(` after the match" reader took `() => void` for the
 * mount table's body and the parameter list for the helper's, so two spans came back empty and the
 * rule was red over the clean tree at eight sites. It is the same mistake
 * `check-ai-companion-brands.mjs` rule 3 made, found the same way.
 *
 * The openers therefore pin a SPELLING, and the price is paid where a reader meets it: a
 * reformatted declaration produces the named "declared span is not in this file" finding above,
 * which says to move the row, rather than a silent pass. A span whose opener no longer matches is
 * loud; that is the property, not that the spelling never changes.
 */
function spanOf(code, row) {
  const hit = row.opener.exec(code)
  if (hit === null) return null
  let open = hit.index + hit[0].length - 1
  if (row.skipParams === true) {
    const params = argumentsFrom(code, open)
    open = code.indexOf('{', params.end)
    if (open < 0) return null
  }
  if (code[open] !== '{') return null
  let depth = 0
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === '{') depth += 1
    if (code[i] === '}') {
      depth -= 1
      if (depth === 0) return { start: open, end: i, at: hit.index }
    }
  }
  return { start: open, end: code.length, at: hit.index }
}

/** Rule 1: every route registration sits inside a declared span, and the chain holds. */
export function checkRoutesOutsideTheGroupAreScoped(files) {
  const owner = files.find((file) => file.path === MOUNT)
  if (owner === undefined) {
    return [
      `${MOUNT} is not among the scanned files, so rule 1 has no subject and reports nothing ` +
        `rather than nothing being wrong. Either the module moved, in which case MOUNT moves ` +
        `with it in the same commit, or it is new and unstaged: every gate here reads git ls-files`,
    ]
  }
  const problems = []
  const code = stripCommentsAndStrings(owner.source)
  const lineAt = (offset) => code.slice(0, offset).split('\n').length

  const spans = new Map()
  for (const row of SCOPED_SPANS) {
    const span = spanOf(code, row)
    if (span === null) {
      problems.push(
        `${MOUNT}: the declared span "${row.name}" is not in this file, so rule 1 is admitting ` +
          `registrations against a construct that no longer exists. Either it moved, in which ` +
          `case its row in SCOPED_SPANS moves with it in the same commit, or the file was ` +
          `restructured and the chain has to be re-declared: ${row.why}`
      )
      continue
    }
    spans.set(row.name, span)
  }

  // The chain. A deferred span is admitted only because something inside its parent calls it.
  for (const row of SCOPED_SPANS) {
    if (row.invokedFrom === null) continue
    const own = spans.get(row.name)
    const parent = spans.get(row.invokedFrom.parent)
    if (own === undefined || parent === undefined) continue
    const calls = [...code.matchAll(new RegExp(row.invokedFrom.call.source, 'g'))].filter(
      (hit) => hit.index > parent.start && hit.index < parent.end
    )
    if (calls.length === 0) {
      problems.push(
        `${MOUNT}: "${row.name}" is admitted because "${row.invokedFrom.parent}" invokes it, and ` +
          `nothing inside that span does. Every route it registers is then outside the host's ` +
          `middleware chain with nobody having decided that, which is the shape round 1 location ` +
          `220 is about`
      )
    }
  }

  const admitted = [...spans.values()]
  for (const hit of code.matchAll(/router(?:Service)?\.(post|get|put)\(/g)) {
    const at = hit.index
    if (admitted.some((span) => at > span.start && at < span.end)) continue
    problems.push(
      `${MOUNT}:${lineAt(at)} registers a route with router.${hit[1]}( outside every declared ` +
        `span. A route declared there runs none of the host's middleware, so an anonymous caller ` +
        `reaches it, and every guard its handler trips broadcasts on a dispatch window shared ` +
        `per severity by the whole satellite. That is round 1 location 220: one guard id was ` +
        `classified by hand and its neighbour on the same route was not. Register it inside the ` +
        `group, or through mountUnauthenticated( if it is genuinely anonymous`
    )
  }

  // The other direction: a span that holds neither a registration nor its child's invocation.
  for (const row of SCOPED_SPANS) {
    const own = spans.get(row.name)
    if (own === undefined) continue
    const holds = [...code.matchAll(/router(?:Service)?\.(post|get|put)\(/g)].some(
      (hit) => hit.index > own.start && hit.index < own.end
    )
    const child = SCOPED_SPANS.find((other) => other.invokedFrom?.parent === row.name)
    const invokes =
      child !== undefined &&
      [...code.matchAll(new RegExp(child.invokedFrom.call.source, 'g'))].some(
        (hit) => hit.index > own.start && hit.index < own.end
      )
    if (holds || invokes) continue
    problems.push(
      `${MOUNT}: the declared span "${row.name}" holds no route registration and invokes no ` +
        `declared child, so it is a row admitting nothing. A census that only permits goes green ` +
        `the moment its subject leaves, so the row comes out in the commit that empties it`
    )
  }
  return problems
}

/** Rule 2: the scope has exactly one entrance, held in both directions. */
export function checkScopeHasOneEntrance(files) {
  const problems = []
  const mint = files.find((file) => file.path === MINT)
  if (mint === undefined) {
    return [
      `${MINT} is not among the scanned files, so rule 2 has no subject and reports nothing ` +
        `rather than nothing being wrong`,
    ]
  }
  if (!/export function runAnonymouslyReachable\b/.test(stripCommentsAndStrings(mint.source))) {
    problems.push(
      `${MINT} does not declare runAnonymouslyReachable, so there is no scope to arm and every ` +
        `other rule here is scanning for a construct with no effect`
    )
    return problems
  }

  const callers = []
  for (const file of files) {
    if (file.path === MINT) continue
    const code = stripCommentsAndStrings(file.source)
    if (!/(?<![A-Za-z0-9_$])runAnonymouslyReachable\(/.test(code)) continue
    // A spec arming the scope by hand is how the drive observes the suppression at all, so the
    // test tier is not a second production entrance and is not counted as one.
    if (file.path.startsWith('packages/ai/tests/')) continue
    callers.push(file.path)
  }
  if (callers.length === 0) {
    problems.push(
      `nothing outside ${MINT} calls runAnonymouslyReachable, so the scope is never armed in ` +
        `production and the whole mechanism is a function nobody runs. Expected exactly one ` +
        `caller, ${MOUNT}`
    )
  } else if (callers.length > 1 || callers[0] !== MOUNT) {
    problems.push(
      `runAnonymouslyReachable is called from ${callers.join(', ')} and the one admitted caller ` +
        `is ${MOUNT}. K5's whole correction is that the arming DECISION sits at the mount rather ` +
        `than hand-wrapped in a handler body, so a second caller is that decision leaving the ` +
        `mount again`
    )
  }
  return problems
}

/**
 * Rule 3: the fence is the sole wrapper of the token burn.
 *
 * THE SUBJECT IS PRODUCTION ONLY, which is the opposite call from rule 4's and is deliberate. The
 * first version scanned `packages/ai/tests` as well and went red at eight sites over
 * `security_companion_token_is_single_use.spec.ts` and the fault-injection spec, both of which
 * drive `store.claimToken` directly because the store's single-use semantics are what they are
 * testing. A spec calling the store is not a request crossing the fence, so widening the subject
 * there is widening it until the correct state is a violation, which is what P6 measured in the
 * companion rail one guard along. Rule 4 keeps the tests because a fixture launders a brand as
 * well as a reader does; this rule is about the request path and the tests are not on it.
 */
export function checkFenceWrapsTheClaim(files) {
  const problems = []
  for (const file of files) {
    if (!file.path.startsWith('packages/ai/src/')) continue
    const code = stripCommentsAndStrings(file.source)
    for (const hit of code.matchAll(/\.claimToken\(/g)) {
      const before = code.slice(0, hit.index)
      // `crossFence(` has to be open at this point, which for a thunk argument means the nearest
      // unclosed call expression before the claim is the fence's.
      const fence = before.lastIndexOf('crossFence(')
      if (fence >= 0) {
        const span = argumentsFrom(code, fence + 'crossFence'.length)
        if (hit.index > span.start && hit.index < span.end) continue
      }
      // The store's own declaration is not a call of it.
      if (/(?:async |readonly |abstract )?claimToken\s*\(/.test(code.slice(hit.index - 12, hit.index + 12))
        && file.path.includes('companion_session')) {
        continue
      }
      const line = code.slice(0, hit.index).split('\n').length
      problems.push(
        `${file.path}:${line} burns a pairing token outside crossFence(. The burn is THE fence: ` +
          `it is the one operation on the anonymous route that succeeds only for a caller ` +
          `presenting a credential this package minted and has not spent, and it is what mints ` +
          `the proof that disarms the anonymous-reach scope. A claim taken anywhere else is a ` +
          `request that crossed the fence with the scope still armed, so every guard after it ` +
          `goes quiet`
      )
    }
  }
  return problems
}

/** Rule 4: no cast to the brand outside its mint module. */
export function checkNoForeignFenceCast(files) {
  const problems = []
  const direct = /as\s+FenceCrossed\b/
  const laundered = /as\s+unknown\s+as\s+FenceCrossed\b/
  // The lookbehind is not decoration: `<FenceCrossed>` without it matches
  // `Promise<FenceCrossed>` and `AsyncLocalStorage<FenceCrossed>`, which are type ARGUMENTS.
  const angled = /(?<![A-Za-z0-9_$])<FenceCrossed>/
  for (const file of files) {
    if (file.path === MINT) continue
    stripCommentsAndStrings(file.source)
      .split('\n')
      .forEach((text, index) => {
        if (!direct.test(text) && !laundered.test(text) && !angled.test(text)) return
        problems.push(
          `${file.path}:${index + 1} casts to FenceCrossed outside ${MINT}. That is the cheapest ` +
            `escape from the compile error the brand produces: a value asserted into the brand ` +
            `disarms the anonymous-reach scope without the token burn ever having run`
        )
      })
  }
  return problems
}

/** Rule 5: an operation declared anonymous actually mounts something unauthenticated. */
export function checkDeclaredReachIsMounted(files) {
  const owner = files.find((file) => file.path === MOUNT)
  if (owner === undefined) {
    return [
      `${MOUNT} is not among the scanned files, so rule 5 has no subject and reports nothing ` +
        `rather than nothing being wrong`,
    ]
  }
  const problems = []
  // Comments blanked, strings kept: see {@link stripCommentsOnly} for the plant that forced it.
  const raw = stripCommentsOnly(owner.source)
  const record = /const\s+AI_ROUTE_REACH\s*:[^=]*=\s*\{([\s\S]*?)\n\}/.exec(raw)
  if (record === null) {
    problems.push(
      `${MOUNT} does not declare AI_ROUTE_REACH as an object literal, so rule 5 has no ` +
        `declaration to hold anything against and the reach of every route is whatever the ` +
        `mount sites happen to do`
    )
    return problems
  }
  const declared = [...record[1].matchAll(/(\w+):\s*'([a-z_]+)'/g)]
    .filter((hit) => hit[2] === ANONYMOUS)
    .map((hit) => hit[1])
  if (declared.length === 0) {
    problems.push(
      `${MOUNT}: no operation is declared '${ANONYMOUS}' in AI_ROUTE_REACH, so rule 5 is total ` +
        `over nothing. If the companion handoff has genuinely moved inside the group then this ` +
        `guard and K5's scope come out together, in a commit that says so`
    )
    return problems
  }

  for (const operation of declared) {
    const mounted = [...raw.matchAll(/mountUnauthenticated\(/g)].some((hit) => {
      const span = argumentsFrom(raw, hit.index + hit[0].length - 1)
      return new RegExp(`'${operation}'`).test(raw.slice(span.start, span.end))
    })
    if (mounted) continue
    problems.push(
      `${MOUNT}: ${operation} is declared '${ANONYMOUS}' in AI_ROUTE_REACH and no ` +
        `mountUnauthenticated( call names it. The declaration is then a statement about a route ` +
        `that does not exist, and the mechanism it describes arms nothing: rule 1 forbids an ` +
        `unscoped registration and this is the direction that catches the declaration outliving ` +
        `its route`
    )
  }

  return problems
}

/** All five rules. */
export function auditAnonymousRouteScope(files) {
  return [
    ...checkRoutesOutsideTheGroupAreScoped(files),
    ...checkScopeHasOneEntrance(files),
    ...checkFenceWrapsTheClaim(files),
    ...checkNoForeignFenceCast(files),
    ...checkDeclaredReachIsMounted(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src and tests (K5, the anonymous route scope and its fence)',
    dirs: ['packages/ai/src', 'packages/ai/tests'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditAnonymousRouteScope(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-anonymous-route-scoped: ${problems.length} violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-anonymous-route-scoped: OK (${files.length} AI file(s); every route outside the ` +
      'group goes through the mount helper, one entrance to the scope, the fence is the sole ' +
      'wrapper of the token burn, no foreign cast to the brand, and every declared anonymous ' +
      'operation mounts one).'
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
  const one = (problems) => problems.length === 1

  // A faithful miniature of the real file: all four declared spans, the chain between them,
  // and one registration in each place the real one has one. A fixture missing a span measures
  // the "declared span is not in this file" arm instead of the rule, which is how the first
  // version of this suite passed over a span reader that returned empty ranges.
  const cleanMount = {
    path: MOUNT,
    source: [
      "const AI_ROUTE_REACH: Record<AiRouteOperation, AiRouteReach> = {",
      "  chat: 'authenticated',",
      "  companion: 'anonymous_prologue',",
      '}',
      '',
      'function mountUnauthenticated(',
      '  routerService: typeof router,',
      '  operation: AiRouteOperation,',
      '  path: string,',
      '  handler: (ctx: HttpContext) => Promise<void>',
      '): ReturnType<typeof router.post> {',
      "  if (AI_ROUTE_REACH[operation] !== 'anonymous_prologue') throw new Error('no')",
      '  return routerService.post(path, async (ctx) => runAnonymouslyReachable(() => handler(ctx)))',
      '}',
      '',
      'export function multitenancyAiRoutes(options) {',
      '  let mountCompanionAttach: (() => void) | undefined',
      '  if (companionMounted) {',
      "    const handoff = mountUnauthenticated(router, 'companion', `${prefix}/companion/handoff`, async (ctx) =>",
      '      (await load()).handoff(ctx)',
      '    )',
      '    mountCompanionAttach = () => {',
      "      router.post('/companion', async (ctx) => (await load()).attach(ctx))",
      '    }',
      '  }',
      '  const mount: Record<AiRouteOperation, () => AiMountOutcome> = {',
      '    chat: () => {',
      "      router.post('/chat', async (ctx) => (await load()).chat(ctx))",
      "      return { registered: ['/chat'] }",
      '    },',
      '    companion: () => {',
      "      if (mountCompanionAttach === undefined) return { skipped: 'companion_disabled' }",
      '      mountCompanionAttach()',
      "      return { registered: ['/companion', '/companion/handoff'] }",
      '    },',
      '  }',
      '  const group = router.group(() => {',
      '    for (const operation of AI_ROUTE_OPERATIONS) {',
      '      if (mounted.has(operation)) mount[operation]()',
      '    }',
      '  })',
      '}',
      '',
    ].join('\n'),
  }
  const cleanMint = {
    path: MINT,
    source: [
      'declare const fenceCrossedBrand: unique symbol',
      'export type FenceCrossed = { readonly [fenceCrossedBrand]: true }',
      'const anonymousReach = new AsyncLocalStorage()',
      'export function runAnonymouslyReachable(handler) {',
      '  return anonymousReach.run({ crossed: false }, handler)',
      '}',
      'export async function crossFence(claim) {',
      '  const burned = await claim()',
      "  return burned ? { kind: 'crossed', proof: {} as FenceCrossed } : { kind: 'refused' }",
      '}',
      '',
    ].join('\n'),
  }
  const cleanController = {
    path: 'packages/ai/src/companion/ai_companion_controller.ts',
    source: [
      '      const fence = await crossFence(() =>',
      '        this.deps.store.claimToken({ tenantId: tenant.id, sessionId, tokenMac })',
      '      )',
      "      if (fence.kind === 'refused') {",
      '        leaveAnonymousReach(fence.proof)',
      '      }',
      '',
    ].join('\n'),
  }
  const clean = [cleanMount, cleanMint, cleanController]
  const mountWith = (replace, withText) => [
    { path: MOUNT, source: cleanMount.source.replace(replace, withText) },
  ]

  // Rule 1.
  check(
    '1 the clean mount registers nothing unscoped',
    checkRoutesOutsideTheGroupAreScoped([cleanMount]).length === 0
  )
  check(
    '1 a bare router.post outside the group is a finding',
    one(
      checkRoutesOutsideTheGroupAreScoped(
        mountWith(
          "    const handoff = mountUnauthenticated(router, 'companion', `${prefix}/companion/handoff`, async (ctx) =>\n      (await load()).handoff(ctx)\n    )",
          "    const handoff = router.post(`${prefix}/companion/handoff`, async (ctx) => (await load()).handoff(ctx))"
        )
      )
    )
  )
  check(
    '1 a router.get outside the group is a finding too',
    one(
      checkRoutesOutsideTheGroupAreScoped(
        mountWith(
          'export function multitenancyAiRoutes(options) {',
          "export function multitenancyAiRoutes(options) {\n  router.get('/health', async (ctx) => ctx.response.ok({}))"
        )
      )
    )
  )
  check(
    '1 registrations INSIDE the group callback are not findings',
    checkRoutesOutsideTheGroupAreScoped([cleanMount]).length === 0
  )
  check(
    '1 a `router.post(` inside a COMMENT in the group is not a registration',
    checkRoutesOutsideTheGroupAreScoped(
      mountWith(
        '  const group = router.group(() => {',
        "  // a comment mentioning router.post( outside any group\n  const group = router.group(() => {"
      )
    ).length === 0
  )
  check(
    '1 a missing mount file is a named finding',
    one(checkRoutesOutsideTheGroupAreScoped([cleanMint]))
  )

  // Rule 2.
  check('2 the clean tree has one entrance', checkScopeHasOneEntrance(clean).length === 0)
  check(
    '2 a second production caller is a finding',
    one(
      checkScopeHasOneEntrance([
        ...clean,
        {
          path: 'packages/ai/src/chat/routes/chat.ts',
          source: 'runAnonymouslyReachable(() => handler(ctx))\n',
        },
      ])
    )
  )
  check(
    '2 a caller in the TEST tier is not a second entrance',
    checkScopeHasOneEntrance([
      ...clean,
      {
        path: 'packages/ai/tests/@guarantees/security/unit/x.spec.ts',
        source: 'await runAnonymouslyReachable(() => controller.handoff(ctx))\n',
      },
    ]).length === 0
  )
  check(
    '2 no caller at all is a finding and not silence',
    one(checkScopeHasOneEntrance([cleanMint, { path: MOUNT, source: 'const x = 1\n' }]))
  )
  check(
    '2 a mint that does not declare the entrance is a finding',
    one(checkScopeHasOneEntrance([{ path: MINT, source: 'const x = 1\n' }, cleanMount]))
  )

  // Rule 3.
  check('3 the clean claim is inside the fence', checkFenceWrapsTheClaim(clean).length === 0)
  check(
    '3 a claim outside crossFence is a finding',
    one(
      checkFenceWrapsTheClaim([
        {
          path: 'packages/ai/src/companion/ai_companion_controller.ts',
          source:
            '      const burned = await this.deps.store.claimToken({ tenantId, sessionId, tokenMac })\n',
        },
      ])
    )
  )
  check(
    '3 a claim named in a COMMENT is not a call',
    checkFenceWrapsTheClaim([
      {
        path: 'packages/ai/src/companion/x.ts',
        source: '// the sole wrapper of store.claimToken( is crossFence\n',
      },
    ]).length === 0
  )

  // Rule 4.
  check('4 the clean tree casts only in the mint', checkNoForeignFenceCast(clean).length === 0)
  check(
    '4 a foreign cast to the brand is a finding',
    one(
      checkNoForeignFenceCast([
        {
          path: 'packages/ai/src/companion/x.ts',
          source: 'leaveAnonymousReach({} as FenceCrossed)\n',
        },
      ])
    )
  )
  check(
    '4 the laundered form is a finding',
    one(
      checkNoForeignFenceCast([
        { path: 'packages/ai/src/companion/x.ts', source: 'const p = v as unknown as FenceCrossed' },
      ])
    )
  )
  check(
    '4 `Promise<FenceCrossed>` is a type argument and not a cast',
    checkNoForeignFenceCast([
      {
        path: 'packages/ai/src/companion/x.ts',
        source: 'declare function f(): Promise<FenceCrossed>\n',
      },
    ]).length === 0
  )
  check(
    '4 a cast named in a STRING is not a cast, which is what a mutant row quotes',
    checkNoForeignFenceCast([
      {
        path: 'packages/ai/tests/@architecture/mutants/corpus/k5.mutants.ts',
        source: "const replacement = 'leaveAnonymousReach({} as FenceCrossed)'\n",
      },
    ]).length === 0
  )

  // Rule 5.
  check('5 the clean record mounts what it declares', checkDeclaredReachIsMounted(clean).length === 0)
  check(
    '5 a declared anonymous operation with no mount call is a finding',
    one(
      checkDeclaredReachIsMounted(
        mountWith(
          "    const handoff = mountUnauthenticated(router, 'companion', `${prefix}/companion/handoff`, async (ctx) =>\n      (await load()).handoff(ctx)\n    )",
          '    const handoff = undefined'
        )
      )
    )
  )
  check(
    '5 a mount call naming ANOTHER operation does not satisfy the declaration',
    one(
      checkDeclaredReachIsMounted(
        mountWith(
          "mountUnauthenticated(router, 'companion', `${prefix}/companion/handoff`",
          "mountUnauthenticated(router, 'chat', `${prefix}/companion/handoff`"
        )
      )
    )
  )
  check(
    '5 a record with no anonymous operation at all is a finding',
    one(
      checkDeclaredReachIsMounted(
        mountWith("  companion: 'anonymous_prologue',", "  companion: 'authenticated',")
      )
    )
  )
  check(
    '5 a missing record is a finding and not a pass',
    one(checkDeclaredReachIsMounted([{ path: MOUNT, source: 'const x = 1\n' }]))
  )

  // All five.
  check('all pass over the clean tree', auditAnonymousRouteScope(clean).length === 0)
  check(
    'the rules report together',
    // One breakage per rule over the FAITHFUL fixtures, not a fixture with every span missing.
    // A combined case whose findings are mostly "that span is not in this file" counts the
    // absence arms and says nothing about the rules, which is the shape this suite already paid
    // for once: the fixture it started with had two of the four spans and the span reader was
    // returning empty ranges underneath it.
    auditAnonymousRouteScope([
      {
        path: MOUNT,
        // Rule 1: the handoff registered bare. Rule 5: no mountUnauthenticated( call names the
        // operation the record still declares anonymous. Both from the one edit.
        source: cleanMount.source.replace(
          "    const handoff = mountUnauthenticated(router, 'companion', `${prefix}/companion/handoff`, async (ctx) =>\n      (await load()).handoff(ctx)\n    )",
          "    const handoff = router.post(`${prefix}/companion/handoff`, async (ctx) => (await load()).handoff(ctx))"
        ),
      },
      // Rule 2: the entrance exists and nothing in production calls it, because the mount above
      // no longer does.
      cleanMint,
      {
        path: 'packages/ai/src/companion/x.ts',
        // Rule 3 and rule 4, one line each.
        source: 'await this.deps.store.claimToken({})\nconst p = {} as FenceCrossed\n',
      },
      // FOUR AND NOT FIVE, and the missing one is worth the line: rule 2 is NOT exercised by this
      // fixture. Registering the handoff bare leaves `mountUnauthenticated` in the file with its
      // own `runAnonymouslyReachable(` inside it, so the mount is still a caller and the entrance
      // still has exactly one. Breaking rule 2 as well needs the helper deleted, which is a
      // different fixture, and it has its own three cases above.
    ]).length === 4
  )

  console.log(`check-ai-anonymous-route-scoped self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
