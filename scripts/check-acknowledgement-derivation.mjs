#!/usr/bin/env node
/**
 * HLT-04's guard: the acknowledgement key set is DERIVED from the config types, at both levels.
 *
 * ## WHAT THE COMPILER ALREADY HOLDS, AND WHY THAT IS NOT ENOUGH
 *
 * `ACKNOWLEDGEMENT_LINE` is a `Record<AnyAcknowledgementFlag, string>`, so a flag added to
 * `MultitenancyConfig` or to its `isolation` block is a compile error until somebody writes what it
 * waives. That is a strong mechanism and this gate does not duplicate it, which is the redundant
 * device this bundle punishes.
 *
 * What the compiler CANNOT see is the derivation being replaced. `AnyAcknowledgementFlag` is
 * `AcknowledgementFlag | IsolationAcknowledgementFlag`, each an `Extract<keyof ..., \`acknowledge${string}\`>`,
 * and rewriting either as a literal union of the names that happen to exist today typechecks
 * cleanly, keeps every current row, and silently stops covering the next flag. The report would
 * then be exactly the hand-written list HLT-04's extension of 2026-09-17 exists to replace.
 *
 * **AND THAT IS NOT HYPOTHETICAL HERE: it is the state this invariant found.** `AcknowledgementFlag`
 * read `keyof MultitenancyConfig` only, so the three flags in the `isolation` block were outside
 * the one type that ties a flag name to the configuration, and `types/isolation_config.ts` says so
 * about itself. Three of seven waivers were uncovered by the mechanism meant to cover them, for a
 * reason that had nothing to do with security: `11-config-boot.md` adjudicated their PLACEMENT
 * against a top-level field budget.
 *
 * ## THE RULES
 *
 *   1. Both derivations exist and each is an `Extract<keyof ...>` over a template literal, not a
 *      literal union. Rule 1b: the union type names both.
 *   2. Every `acknowledge*` field declared in either config interface has a row in
 *      `ACKNOWLEDGEMENT_LINE`. This is what the compiler holds, re-derived from the SOURCE text, so
 *      the gate still answers on a tree that does not typecheck.
 *   3. The counts bind in both directions: a row naming a field no interface declares is a
 *      violation too, because a removed flag leaves a line an operator can never see explained.
 *   4. Anti-inert: the gate found the fields and the rows at all, so a refactor that renames the
 *      table reports a violation rather than passing over an empty subject.
 *
 * Run:        node scripts/check-acknowledgement-derivation.mjs
 * Self-test:  node scripts/check-acknowledgement-derivation.mjs --self-test
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const F = {
  config: 'packages/sol/src/types/config.ts',
  isolation: 'packages/sol/src/types/isolation_config.ts',
  report: 'packages/sol/src/health/acknowledgement_report.ts',
}

/** Comments blanked, strings kept: the subjects here are identifiers and type expressions. */
export function stripComments(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? text.length : end + 2
      out += text.slice(i, stop).replace(/[^\n]/g, ' ')
      i = stop
      continue
    }
    if (text.startsWith('//', i)) {
      let end = text.indexOf('\n', i)
      if (end === -1) end = text.length
      out += ' '.repeat(end - i)
      i = end
      continue
    }
    out += text[i]
    i += 1
  }
  return out
}

/** Every `acknowledge*` property declared in an interface body of this source. */
export function declaredFlags(source) {
  const clean = stripComments(source)
  return [...clean.matchAll(/^\s*(acknowledge[A-Za-z0-9]*)\??\s*:/gm)].map((m) => m[1])
}

/** Every key of the `ACKNOWLEDGEMENT_LINE` record. */
export function tabledFlags(source) {
  const clean = stripComments(source)
  const start = clean.indexOf('ACKNOWLEDGEMENT_LINE')
  if (start === -1) return []
  const open = clean.indexOf('{', start)
  if (open === -1) return []
  let depth = 0
  let end = open
  for (let i = open; i < clean.length; i += 1) {
    if (clean[i] === '{') depth += 1
    else if (clean[i] === '}') {
      depth -= 1
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  const body = clean.slice(open, end)
  return [...body.matchAll(/['"]?(acknowledge[A-Za-z0-9]*)['"]?\s*:/g)].map((m) => m[1])
}

export function validate({ config, isolation, report }) {
  const v = []

  // Rule 1: both derivations are an Extract over a template literal, not a literal union.
  const cleanConfig = stripComments(config)
  const derivations = [
    ['AcknowledgementFlag', /export type AcknowledgementFlag =\s*Extract<\s*keyof [A-Za-z]+,\s*`acknowledge\$\{string\}`\s*>/],
    [
      'IsolationAcknowledgementFlag',
      /export type IsolationAcknowledgementFlag =\s*Extract<\s*keyof NonNullable<[^>]+>,\s*`acknowledge\$\{string\}`\s*>/,
    ],
  ]
  for (const [name, re] of derivations) {
    if (!re.test(cleanConfig)) {
      v.push(
        `${name} is not an Extract<keyof ...> over a template literal, so the key set is no longer derived from the config type and a new flag would not join it`
      )
    }
  }
  // Rule 1b: the union names both levels.
  if (
    !/export type AnyAcknowledgementFlag =\s*AcknowledgementFlag \| IsolationAcknowledgementFlag/.test(
      cleanConfig
    )
  ) {
    v.push(
      'AnyAcknowledgementFlag does not name both derivations, so one config level is outside the report key set, which is the exact state HLT-04 found'
    )
  }

  // Rules 2 and 3: the declared fields and the table bind in both directions.
  const declared = [...new Set([...declaredFlags(config), ...declaredFlags(isolation)])]
  const tabled = [...new Set(tabledFlags(report))]

  // Rule 4: anti-inert. An empty subject means the rule above examined nothing.
  if (declared.length === 0) {
    v.push(
      'no acknowledge* field was found in either config interface, so rules 2 and 3 examined nothing'
    )
  }
  if (tabled.length === 0) {
    v.push('ACKNOWLEDGEMENT_LINE has no rows the parser could find, so rule 2 examined nothing')
  }

  for (const flag of declared) {
    if (!tabled.includes(flag)) {
      v.push(
        `${flag} is declared in a config interface and has no row in ACKNOWLEDGEMENT_LINE, so a host can set it and the doctor will never say so`
      )
    }
  }
  for (const flag of tabled) {
    if (!declared.includes(flag)) {
      v.push(
        `ACKNOWLEDGEMENT_LINE names ${flag} and no config interface declares it, so the report explains a waiver no host can set`
      )
    }
  }

  return { violations: v, declared: declared.length, tabled: tabled.length }
}

function readAll() {
  return {
    config: readFileSync(join(ROOT, F.config)).toString('utf8'),
    isolation: readFileSync(join(ROOT, F.isolation)).toString('utf8'),
    report: readFileSync(join(ROOT, F.report)).toString('utf8'),
  }
}

function selfTest() {
  const base = readAll()
  let cases = 0
  let bad = 0
  const say = (name, ok, detail = '') => {
    cases += 1
    if (!ok) bad += 1
    console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail ? '  ' + detail : ''}`)
  }

  const run = (patch) => validate({ ...base, ...patch })

  say('the real tree is clean', run({}).violations.length === 0, JSON.stringify(run({}).violations))
  say('the real tree has a non-empty subject', run({}).declared > 0 && run({}).tabled > 0)
  say(
    'the two counts agree on the real tree',
    run({}).declared === run({}).tabled,
    `${run({}).declared} declared, ${run({}).tabled} tabled`
  )

  // Rule 1: the derivation replaced by a literal union, which typechecks and covers today's flags.
  say(
    'a literal union in place of the top-level derivation is red',
    run({
      config: base.config.replace(
        /export type AcknowledgementFlag =[\s\S]*?`acknowledge\$\{string\}`\s*>/,
        () => "export type AcknowledgementFlag = 'acknowledgeNoMembershipGate'"
      ),
    }).violations.some((x) => x.includes('AcknowledgementFlag is not an Extract'))
  )
  say(
    'a literal union in place of the isolation derivation is red',
    run({
      config: base.config.replace(
        /export type IsolationAcknowledgementFlag =[\s\S]*?`acknowledge\$\{string\}`\s*>/,
        () => "export type IsolationAcknowledgementFlag = 'acknowledgeUnadjudicatedEngineVersion'"
      ),
    }).violations.some((x) => x.includes('IsolationAcknowledgementFlag is not an Extract'))
  )
  say(
    'dropping the isolation level from the union is red, which is the state HLT-04 found',
    run({
      config: base.config.replace(
        'export type AnyAcknowledgementFlag = AcknowledgementFlag | IsolationAcknowledgementFlag',
        () => 'export type AnyAcknowledgementFlag = AcknowledgementFlag'
      ),
    }).violations.some((x) => x.includes('does not name both derivations'))
  )

  // Rule 2: a declared flag with no row.
  say(
    'a new top-level flag with no row is red',
    run({
      config: base.config.replace(
        '  acknowledgeNoMembershipGate',
        () => '  acknowledgeSomethingNew?: boolean\n  acknowledgeNoMembershipGate'
      ),
    }).violations.some((x) => x.includes('acknowledgeSomethingNew is declared'))
  )
  say(
    'a new isolation flag with no row is red',
    run({
      isolation: base.isolation.replace(
        '  acknowledgeUnhardenedAuditTriggers?: boolean',
        () => '  acknowledgeBrandNew?: boolean\n  acknowledgeUnhardenedAuditTriggers?: boolean'
      ),
    }).violations.some((x) => x.includes('acknowledgeBrandNew is declared'))
  )

  // Rule 3: the other direction.
  //
  // ANCHORED ON THE TABLE'S OPENING BRACE AND NOT ON A KEY, which this case paid for. It planted
  // against `  'acknowledgeNoMembershipGate':`, and `eslint --fix` applied prettier's
  // `quoteProps: as-needed` and unquoted all seven keys, so the fixture matched nothing and this
  // one case went red while the rule it tests was fine. A key's quoting belongs to the formatter;
  // the declaration line does not.
  say(
    'a row naming no declared field is red',
    run({
      report: base.report.replace(
        'export const ACKNOWLEDGEMENT_LINE: Record<AnyAcknowledgementFlag, string> = {',
        () =>
          "export const ACKNOWLEDGEMENT_LINE: Record<AnyAcknowledgementFlag, string> = {\n  acknowledgeGhostFlag: 'x',"
      ),
    }).violations.some((x) => x.includes('acknowledgeGhostFlag'))
  )

  // Rule 4: anti-inert, both halves.
  say(
    'a config with no acknowledge field at all is red rather than vacuously clean',
    run({ config: '', isolation: '' }).violations.some((x) => x.includes('examined nothing'))
  )
  say(
    'a renamed table is red rather than vacuously clean',
    run({ report: base.report.replace(/ACKNOWLEDGEMENT_LINE/g, () => 'SOMETHING_ELSE') }).violations.some(
      (x) => x.includes('examined nothing')
    )
  )

  // The parser's own corner: a commented-out flag is not a declaration.
  say(
    'a flag inside a block comment is not counted as declared',
    run({
      config: base.config.replace(
        '  acknowledgeNoMembershipGate',
        () => '  /* acknowledgeCommentedOut?: boolean */\n  acknowledgeNoMembershipGate'
      ),
    }).violations.length === 0
  )
  say(
    'a flag inside a line comment is not counted as declared',
    run({
      config: base.config.replace(
        '  acknowledgeNoMembershipGate',
        () => '  // acknowledgeLineCommented?: boolean\n  acknowledgeNoMembershipGate'
      ),
    }).violations.length === 0
  )

  console.log(
    `check-acknowledgement-derivation --self-test: ${cases} case(s), ${bad} failure(s)`
  )
  return bad === 0 ? 0 : 1
}

function main() {
  if (process.argv.includes('--self-test')) return selfTest()
  const out = validate(readAll())
  console.log(
    `check-acknowledgement-derivation: ${out.declared} declared flag(s) over two config levels, ${out.tabled} table row(s)`
  )
  for (const line of out.violations) console.error(`VIOLACION  ${line}`)
  if (out.violations.length === 0) {
    console.log(
      'check-acknowledgement-derivation: both key sets are derived and the table binds in both directions'
    )
  }
  return out.violations.length === 0 ? 0 : 1
}

if (import.meta.main) process.exit(main())
