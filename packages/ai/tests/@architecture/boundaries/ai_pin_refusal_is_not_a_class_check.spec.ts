import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
// The definition of "the code this package ships" lives with the I9 guard. Reused
// rather than re-derived: two answers to that question is how one of them ends up
// scanning half the package, which is the bug this very import exists downstream of.
import { auditedCorpus } from '../../../../../scripts/check-ai-invariant-9.mjs'

/**
 * `safeFetch` throws `SafeFetchError` for FOUR different events, and the class
 * alone cannot tell any of them apart.
 *
 * `url_blocks_private` is the guard REFUSING to dial an address: a config fault,
 * permanently true, fatal. `network_error` and `url_dns_failure` are the guard
 * having dialed and found nothing there: an outage, transient, retryable. A
 * rejected TLS handshake is a box that IS up behind a certificate this host does
 * not trust. An abort is the caller having hung up, where nobody failed at all.
 *
 * Four call sites in this package read `instanceof SafeFetchError` and treated
 * all of them as the first one. The consequences were not cosmetic. A vendor's DNS
 * blip came back as `byok_endpoint_blocked`, a fatal 400 naming the operator's own
 * configuration for something that would have cleared on retry. A self-hosted box
 * that was simply down, which is the single case the reachability probe exists
 * for, was reported to the operator as an SSRF refusal and sent them to audit
 * their origin list instead of starting the model server.
 *
 * The first repair asked one boolean predicate, `isPinRefusal`, which was right
 * only while there were two outcomes. There are four, so the kernel now carries a
 * `kind` and a caller may decide either way: ask `isPinRefusal` when the only
 * question is "did the guard refuse this", or branch on `kind` when the remedies
 * differ. What stays forbidden is the shape that started all of it — deciding what
 * the error MEANS from its class, which reads correct and is not.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const CLASS_CHECK = /instanceof\s+SafeFetchError/g
// A CALL, with its parenthesis. The first version of this rule asked only whether the
// name appeared in the file, and the mutant that proved it useless was the obvious one:
// delete the decision and leave the import. The name was still there and the guard was
// still green. Counting calls is what makes the assertion about what the file DOES.
const PREDICATE_CALL = /\bisPinRefusal\s*\(/g
// The other honest way to decide, and the stronger one: branch on the kernel's
// failure taxonomy. Matched against the taxonomy's OWN vocabulary rather than a bare
// `.kind`, because `.kind` is also how `AIContentPart` discriminates text from image
// — a loose match would let a file that merely handles content parts satisfy a rule
// about error classification, which is a guard passing for the wrong reason.
const KIND_BRANCH =
  /\bkind\s*===\s*'(?:refused|transient|tls|aborted)'|case\s+'(?:refused|transient|tls|aborted)'/g

function count(source: string, re: RegExp): number {
  return [...source.matchAll(re)].length
}

/**
 * How far after an `instanceof SafeFetchError` the arms that decide on it can
 * reasonably live. Scoped rather than whole-file because the same file often names
 * a code for an unrelated reason: the ingestion service defaults an unknown error to
 * `provider_unavailable` thirty lines ABOVE its safeFetch catch, which has nothing
 * to do with classifying one, and a file-level match called that a violation.
 */
const DECISION_WINDOW = 45

/** Lines within the window following each `instanceof SafeFetchError`. */
function windowsAfterClassCheck(source: string): string[] {
  const lines = source.split('\n')
  const windows: string[] = []
  lines.forEach((line, i) => {
    if (/instanceof\s+SafeFetchError/.test(line)) {
      windows.push(lines.slice(i, i + DECISION_WINDOW + 1).join('\n'))
    }
  })
  return windows
}

/** Does any narrowing lead to the provider-health verdict inside its window? */
function healthVerdictFromClassCheck(source: string): boolean {
  return windowsAfterClassCheck(source).some((w) => /'provider_unavailable'/.test(w))
}

/** Does every narrowing that reaches the health verdict also branch on the kind? */
function kindBranchFromClassCheck(source: string): boolean {
  return windowsAfterClassCheck(source)
    .filter((w) => /'provider_unavailable'/.test(w))
    .every((w) => new RegExp(KIND_BRANCH.source).test(w))
}

/** Comment lines are blanked, so prose about the rule never counts as a violation. */
function stripComments(source: string): string {
  return source
    .split('\n')
    .map((line) => {
      const t = line.trim()
      return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') ? '' : line
    })
    .join('\n')
}

function shippedSources(): Array<{ path: string; code: string }> {
  const paths: string[] = auditedCorpus()
  return paths.map((path) => ({
    path,
    code: stripComments(readFileSync(join(REPO_ROOT, path), 'utf8')),
  }))
}

test.group('Architectural: what a SafeFetchError means is never decided by its class', () => {
  test('every class check is matched by a real decision in the same module', ({ assert }) => {
    // Matched one for one. The class check is allowed as a NARROWING (is this even a
    // safeFetch error), which is how the ingestion path uses it, but it may never be
    // the whole decision: somewhere in that module the refusal has to be told from
    // the failed connection, and there are exactly two ways to ask.
    const offenders = shippedSources()
      .map((file) => ({
        path: file.path,
        checks: count(file.code, CLASS_CHECK),
        decisions: count(file.code, PREDICATE_CALL) + count(file.code, KIND_BRANCH),
      }))
      .filter((file) => file.checks > 0 && file.decisions < file.checks)
      .map((file) => `${file.path} (${file.checks} class check(s), ${file.decisions} decision(s))`)

    assert.deepEqual(
      offenders,
      [],
      [
        'These modules decide what a SafeFetchError MEANS from its class alone:',
        ...offenders.map((p) => `  - ${p}`),
        '',
        'safeFetch throws that class for a request it refused to make, one it made',
        'and could not complete, one the far end rejected at TLS, and one the caller',
        'aborted. Import isPinRefusal from',
        "'@adonisjs-lasagna/sol/safe-fetch' and decide on that, or branch on",
        'error.kind when the remedies differ. Otherwise a box that is merely down',
        'gets reported as a security refusal.',
      ].join('\n')
    )
  })

  test('a provider-health verdict is never reached without branching on the kind', ({ assert }) => {
    // The count rule above is a FLOOR, and on its own it is too weak: a file with one
    // `instanceof` and one `isPinRefusal` satisfies it while the instanceof arm is
    // the terminal decision. That is exactly how the embedding adapter kept the bug
    // after the chat adapter was fixed, and both gates stayed green.
    //
    // This is the sharp version, and it is AI-specific because the harm is: only
    // `provider_unavailable` is a PROVIDER-HEALTH code, and only a health code feeds
    // the breaker shared by every tenant on one operator key. So a module allowed to
    // reach that verdict from a safeFetch failure must have told the four kinds apart
    // first. A module that collapses everything to ONE non-health code is fine and is
    // deliberately not caught here: the ingestion path does that on purpose, with the
    // reasoning written next to it, because a caller-supplied URL needs the same fix
    // either way.
    const offenders = shippedSources()
      .filter(
        (file) => healthVerdictFromClassCheck(file.code) && !kindBranchFromClassCheck(file.code)
      )
      .map((file) => file.path)

    assert.deepEqual(
      offenders,
      [],
      [
        'These modules turn a safeFetch failure into provider_unavailable without',
        'asking which of the four kinds it was:',
        ...offenders.map((p) => `  - ${p}`),
        '',
        'provider_unavailable is a PROVIDER-HEALTH code and opens a circuit keyed on the',
        'API-key fingerprint, which every tenant on that key shares. A rejected TLS',
        'handshake and a caller hang-up are not the provider being sick. Branch on',
        'error.kind before reaching that verdict.',
      ].join('\n')
    )
  })

  test('ANTI-INERT: the health-code rule governs modules that actually exist', ({ assert }) => {
    // If nothing both classifies a SafeFetchError and can reach the health verdict,
    // the rule above passes vacuously and would keep passing after a refactor moved
    // the mapping somewhere it cannot see.
    const governed = shippedSources().filter((file) => healthVerdictFromClassCheck(file.code))
    assert.isAtLeast(
      governed.length,
      2,
      'both egress adapters (chat and embedding) must be inside this rule; if neither ' +
        'is, the corpus or the mapping moved and the rule is no longer watching anything'
    )
  })

  test('the rule is not inert: the call sites it governs still exist', ({ assert }) => {
    // If this drops to zero the rule above passes vacuously forever, which is how a
    // guard outlives the thing it guards without anybody noticing.
    const classifiers = shippedSources().filter((file) => count(file.code, CLASS_CHECK) > 0)

    assert.isAtLeast(
      classifiers.length,
      3,
      'no module classifies a SafeFetchError any more; either this rule is obsolete ' +
        'or the corpus stopped reaching the providers'
    )
  })

  test('and the corpus reaches the files the rule is about', ({ assert }) => {
    const scanned = new Set(shippedSources().map((file) => file.path))

    for (const expected of [
      'packages/ai/src/egress/providers/base_provider.ts',
      'packages/ai/src/egress/providers/openai_compatible_embedding_provider.ts',
      'packages/ai/src/retrieval/embedding_ingestion_service.ts',
    ]) {
      assert.isTrue(scanned.has(expected), `${expected} must be inside the scanned corpus`)
    }
  })
})
