#!/usr/bin/env node
// check-ai-doctor-nonempty-verdict: W8's narrow scan, and it is narrow on purpose.
//
// W8 of `design/ai-rebuild/05-egress.md` (D1-I8): "Nothing was looked at is never spelled the same
// way as nothing was wrong."
//
// THE SHAPE IT WATCHES. A doctor check whose `run` walks a population and pushes an issue per
// member answers `[]` when the population is empty, and in a doctor report `[]` is the shape of
// "I looked and found nothing wrong". Two of those were real: the endpoint probe iterated zero
// registered providers and returned `[]`, which is what a host that allow-lists a provider name
// whose registration never ran actually gets; and the sunset check would do the same for a
// `--tenant` filter that matches nothing, which is precisely when an operator is least able to tell
// an empty population from a clean one.
//
// **THIS IS AN HONEST WEAK MECHANISM AND W8 SAYS SO IN THOSE WORDS.** It prevents nothing. A future
// check can return `[]` for an empty population in a shape this rule does not read, and the
// invariant's own text says the second and third arms "buy a narrow scan plus a spec pinning each
// new code, and an operator-visible channel where there is silence today. They prevent nothing."
// What it does buy is that the next author who writes the shape has to answer for it.
//
// TWO RULES.
//
//   1. A `for (const x of <population>)` inside a `run(` of a doctor-check module must be preceded,
//      inside the same brace span, by a LENGTH TEST on that same population that returns or pushes.
//      The test has to name the population: a check that guards on something else has not said
//      anything about the thing it is about to walk.
//
//   2. EVERY ISSUE CODE A CHECK CAN PRODUCE IS DECLARED, in both directions, against
//      `DOCTOR_CODES`. That is the half that makes a new code visible at all: a code is the only
//      thing an operator can alert on, and one added without a row is a signal nobody is watching
//      for. The declaration is also what a spec pins, which is the second half of W8's weak
//      mechanism.
//
// WHAT THIS CANNOT DO, in those words. It cannot tell whether the issue a check pushes for an
// empty population SAYS anything useful, only that one exists. It reads `for (const … of …)` and
// not `.map`, `.filter`, `.forEach`, `.flatMap` or a `while`, so a check that walks a population
// any other way is outside it, which is the direction the invariant already calls honest-weak. And
// it says nothing about a check that returns `[]` before it reaches any loop, which is correct
// behaviour for a check whose subject is not configured at all.
//
// Run:  node scripts/check-ai-doctor-nonempty-verdict.mjs
//       node scripts/check-ai-doctor-nonempty-verdict.mjs --self-test

import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { stripComments } from './check-ai-host-seams-raced.mjs'
import { enclosingSpanRange } from './check-ai-host-seam.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Where the satellite's doctor checks live. */
export const CHECK_DIR = 'packages/ai/src/diagnostics'

/**
 * Populations a check may walk without a length test, and why.
 *
 * A row here is a judgement that the empty case is already said somewhere a reader will meet it, or
 * that the population cannot be empty. It is NOT an exemption list: each one names the file and
 * the population, so a second loop over the same name in another file still needs its own answer.
 */
export const WALKED_WITHOUT_A_LENGTH_TEST = Object.freeze({
  'ai_compliance_policy_check.ts:obligations':
    'A nested leaf rather than a population this check examined: the outer loop is over `profiles`, and a profile carrying no obligation is reported by the posture row that always pushes, with its in-force count.',
  'ai_compliance_policy_check.ts:requires':
    'The same, one level deeper: an obligation that requires no capability is an ordinary obligation, not a population nobody looked at, and the posture row counts it either way.',
  'ai_compliance_policy_check.ts:profiles':
    'Its emptiness IS reported, by the `ai_compliance_policy_posture` row that pushes unconditionally at the end of the run and carries the in-force count: a configured compliance block with no profile comes back as a posture of zero rather than as an empty list.',
  'ai_provider_circuit_check.ts:samples':
    'An empty snapshot means no credential has been observed yet, which this check already reports through the posture rows it pushes before the loop, including the disabled case and the inert re-route resolver. The loop reports only circuits that are NOT closed, so an empty result and an all-healthy result are deliberately the same clean answer.',
})

/** Source files of the diagnostics directory, in a stable order. */
export function checkSources(root = repoRoot) {
  const dir = join(root, CHECK_DIR)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((entry) => entry.endsWith('.ts'))
    .sort()
    .map((entry) => CHECK_DIR + '/' + entry)
}

/**
 * Rule 1: a loop over a population inside a `run(` is guarded by a length test on that population.
 *
 * The span is the enclosing braces of the loop, read through the same reader two other guards in
 * this directory had to adopt: a fixed line window let the plant it exists to catch land one line
 * past it, twice measured.
 */
export function checkLoopsAreGuarded(path, source, table = WALKED_WITHOUT_A_LENGTH_TEST) {
  const problems = []
  const bare = stripComments(source)
  if (!/\brun\s*\(/.test(bare)) return problems
  const file = path.slice(path.lastIndexOf('/') + 1)
  for (const hit of bare.matchAll(/for \(const \w+ of ([\w.?]+)\)/g)) {
    const population = hit[1]
    const bare_name = population.replace(/\?\./g, '.')
    const leaf = bare_name.slice(bare_name.lastIndexOf('.') + 1)
    if (Object.hasOwn(table, file + ':' + leaf)) continue
    const span = enclosingSpanRange(bare, hit.index)
    const before = span.text.slice(0, hit.index - span.start)
    const guarded = new RegExp(
      bare_name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.length\\s*(===\\s*0|<\\s*1|>\\s*0)'
    )
    if (!guarded.test(before)) {
      const line = bare.slice(0, hit.index).split('\n').length
      problems.push(
        `${path}:${line}: walks \`${population}\` with no length test on it first, so an empty ` +
          'population answers like a clean run. In a doctor report `[]` is the shape of "I looked ' +
          'and found nothing wrong", which is the one sentence W8 exists to stop being ambiguous.'
      )
    }
  }
  return problems
}

/** Rule 1 over every check, plus the reverse direction of its table. */
export function checkEveryLoop(sources, read, table = WALKED_WITHOUT_A_LENGTH_TEST) {
  const problems = []
  if (sources.length === 0) {
    problems.push(
      `${CHECK_DIR}: no doctor check at all, so this scan has no subject. A rule green over ` +
        'nothing is the shape this bundle punishes.'
    )
    return problems
  }
  const seen = new Set()
  for (const path of sources) {
    const source = read(path)
    const file = path.slice(path.lastIndexOf('/') + 1)
    const bare = stripComments(source)
    for (const hit of bare.matchAll(/for \(const \w+ of ([\w.?]+)\)/g)) {
      const name = hit[1].replace(/\?\./g, '.')
      seen.add(file + ':' + name.slice(name.lastIndexOf('.') + 1))
    }
    problems.push(...checkLoopsAreGuarded(path, source, table))
  }
  for (const key of Object.keys(table)) {
    if (!seen.has(key)) {
      problems.push(
        `WALKED_WITHOUT_A_LENGTH_TEST names ${key}, which no check walks. Either the loop is ` +
          'gone, in which case delete the row, or it was renamed, in which case the row follows it.'
      )
    }
    const why = table[key]
    if (typeof why !== 'string' || why.trim().length < 60) {
      problems.push(
        `WALKED_WITHOUT_A_LENGTH_TEST['${key}'] has no readable reason. A judgement recorded as ` +
          '"n/a" is not one.'
      )
    }
  }
  return problems
}

/**
 * What an issue code looks like in this package: prefixed, and every one of the declared list
 * matches it.
 *
 * A SHAPE RULE, and rule 3 is what keeps it honest. The code expression may be a ternary, so
 * every literal inside it is read, and a ternary carries literals that are not codes: the
 * circuit check compares `sample.state` against `‘open’` to choose between two codes. Reading
 * every literal without a shape test reported `open`, `info` and `warn` as undeclared codes.
 * Reading only prefixed ones would silently miss a code somebody writes without the prefix,
 * which is why rule 3 refuses a code expression that yields none.
 */
const CODE_SHAPE = /^(?:ai|app)_[a-z0-9_]+$/

/**
 * Every code expression in one source, as the list of code-shaped literals each one yields.
 *
 * The one reader, exported, so rule 2, rule 3 and the list they are held against cannot
 * disagree about what a code IS. The first version of this guard carried the pattern twice,
 * once in the rule and once in the script that wrote the list, and the two disagreed.
 */
export function codeExpressions(source) {
  const bare = stripComments(source)
  const found = []
  // LAZY TO THE NEXT PROPERTY, with no newline required: the tree writes an issue literal across
  // lines and a spec fixture writes one on a single line, and a pattern that wanted the newline
  // read the fixture's code and nothing else. A rule that only sees the formatting it expects is a
  // rule that goes quiet on the next author's.
  for (const hit of bare.matchAll(/code:([\s\S]*?)(?:severity|tenantId|message|scope|meta):/g)) {
    const literals = [...hit[1].matchAll(/'([a-z0-9_]+)'/g)].map((literal) => literal[1])
    // A DECLARATION IS NOT A USE, and this reader made that mistake on its first run over the
    // tree: `AiBudgetPosture`, `AiCostBudgetPosture` and `AiMemoryPosture` each declare
    // `code: string` on an interface, and an expression with NO literal in it is one of those, or
    // a code held in a variable. It is the fifth time a reader of mine has read a declaration as a
    // use, which is why the distinction is written here rather than inferred: a declaration says
    // what TYPE the field has and never what value it receives.
    //
    // The residue is stated rather than hidden: a code computed into a local before the push is
    // invisible to rule 2 and to rule 3 alike, because neither can see a value that is not written
    // at the push. Nothing in the tree does that today.
    if (literals.length === 0) continue
    const codes = literals.filter((literal) => CODE_SHAPE.test(literal))
    found.push({ at: bare.slice(0, hit.index).split(String.fromCharCode(10)).length, codes })
  }
  return found
}

/** Every code the checks can produce. */
export function producedCodes(sources, read) {
  const found = new Set()
  for (const path of sources) {
    for (const row of codeExpressions(read(path))) {
      for (const code of row.codes) found.add(code)
    }
  }
  return found
}

/**
 * Rule 3: a code expression yields at least one code-shaped literal.
 *
 * What stops {@link CODE_SHAPE} from being a silent filter: a code written without the prefix
 * would simply not be seen by rule 2, and this is what makes it red instead.
 */
export function checkEveryCodeIsShaped(sources, read) {
  const problems = []
  for (const path of sources) {
    for (const row of codeExpressions(read(path))) {
      if (row.codes.length === 0) {
        problems.push(
          `${path}:${row.at}: this issue pushes a code with no \`ai_\`/\`app_\` prefix, or none ` +
            'a literal can be read from. Rule 2 holds the codes against a declared list by that ' +
            'shape, so an unprefixed one would be invisible to it rather than caught.'
        )
      }
    }
  }
  return problems
}

/** Rule 2: the issue codes a check can produce, declared in both directions. */
export function checkCodesAreDeclared(sources, read, declared) {
  const problems = []
  const found = producedCodes(sources, read)
  if (found.size === 0) {
    problems.push(
      `${CHECK_DIR}: no issue code is produced by any check, so rule 2 has no subject. The codes ` +
        'moved or stopped being literals, and a code built at the push is a code no list can hold.'
    )
    return problems
  }
  for (const code of found) {
    if (!declared.includes(code)) {
      problems.push(
        `the checks produce \`${code}\`, which is not in DOCTOR_CODES. A code is the only thing an ` +
          'operator can alert on, so one that ships undeclared is a signal nobody is watching for.'
      )
    }
  }
  for (const code of declared) {
    if (!found.has(code)) {
      problems.push(
        `DOCTOR_CODES names \`${code}\`, which no check produces. A declared code nothing emits ` +
          'reads to an operator as a thing that can happen and cannot.'
      )
    }
  }
  return problems
}

/**
 * Every issue code the satellite's doctor checks can produce.
 *
 * Derived once by reading them and then PINNED, which is the arrangement W8 asks for: the scan
 * holds the list against the tree in both directions, so a code added or removed is a diff
 * somebody signs. Three of these are W8's own and are the reason the list exists at all:
 * `ai_endpoint_no_providers`, `ai_model_sunset_announced` and `ai_model_sunset_unread`.
 */
export const DOCTOR_CODES = Object.freeze([
  'ai_audit_anchored',
  'ai_audit_anchors_unreadable',
  'ai_audit_db_unavailable',
  'ai_audit_no_offsite_replication',
  'ai_audit_replication_above_head',
  'ai_audit_replication_current',
  'ai_audit_replication_lagging',
  'ai_audit_replication_unreadable',
  'ai_audit_table_missing',
  'ai_audit_unanchored',
  // K3 (D12-I3)'s posture check. Three codes and one of them is `info`, which is the anti-inert
  // half rather than noise: a check that returns an empty list on a healthy deployment reports "I
  // looked and found nothing wrong" in exactly the shape W8 is about, so a deployment whose
  // preparer strips says so out loud.
  'ai_budget_dynamic_plans',
  'ai_budget_no_operator_ceiling',
  'ai_budget_unbudgeted',
  'ai_budget_unbudgeted_acknowledged',
  'ai_companion_bounds',
  'ai_companion_gate_acknowledged',
  'ai_companion_gate_missing',
  'ai_compliance_policy_capability_deprecated',
  'ai_compliance_policy_obligation_expired',
  'ai_compliance_policy_posture',
  'ai_compliance_redis_key_prefix',
  // D7-I1's. A prefix that is PRESENT but not a string is the one value `resolveKeyPrefix`
  // refuses to let a sweep run on, and the check used to report it by returning `[]`, which in a
  // doctor report is the shape of "I looked and nothing is wrong". It is W8's own subject
  // arriving in a check W8 did not file.
  'ai_compliance_redis_key_prefix_unresolvable',
  'ai_compliance_redis_unreachable',
  'ai_cost_dynamic_plans',
  'ai_cost_no_operator_ceiling',
  'ai_cost_no_request_cap',
  'ai_cost_unbudgeted',
  'ai_cost_unbudgeted_acknowledged',
  'ai_embedding_binding_column_missing',
  'ai_embedding_binding_constraint_missing',
  'ai_embedding_binding_mismatch',
  'ai_embedding_binding_not_validated',
  'ai_embedding_binding_unreachable',
  'ai_embedding_binding_unread',
  'ai_embeddings_table_missing',
  'ai_endpoint_blocked',
  'ai_endpoint_degraded',
  'ai_endpoint_no_providers',
  'ai_endpoint_not_probed',
  'ai_endpoint_reachable',
  'ai_endpoint_tls_untrusted',
  'ai_endpoint_unauthorized',
  'ai_endpoint_unprobed',
  'ai_endpoint_unreachable',
  'ai_image_metadata_stripped_by_preparer',
  'ai_image_metadata_unstripped',
  'ai_image_metadata_unverifiable_format',
  'ai_idempotency_no_shared_tier',
  'ai_idempotency_shared_tier_unreadable',
  'ai_idempotency_single_pod_acknowledged',
  'ai_injection_classifier_wired',
  'ai_injection_structural_only',
  'ai_membership_gate_acknowledged',
  'ai_membership_gate_missing',
  'ai_memory_default_principal',
  'ai_model_sunset_announced',
  'ai_model_sunset_unread',
  'ai_provider_circuit_disabled',
  'ai_provider_circuit_half_open',
  'ai_provider_circuit_open',
  'ai_provider_circuit_reroute_enabled',
  'ai_provider_circuit_reroute_resolver_inert',
  'ai_provider_circuit_unreadable',
  'ai_providers_unavailable',
  'ai_purge_attribution_acknowledged',
  'ai_purge_attribution_unavailable',
  // B2 (D10-I2)'s five, which the `ai_semantic_cache` check brings. Four are postures and
  // one is the state boot refuses unless a host acknowledges it: `semanticCache` appeared in
  // no file under `services/` before this, so the one feature here that can hand a customer
  // an answer computed for somebody else had no code an operator could alert on at all.
  'ai_semantic_cache_absent',
  'ai_semantic_cache_disabled',
  'ai_semantic_cache_exact_only',
  'ai_semantic_cache_similarity_inert',
  'ai_semantic_cache_similarity_on',
  'ai_retrieval_gate_acknowledged',
  'ai_retrieval_gate_refused',
  'ai_tools_acknowledged',
  'ai_tools_action_auto_execute',
  'ai_tools_action_enabled',
  'ai_tools_action_needs_audit',
  'ai_tools_action_no_summary',
  'ai_tools_unauthorized',
  'app_role_superuser',
])

/** Every rule. */
export function auditDoctorVerdicts(sources, read) {
  return [
    ...checkEveryLoop(sources, read),
    ...checkCodesAreDeclared(sources, read, DOCTOR_CODES),
    ...checkEveryCodeIsShaped(sources, read),
  ]
}

function run() {
  const sources = checkSources()
  const read = (path) => readFileSync(join(repoRoot, path), 'utf8')
  const problems = auditDoctorVerdicts(sources, read)
  console.log(
    `check-ai-doctor-nonempty-verdict: ${sources.length} doctor check module(s), ` +
      `${DOCTOR_CODES.length} declared issue code(s), ` +
      `${Object.keys(WALKED_WITHOUT_A_LENGTH_TEST).length} loop(s) declared as needing no length ` +
      'test.'
  )
  if (problems.length > 0) {
    console.error(
      `check-ai-doctor-nonempty-verdict: ${problems.length} W8 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    'check-ai-doctor-nonempty-verdict: OK (every walked population is length-tested or declared, ' +
      'and the issue codes agree with the tree in both directions).'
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

  const guarded = [
    'export function aCheck(deps) {',
    '  return {',
    '    async run(ctx) {',
    '      if (ctx.tenants.length === 0) {',
    "        return [{ code: 'ai_budget_absent', severity: 'info' }]",
    '      }',
    '      const issues = []',
    '      for (const tenant of ctx.tenants) {',
    '        issues.push(probe(tenant))',
    '      }',
    '      return issues',
    '    },',
    '  }',
    '}',
    '',
  ].join('\n')

  const bare = guarded.replace(
    "      if (ctx.tenants.length === 0) {\n        return [{ code: 'ai_budget_absent', severity: 'info' }]\n      }\n",
    ''
  )

  check(
    'rule 1: a guarded loop is clean',
    checkLoopsAreGuarded(CHECK_DIR + '/a_check.ts', guarded, {}).length === 0
  )
  check(
    'rule 1: an unguarded loop is red, naming the population',
    checkLoopsAreGuarded(CHECK_DIR + '/a_check.ts', bare, {}).some((problem) =>
      problem.includes('ctx.tenants')
    )
  )
  check(
    'rule 1: a length test on something ELSE does not count',
    checkLoopsAreGuarded(
      CHECK_DIR + '/a_check.ts',
      bare.replace('      const issues = []', '      const issues = []\n      if (other.length === 0) return []'),
      {}
    ).some((problem) => problem.includes('ctx.tenants'))
  )
  check(
    'rule 1: a `> 0` test counts, because a check may push rather than return',
    checkLoopsAreGuarded(
      CHECK_DIR + '/a_check.ts',
      bare.replace(
        '      const issues = []',
        "      const issues = []\n      if (ctx.tenants.length > 0) { void 0 } else { issues.push({ code: 'x' }) }"
      ),
      {}
    ).length === 0
  )
  check(
    'rule 1: a loop in a file with no `run(` is not a subject',
    checkLoopsAreGuarded(CHECK_DIR + '/helper.ts', 'for (const x of list) {\n  use(x)\n}\n', {}).length === 0
  )
  check(
    'rule 1: a declared population is admitted',
    checkLoopsAreGuarded(CHECK_DIR + '/a_check.ts', bare, {
      'a_check.ts:tenants': 'x'.repeat(70),
    }).length === 0
  )
  check(
    'rule 1: a length test in a comment does not count',
    checkLoopsAreGuarded(
      CHECK_DIR + '/a_check.ts',
      bare.replace('      const issues = []', '      // if (ctx.tenants.length === 0) return []\n      const issues = []'),
      {}
    ).some((problem) => problem.includes('ctx.tenants'))
  )

  const files = { [CHECK_DIR + '/a_check.ts']: guarded }
  const read = (path) => files[path] ?? ''
  check(
    'rule 1 reverse: a declared row no check walks is red',
    checkEveryLoop(Object.keys(files), read, { 'a_check.ts:ghosts': 'x'.repeat(70) }).some(
      (problem) => problem.includes('no check walks')
    )
  )
  check(
    'rule 1 reverse: a short reason is red',
    checkEveryLoop(Object.keys(files), read, { 'a_check.ts:tenants': 'short' }).some((problem) =>
      problem.includes('no readable reason')
    )
  )
  check(
    'rule 1: no check at all is red rather than green over nothing',
    checkEveryLoop([], read, {}).some((problem) => problem.includes('no doctor check at all'))
  )

  check(
    'rule 2: a produced code that is declared is clean',
    checkCodesAreDeclared(Object.keys(files), read, ['ai_budget_absent']).length === 0
  )
  check(
    'rule 2: an undeclared code is red',
    checkCodesAreDeclared(Object.keys(files), read, []).some((problem) =>
      problem.includes('not in DOCTOR_CODES')
    )
  )
  check(
    'rule 2: a declared code nothing produces is red the other way',
    checkCodesAreDeclared(Object.keys(files), read, ['ai_budget_absent', 'ai_ghost']).some(
      (problem) => problem.includes('no check produces')
    )
  )
  check(
    'rule 2: a code in a COMMENT is not produced',
    checkCodesAreDeclared(
      Object.keys(files),
      (path) => read(path) + "// code: 'ai_ghost' used to be pushed here\n",
      ['ai_budget_absent']
    ).length === 0
  )
  check(
    'rule 2: a code built in a TERNARY is read, which the first version missed entirely',
    (() => {
      const ternary =
        'async run(ctx) {' +
        String.fromCharCode(10) +
        '  issues.push({' +
        String.fromCharCode(10) +
        "    code: s === 'open' ? 'ai_a_open' : 'ai_a_half_open'," +
        String.fromCharCode(10) +
        "    severity: 'warn'," +
        String.fromCharCode(10) +
        '  })' +
        String.fromCharCode(10) +
        '}' +
        String.fromCharCode(10)
      const codes = producedCodes([CHECK_DIR + '/t.ts'], () => ternary)
      return codes.has('ai_a_open') && codes.has('ai_a_half_open') && !codes.has('open')
    })()
  )
  check(
    'rule 3: a DECLARATION of a code field is not a push, which cost this reader a run',
    checkEveryCodeIsShaped([CHECK_DIR + '/t.ts'], () =>
      'export interface Posture {' +
        String.fromCharCode(10) +
        '  code: string' +
        String.fromCharCode(10) +
        "  severity: 'info' | 'warn'" +
        String.fromCharCode(10) +
        '}' +
        String.fromCharCode(10)
    ).length === 0
  )
  check(
    'rule 3: an UNPREFIXED code literal is red, so the shape filter cannot go quiet',
    checkEveryCodeIsShaped([CHECK_DIR + '/t.ts'], () =>
      "issues.push({ code: 'gone_wrong', severity: 'warn', message: 'x' })" + String.fromCharCode(10)
    ).some((problem) => problem.includes('prefix'))
  )
  check(
    'rule 2: no code at all is red',
    checkCodesAreDeclared([CHECK_DIR + '/empty.ts'], () => 'export const x = 1\n', []).some(
      (problem) => problem.includes('no issue code')
    )
  )

  console.log(`check-ai-doctor-nonempty-verdict self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
