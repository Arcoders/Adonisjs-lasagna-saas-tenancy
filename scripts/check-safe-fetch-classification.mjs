// A SafeFetchError is never classified by its class alone. Repo-wide.
//
// `safeFetch` throws ONE class for four different events: the guard refusing to
// dial an address (a config fault, permanently true), a dial that did not complete
// (an outage, transient), a TLS handshake the far end rejected (the box is UP), and
// an abort (nobody failed). Reading `instanceof SafeFetchError` and acting on it
// answers none of those, and the shape reads correct, which is why it kept getting
// written. The real consequences it produced: a vendor's DNS blip reported as a
// blocked endpoint (a fatal 400 naming the operator's own config), a self-hosted box
// that was simply down reported as an SSRF refusal, and a client hang-up recorded as
// a provider-health failure against a breaker shared by every tenant on one API key.
//
// There are two honest ways to decide: call `isPinRefusal(err)` when the only
// question is "did the guard refuse this", or branch on `err.kind` when the remedies
// differ. `instanceof` is fine as a NARROWING ("is this even a safeFetch error"), so
// the rule is a COUNT: a file may not contain more class checks than decisions.
//
// THIS COUNT IS A FLOOR, AND IT IS WORTH SAYING SO. A file with one class check and
// one `isPinRefusal` satisfies it even when the class-check arm is the TERMINAL
// decision and quietly asserts "outage" for what may be a TLS rejection or an abort.
// That is not hypothetical: it is how the embedding adapter kept the bug for a whole
// round after the chat adapter was fixed, with this scan green the entire time.
// What the count CAN enforce repo-wide is that some decision exists at all, which is
// still worth having in packages that do not import the AI error codes.
//
// The sharp rule needs to know which verdict is harmful, and that is AI-specific:
// only `provider_unavailable` is a provider-health code, and only a health code
// feeds the breaker shared by every tenant on one operator key. It therefore lives
// in packages/ai/tests/@architecture/boundaries/ai_pin_refusal_is_not_a_class_check
// .spec.ts, which fails a module that reaches that verdict from a class check
// without branching on the kind first. Mutation-tested against exactly the shape
// described above; this scan stays green on that mutant, which is the honest
// division of labour and not an oversight.
//
// WHY THE CORPUS IS DERIVED. The first version of this rule lived in packages/ai and
// scanned `git ls-files packages/ai`. But `isPinRefusal` is KERNEL code on a public
// subpath, so the mistake is repo-wide, and the guard could not see the four sites
// outside that package that were making it — including the reference plugin an app
// author copies. A hardcoded package prefix is the same allow-list mistake the I9
// corpus was widened out of, so this asks git for every tracked TypeScript file and
// keeps the ones that mention the class.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const CLASS_CHECK = /instanceof\s+SafeFetchError/g
const PREDICATE_CALL = /\bisPinRefusal\s*\(/g
// Matched against the taxonomy's own vocabulary, not a bare `.kind`: `.kind` is also
// how AIContentPart discriminates text from image, and a loose match would let a file
// that merely handles content parts satisfy a rule about error classification.
const KIND_BRANCH =
  /\bkind\s*===\s*'(?:refused|transient|tls|aborted)'|case\s+'(?:refused|transient|tls|aborted)'/g

/** Blank comment lines so prose ABOUT the rule never counts as a use of it. */
function stripComments(source) {
  return source
    .split('\n')
    .map((line) => {
      const t = line.trim()
      return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') ? '' : line
    })
    .join('\n')
}

function count(source, re) {
  return [...source.matchAll(re)].length
}

/**
 * Every tracked `.ts` that mentions SafeFetchError, minus the places where writing
 * `instanceof` is the point rather than the bug: this scan, the guard specs that
 * assert on it, and the kernel module that DEFINES both the class and the predicate.
 */
function auditedCorpus() {
  // No pathspec glob: `git ls-files 'packages/**/*.ts'` silently drops depth-1 files
  // (the non-magic pathspec needs depth >= 2), which is exactly how a previous corpus
  // came to be missing routes.ts and index.ts. Ask for everything, filter here.
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .filter((p) => p.endsWith('.ts'))
    .filter((p) => !p.includes('/build/'))
    // A spec's job may legitimately be to construct one and assert on the class.
    .filter((p) => !/(^|\/)tests?\//.test(p) && !p.endsWith('.spec.ts'))
    // The definition site: `isPinRefusal` itself is the one place `instanceof` IS the
    // decision, and `url.ts`-style helpers around it are covered by core's own specs.
    .filter((p) => p !== 'packages/core/src/utils/safe_fetch.ts')

  const files = []
  for (const path of tracked) {
    const raw = readFileSync(join(ROOT, path), 'utf8')
    if (!raw.includes('SafeFetchError') && !raw.includes('isPinRefusal')) continue
    files.push({ path, code: stripComments(raw) })
  }
  return files
}

const corpus = auditedCorpus()

const offenders = corpus
  .map((file) => ({
    path: file.path,
    checks: count(file.code, CLASS_CHECK),
    decisions: count(file.code, PREDICATE_CALL) + count(file.code, KIND_BRANCH),
  }))
  .filter((f) => f.checks > 0 && f.decisions < f.checks)

// ANTI-INERT. Two ways this rule could pass while checking nothing: an empty corpus
// (a broken `git ls-files`, a changed filter), or a corpus that stopped reaching the
// packages the mistake actually lives in. Both are failures, not clean runs.
const reached = new Set(corpus.map((f) => f.path.split('/').slice(0, 2).join('/')))
const MUST_REACH = ['packages/core', 'packages/crypto', 'packages/ai']
const missing = MUST_REACH.filter((pkg) => !reached.has(pkg))

if (corpus.length === 0 || missing.length > 0) {
  console.error(
    `check-safe-fetch-classification: the corpus is not reaching the code it is about ` +
      `(${corpus.length} file(s) mention SafeFetchError; missing: ${missing.join(', ') || 'none'}). ` +
      `That is a broken scan, not a clean repo.`
  )
  process.exit(1)
}

if (offenders.length > 0) {
  console.error('These modules decide what a SafeFetchError MEANS from its class alone:\n')
  for (const f of offenders) {
    console.error(`  - ${f.path} (${f.checks} class check(s), ${f.decisions} decision(s))`)
  }
  console.error(
    '\nsafeFetch throws that class for a request it refused to make, one it made and\n' +
      'could not complete, one the far end rejected at TLS, and one the caller aborted.\n' +
      "Import isPinRefusal from '@adonisjs-lasagna/saas-tenancy/safe-fetch' and decide on\n" +
      'that, or branch on error.kind when the remedies differ. Otherwise a box that is\n' +
      'merely down gets reported as a security refusal.'
  )
  process.exit(1)
}

console.log(
  `check-safe-fetch-classification: OK (${corpus.length} file(s) across ${reached.size} package(s); ` +
    `no SafeFetchError is classified by its class alone).`
)
