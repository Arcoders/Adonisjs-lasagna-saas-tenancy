#!/usr/bin/env node
/**
 * PLT-01's scan: every seam of the `definePlugin` builder surface either mints a capability through
 * sol's invoker, or declares that it does not.
 *
 * WHAT THE INVARIANT ASKS FOR AND WHY THE SHAPE HAD TO CHANGE. `10-platform.md`'s PLT-01 asks for "a
 * source scan that the minting function is called from exactly the set of invocation sites derived
 * from the builder surface, so a new callback type added to `definePlugin` without a minting site
 * fails CI", and its own correction of 2026-09-15 then says the scan "cannot go green before"
 * middleware and the data-change subscriber are routed through the invoker as well. Wave 5 routes
 * the authorizer, the lifecycle hooks and the request macro, and `20-execution.md`'s own description
 * of the wave leaves middleware and capability callbacks "named as residue". So the predicate as
 * written is unsatisfiable in the wave that is supposed to land it, and a scan written to pass
 * anyway would be the inert guard this bundle is named after.
 *
 * SO IT IS A LEDGER, which is the shape `raw-transaction.debt.json` and `entry-directories.debt.json`
 * already have here: an unrouted seam is a ROW with a reason and the document that closes it, the
 * ledger only shrinks, and a seam with no row at all is red. That makes the invariant's real
 * property enforceable today: a NEW callback type added to `definePlugin` is red on its first run,
 * because it is neither routed nor declared, which is the sentence PLT-01's guard field ends on.
 *
 * THE SEAM SET IS DERIVED AND NOT LISTED, which is the half worth the parser. `definePlugin`'s
 * `#registerEntry` switches over `entry.kind` with `default: assertNever(entry)`, so the compiler
 * already holds the set exhaustive against `PluginBootEntry`. Rule 1 reads the `case` labels out of
 * that switch, and rule 2 reads each case body for the module it imports, so both the seam set and
 * the module that invokes each seam come from the dispatcher rather than from a table here. A list
 * in this file would be a second declaration of the builder surface, and the day the two disagreed
 * the gate would be measuring itself.
 *
 * RULE 1: the seam set is non-empty and every member has a module. A dispatcher that stops naming a
 * module in a case body, or that is reshaped so the labels cannot be read, is red rather than empty:
 * a scan whose subject set silently becomes zero is `check-isthmus-pillar.mjs`'s failure mode and
 * this repository has paid for it before.
 *
 * RULE 2: every seam is routed or declared, in BOTH directions. Routed means the seam's own module
 * calls `executeExtension` and passes `plugin` to it. Declared means a row in the ledger. A seam
 * that is both is red, because a declaration left behind by a seam somebody routed is how a ledger
 * stops meaning anything.
 *
 * RULE 3: `enterPluginInvocation` is called from exactly the declared set of files. It is the mint
 * AND the entry in one act, so a second caller is a second way to install a capability, and a
 * caller that is not the invoker is a way to install one without an invocation. The doctor is on
 * that list on purpose: `12-contracts.md` section 8's fifth decision keeps the minter a standalone
 * function precisely so PLT-03 can mint without running an extension.
 *
 * RULE 4: `pluginScope` is gone. `10-platform.md` section 5 asks for this by absence, and it is
 * worth a rule rather than a memory because the module was deleted and a re-introduction under the
 * same name would restore the exact predicate PLT-01 exists to remove.
 *
 * RULE 5: no `AsyncLocalStorage` in sol carries a trust flag. This is section 5's other acceptance
 * bullet and it is held literally: every `new AsyncLocalStorage<T>` is read, `T` is resolved to the
 * interface it names, and a member called `trusted` on that interface is a violation. What it
 * CANNOT do is judge whether a differently spelled member is a trust flag in disguise, and PLT-01's
 * block says in those words that the capability's `tenantPlane` is one bit however it is spelled;
 * what this rule holds is that the bit is derived from a declaration rather than decided at scope
 * entry and read as a boolean.
 *
 * RULE 6: every routed seam passes `plugin` on every invoker call it makes. Rule 2 asks whether the
 * module does it once; this asks whether it does it everywhere, because a module with two
 * invocation sites and one identity is a seam that is half contained. This is the one failure the
 * arrangement can still have, since an unnamed invocation installs no ambient pin.
 *
 * Run:  node scripts/check-plugin-capability-mint.mjs
 *       node scripts/check-plugin-capability-mint.mjs --self-test
 */
import { readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { globSync } from 'node:fs'

const ROOT = resolve(import.meta.dirname, '..')
const SOL = join(ROOT, 'packages', 'sol')
const DISPATCHER = 'src/plugin/define_plugin.ts'
const LEDGER = 'plugin-capability-mint.debt.json'

/** The mint, and the files allowed to call it. */
// @sol-invariant PLT-01 scan
export const MINT = 'enterPluginInvocation'
export const MINT_CALLERS = [
  'src/sdk/execute_extension.ts',
  // PLT-03's probe, added in the commit that landed it, and the reason rule 3's docblock named the
  // doctor before this entry existed: `12-contracts.md` section 8's fifth decision keeps the minter a
  // standalone function precisely so the doctor can mint WITHOUT running an extension, which is what
  // lets it answer whether the firewall would fire without a database. It is a second caller and
  // therefore a second way to install a capability, which is exactly what rule 3 refuses by default,
  // so it is listed rather than exempted and the list is held in both directions.
  'src/plugin/unpublished/plugin_firewall_probe.ts',
]
// @sol-invariant-end PLT-01

/** The predicate PLT-01 removes, held by absence. */
export const FORBIDDEN = 'pluginScope'

/**
 * Blank every comment and string literal, so a rule reads code and not prose about code.
 *
 * `check-ai-no-count-cast.mjs` paid for this one the hard way: the mutant corpus quotes the
 * forbidden spelling as TEXT, and a scan that reads text found a violation in the row that exists to
 * prove the scan works. The same applies here with more force, because every docblock in this wave
 * names `pluginScope` in order to explain why it is gone.
 */
export function strip(source) {
  let out = ''
  let i = 0
  const n = source.length
  while (i < n) {
    const two = source.slice(i, i + 2)
    if (two === '//') {
      while (i < n && source[i] !== '\n') {
        out += ' '
        i += 1
      }
      continue
    }
    if (two === '/*') {
      while (i < n && source.slice(i, i + 2) !== '*/') {
        out += source[i] === '\n' ? '\n' : ' '
        i += 1
      }
      out += '  '
      i += 2
      continue
    }
    const q = source[i]
    if (q === '"' || q === "'" || q === '`') {
      out += ' '
      i += 1
      while (i < n && source[i] !== q) {
        if (source[i] === '\\') {
          out += '  '
          i += 2
          continue
        }
        out += source[i] === '\n' ? '\n' : ' '
        i += 1
      }
      out += ' '
      i += 1
      continue
    }
    out += source[i]
    i += 1
  }
  return out
}

/**
 * The offset range of `#registerEntry`'s switch body inside the dispatcher.
 *
 * STRIP PRESERVES OFFSETS ONE FOR ONE, which is the property both halves of the derivation rest on
 * and which the self-test holds directly. A rule has to read the stripped copy to find STRUCTURE,
 * because a `case` inside a docblock is not a case; and it has to read the RAW copy to read the
 * seam's kind and its module specifier, because those are string literals and strip blanked them.
 * Two texts with the same offsets is what lets one rule do both.
 */
export function switchBody(stripped) {
  const at = stripped.indexOf('switch (entry.kind)')
  if (at === -1) return null
  let i = stripped.indexOf('{', at)
  if (i === -1) return null
  const start = i
  let depth = 0
  for (; i < stripped.length; i += 1) {
    if (stripped[i] === '{') depth += 1
    else if (stripped[i] === '}') {
      depth -= 1
      if (depth === 0) return { start, end: i + 1 }
    }
  }
  return null
}

/**
 * The seam table: one `{ kind, module }` row per arm of the dispatcher.
 *
 * `default:` is an arm too and it yields `kind: null`, which rule 1 reports. That is deliberate
 * rather than filtered: the dispatcher's `default` is `assertNever(entry)`, so if a future arm stops
 * being a string literal this gate must say so instead of quietly shrinking its subject set, which
 * is `check-isthmus-pillar.mjs`'s failure mode and is the one this repository has paid for.
 */
/**
 * The arms of a switch body: the `case` and `default` keywords at depth one, with their offsets.
 *
 * IT TRACKS BRACE DEPTH AND THE FIRST VERSION MATCHED TEXT, which cost a run and is the same class
 * this repository keeps paying for. A regex for `(case|default)` preceded by whitespace found the
 * `default` in `const { default: AuthorizerRegistry } = await import(...)`, the destructuring every
 * single arm of the real dispatcher opens with, so the first seam lost its module to the next
 * "arm" and the seam kinds came back as one real label and two nulls. A switch arm is a STATEMENT
 * at depth one inside the switch body; a binding pattern is not. Depth is the thing that tells them
 * apart, and a keyword is only an arm when it is also delimited on both sides, so `caseOf` and
 * `defaultValue` are not arms either.
 */
export function armsOf(stripped, range) {
  const out = []
  let depth = 0
  for (let i = range.start; i < range.end; i += 1) {
    const ch = stripped[i]
    if (ch === '{' || ch === '(' || ch === '[') depth += 1
    else if (ch === '}' || ch === ')' || ch === ']') depth -= 1
    else if (depth === 1 && (ch === 'c' || ch === 'd')) {
      for (const keyword of ['case', 'default']) {
        if (stripped.startsWith(keyword, i)) {
          const before = i === 0 ? ' ' : stripped[i - 1]
          const after = stripped[i + keyword.length] ?? ' '
          if (!/[A-Za-z0-9_$]/.test(before) && !/[A-Za-z0-9_$]/.test(after)) {
            out.push({ at: i, keyword })
            i += keyword.length - 1
          }
          break
        }
      }
    }
  }
  return out
}

export function seamTable(raw) {
  const stripped = strip(raw)
  const range = switchBody(stripped)
  if (range === null) return null
  const arms = armsOf(stripped, range)
  const out = []
  for (let k = 0; k < arms.length; k += 1) {
    const from = arms[k].at
    const to = k + 1 < arms.length ? arms[k + 1].at : range.end
    const slice = raw.slice(from, to)
    const label = arms[k].keyword === 'default' ? null : slice.match(/^case\s+'([^']+)'/)
    const spec = slice.match(/await import\(\s*'([^']+)'\s*\)/)
    out.push({
      kind: label === null ? null : label[1],
      module: spec === null ? null : spec[1],
      arm: arms[k].keyword,
      // The STRIPPED case body, for rule 7, and the first version of this field was the raw one.
      // That cost a run and it cost it in the rule written to catch a surviving plant: every arm
      // of the real dispatcher carries a comment EXPLAINING that it threads the plugin's name, so
      // a rule reading raw text found the word `name` in the prose and passed over a case body
      // that had stopped passing it. Four times in one wave a text matcher has read this
      // repository's own explanations as its subject. Structure comes from the stripped copy;
      // only the string literals, which strip blanks, are read from the raw one.
      body: strip(slice),
    })
  }
  return out
}

/** Resolve a dispatcher-relative specifier to a package-relative `.ts` path. */
export function resolveSpecifier(spec) {
  const base = DISPATCHER.split('/').slice(0, -1)
  const parts = spec.replace(/\.js$/, '.ts').split('/')
  const stack = [...base]
  for (const part of parts) {
    if (part === '.') continue
    else if (part === '..') stack.pop()
    else stack.push(part)
  }
  return stack.join('/')
}

/** Rule 1. */
export function checkSeamSet(table) {
  const v = []
  if (table === null) {
    v.push(
      `${DISPATCHER}: could not read the \`switch (entry.kind)\` dispatcher, so the seam set would ` +
        'be empty and every rule below would pass over nothing'
    )
    return v
  }
  if (table.length === 0) {
    v.push(`${DISPATCHER}: the dispatcher has no \`case\` labels, so this gate has no subject`)
  }
  for (const row of table) {
    if (row.arm === 'default') continue
    if (row.kind === null) {
      v.push(`${DISPATCHER}: a \`case\` label is not a string literal, so its seam kind cannot be read`)
    } else if (row.module === null) {
      v.push(
        `${DISPATCHER}: the \`${row.kind}\` case names no \`await import('...')\`, so this gate cannot ` +
          'find the module that invokes that seam. Derive it or the seam reads as unverifiable'
      )
    }
  }
  return v
}

/** Whether a module routes its seam through the invoker WITH an identity. */
export function routesWithIdentity(stripped) {
  for (const call of invokerCalls(stripped)) if (/\bplugin\b/.test(call)) return true
  return false
}

/** Every `executeExtension(...)` argument text in a stripped source. */
export function invokerCalls(stripped) {
  const out = []
  const needle = 'executeExtension('
  let i = stripped.indexOf(needle)
  while (i !== -1) {
    let depth = 0
    let j = i + needle.length - 1
    for (; j < stripped.length; j += 1) {
      if (stripped[j] === '(') depth += 1
      else if (stripped[j] === ')') {
        depth -= 1
        if (depth === 0) break
      }
    }
    out.push(stripped.slice(i + needle.length, j))
    i = stripped.indexOf(needle, j)
  }
  return out
}

/**
 * Rule 7: a routed seam's dispatcher case hands its registrar the plugin's name.
 *
 * A PLANT SURVIVED AND THAT IS WHY THIS RULE EXISTS. Dropping `name` from
 * `registerTenantRequestMacro(entry, name)` in `define_plugin.ts` left the whole suite green and
 * every other rule here green: the witness for macro attribution calls the installer directly, so
 * it never exercised the facade, and rules 2 and 6 read the seam's own module and never the
 * dispatcher that feeds it. So the identity could be lost at the one place every plugin's
 * registration passes through, and the only thing that would have noticed is a plugin author
 * reading a log line that said `host`.
 *
 * It is ONE-DIRECTIONAL on purpose. Routed implies the name must be in the case body; the converse
 * is false, because `capability` is declared unrouted and still threads its name for the
 * register-time trust gate `capability_registry.ts` runs at boot. A rule that demanded the converse
 * would refuse that, and it is the one seam where the identity matters without an invocation.
 *
 * WHAT IT CANNOT DO: it reads for the identifier the dispatcher binds `spec.name` to, so a case
 * that passes a DIFFERENT branded name is admitted. That is a weaker claim than "the right plugin",
 * and the honest version of it is that the dispatcher has one such binding in scope.
 */
export function checkDispatcherIdentity(table, routedKinds, identifier = 'name') {
  const v = []
  for (const row of table) {
    if (row.kind === null || !routedKinds.has(row.kind)) continue
    if (!new RegExp(`\\b${identifier}\\b`).test(row.body ?? '')) {
      v.push(
        `${row.kind}: the dispatcher's case routes this seam through sol's invoker and passes no ` +
          `\`${identifier}\` to its registrar, so every invocation of it mints for nobody. The ` +
          'identity has to arrive at registration: at invocation time there is nothing left to ask'
      )
    }
  }
  return v
}

/** Rules 2 and 6. */
export function checkRouting(table, ledger, read) {
  const v = []
  const declared = new Set(Object.keys(ledger))
  const seen = new Set()
  const routedKinds = new Set()
  for (const row of table) {
    if (row.kind === null || row.module === null) continue
    seen.add(row.kind)
    const path = resolveSpecifier(row.module)
    const source = read(path)
    const routed = source === null ? false : routesWithIdentity(strip(source))
    if (routed) routedKinds.add(row.kind)
    const isDeclared = declared.has(row.kind)
    if (routed && isDeclared) {
      v.push(
        `${row.kind}: ${path} routes through sol's invoker with an identity AND the ledger declares ` +
          'it unrouted. Delete the row in the commit that routed it, or the ledger stops meaning anything'
      )
    } else if (!routed && !isDeclared) {
      v.push(
        `${row.kind}: ${path} does not call sol's invoker with a \`plugin\` identity, and ${LEDGER} ` +
          'has no row for it. A plugin callback invoked without minting is PLT-01\'s whole subject: ' +
          'route it, or declare the seam with its reason and the wave that closes it'
      )
    }
    // Rule 6: every invoker call in a ROUTED seam's module carries the identity, not just one.
    if (routed && source !== null) {
      const calls = invokerCalls(strip(source))
      const bare = calls.filter((c) => !/\bplugin\b/.test(c))
      if (bare.length > 0) {
        v.push(
          `${row.kind}: ${path} calls sol's invoker ${calls.length} time(s) and ${bare.length} of them ` +
            'pass no `plugin`, so that invocation installs no ambient pin and runs unattributed'
        )
      }
    }
  }
  for (const kind of declared) {
    if (!seen.has(kind)) {
      v.push(
        `${LEDGER} declares \`${kind}\` unrouted and the dispatcher has no such seam. A row for a seam ` +
          'that does not exist is debt nobody can ever pay'
      )
    }
  }
  return { violations: v, routedKinds }
}

/** Rule 3. */
export function checkMintCallers(callersFound, allowed = MINT_CALLERS) {
  const v = []
  const permitted = new Set(allowed)
  for (const file of callersFound) {
    if (!permitted.has(file)) {
      v.push(
        `${file}: calls \`${MINT}\`, which is the mint AND the entry in one act. A second caller is a ` +
          'second way to install a capability. Add it to MINT_CALLERS with a reason, or route through the invoker'
      )
    }
  }
  for (const file of permitted) {
    if (!callersFound.includes(file)) {
      v.push(
        `${file}: is listed as a caller of \`${MINT}\` and does not call it. A stale entry widens the ` +
          'allowed set for free'
      )
    }
  }
  return v
}

/** Rule 4. */
export function checkForbidden(hits) {
  return hits.map(
    (file) =>
      `${file}: names \`${FORBIDDEN}\` in code. PLT-01 deleted that module: it published \`run\`, which ` +
        'had zero call sites, beside three readers that consulted what it never entered'
  )
}

/** Every `new AsyncLocalStorage<T>` type argument in a stripped source. */
export function storageTypes(stripped) {
  return [...stripped.matchAll(/new\s+AsyncLocalStorage\s*<([^>]*)>/g)].map((m) => m[1].trim())
}

/** Rule 5. */
export function checkNoTrustFlag(stores, memberOf) {
  const v = []
  for (const { file, type } of stores) {
    const members = memberOf(type)
    if (members === null) continue
    if (members.includes('trusted')) {
      v.push(
        `${file}: stores \`${type}\` in an AsyncLocalStorage and that type has a \`trusted\` member. ` +
          "`10-platform.md` section 5 asks that no store in sol carry a trust flag: the posture a " +
          'control reads must be derived from what the plugin declared, not decided once at entry'
      )
    }
  }
  return v
}

/* ---------------------------------------------------------------------------- disk */

function readSol(relative) {
  const path = join(SOL, relative)
  return existsSync(path) ? readFileSync(path, 'utf8') : null
}

function solSources() {
  return globSync('src/**/*.ts', { cwd: SOL })
    .map((f) => f.split('\\').join('/'))
    .sort()
}

/**
 * One interface's own members and the interfaces it extends, or null when the name is not declared.
 *
 * Returns `{ members, bases }` so the caller can walk the chain. It is split this way because the
 * walk is the part that was missing and the part a case has to be able to drive.
 */
export function declarationOf(name, sources, read) {
  const bare = name.replace(/<.*/, '').trim()
  for (const file of sources) {
    const stripped = strip(read(file) ?? '')
    const head = new RegExp(`interface\\s+${bare}\\s*(?:<[^{]*>)?\\s*(extends\\s+[^{]*)?\\{`).exec(stripped)
    if (head === null) continue
    const bases = (head[1] ?? '')
      .replace(/^extends\s+/, '')
      .split(',')
      .map((b) => b.replace(/<.*/, '').trim())
      .filter((b) => b.length > 0)
    const open = stripped.indexOf('{', head.index + head[0].length - 1)
    let depth = 0
    for (let i = open; i < stripped.length; i += 1) {
      if (stripped[i] === '{') depth += 1
      else if (stripped[i] === '}') {
        depth -= 1
        if (depth === 0) {
          const members = [
            ...stripped.slice(open, i).matchAll(/(?:^|\n)\s*(?:readonly\s+)?([A-Za-z0-9_$]+)\s*[?:(]/g),
          ].map((m) => m[1])
          return { members, bases }
        }
      }
    }
  }
  return null
}

/**
 * Every member a type exposes, its INHERITED ones included, or null when it cannot be resolved.
 *
 * THE WALK IS WHY THIS FUNCTION EXISTS AND A PLANT IS WHAT PUT IT HERE. The first version read one
 * interface body and stopped, and rule 5 then reported GREEN over a `trusted` member planted on
 * `PluginGrants`, because `PluginCapabilities` is `extends PluginGrants` plus the brand and its own
 * body carries nothing else. So the gate was blind to its whole subject through the very split
 * PLT-01 introduced to make the mint's annotation load bearing: a trust flag would have lived one
 * `extends` away from the only place the rule looked. Five plants went red against the real package
 * and this one survived, which is the measurement the rule rests on rather than a reading of it.
 */
export function membersOfTypeDeep(name, sources, read, seen = new Set()) {
  const bare = name.replace(/<.*/, '').trim()
  if (seen.has(bare)) return []
  seen.add(bare)
  const found = declarationOf(bare, sources, read)
  if (found === null) return null
  const out = [...found.members]
  for (const base of found.bases) {
    const inherited = membersOfTypeDeep(base, sources, read, seen)
    if (inherited !== null) out.push(...inherited)
  }
  return out
}

function membersOfType(name) {
  return membersOfTypeDeep(name, solSources(), readSol)
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest()

  const raw = readSol(DISPATCHER)
  if (raw === null) {
    console.error(`check-plugin-capability-mint: ${DISPATCHER} does not exist`)
    return 2
  }
  const ledgerRaw = readSol(LEDGER)
  if (ledgerRaw === null) {
    console.error(`check-plugin-capability-mint: ${LEDGER} does not exist`)
    return 2
  }
  const ledger = JSON.parse(ledgerRaw).unrouted ?? {}

  const table = seamTable(raw)
  const r1 = checkSeamSet(table)
  const routing = table === null ? { violations: [], routedKinds: new Set() } : checkRouting(table, ledger, readSol)
  const r2 = routing.violations
  const r7 = table === null ? [] : checkDispatcherIdentity(table, routing.routedKinds)

  const sources = solSources()
  const callers = []
  const forbidden = []
  const stores = []
  for (const file of sources) {
    const stripped = strip(readSol(file) ?? '')
    if (new RegExp(`\\b${MINT}\\s*\\(`).test(stripped)) callers.push(file)
    if (new RegExp(`\\b${FORBIDDEN}\\b`).test(stripped)) forbidden.push(file)
    for (const type of storageTypes(stripped)) stores.push({ file, type })
  }
  const r3 = checkMintCallers(callers)
  const r4 = checkForbidden(forbidden)
  const r5 = checkNoTrustFlag(stores, membersOfType)

  console.log(
    `check-plugin-capability-mint: ${table === null ? 0 : table.length} seam(s) from the dispatcher, ` +
      `${routing.routedKinds.size} routed, ${Object.keys(ledger).length} declared unrouted, ${callers.length} mint caller(s), ` +
      `${stores.length} AsyncLocalStorage store(s) over ${sources.length} source(s)`
  )

  const failures = [...r1, ...r2, ...r3, ...r4, ...r5, ...r7]
  if (failures.length > 0) {
    console.error(`check-plugin-capability-mint: ${failures.length} violation(s)`)
    for (const failure of failures) console.error(`  - ${failure}`)
    return 1
  }
  console.log(
    'check-plugin-capability-mint: OK, every seam mints or declares, the mint has one entry, and no store carries a trust flag'
  )
  return 0
}

/* ------------------------------------------------------------------ self-test */

function selfTest() {
  let ran = 0
  let failed = 0
  const ok = (name, condition) => {
    ran += 1
    if (!condition) {
      failed += 1
      console.error(`  FAIL ${name}`)
    }
  }
  const red = (name, violations, needle) => {
    ran += 1
    if (!violations.some((v) => v.includes(needle))) {
      failed += 1
      console.error(
        `  FAIL ${name} (expected one naming ${JSON.stringify(needle)}, got ${JSON.stringify(violations)})`
      )
    }
  }

  // --- strip ---------------------------------------------------------------------------------
  ok('strip blanks a line comment', !strip('// pluginScope\nconst a = 1\n').includes('pluginScope'))
  ok('strip blanks a block comment', !strip('/* pluginScope */\nconst a = 1\n').includes('pluginScope'))
  ok('strip blanks a single-quoted string', !strip("const a = 'pluginScope'\n").includes('pluginScope'))
  ok('strip blanks a double-quoted string', !strip('const a = "pluginScope"\n').includes('pluginScope'))
  ok('strip blanks a template literal', !strip('const a = `pluginScope`\n').includes('pluginScope'))
  ok('strip keeps real code', strip('const pluginScope = 1\n').includes('pluginScope'))
  const multiline = '/* a\nb */\nx\n'
  ok(
    'strip keeps offsets one for one, which both halves of the derivation rest on',
    strip(multiline).length === multiline.length
  )
  ok('strip keeps line count so a report can name a line', strip(multiline).split('\n').length === 4)
  ok('strip survives an escaped quote inside a string', strip("const a = 'a\\'b'\nconst b = 2\n").includes('const b'))

  // --- rule 1 --------------------------------------------------------------------------------
  const dispatcher = [
    'switch (entry.kind) {',
    "  case 'authorizer': {",
    "    const { default: R } = await import('./unpublished/authorizer_registry.js')",
    '    return',
    '  }',
    "  case 'middleware': {",
    "    const { default: M } = await import('./unpublished/tenant_middleware_registry.js')",
    '    return',
    '  }',
    '  default:',
    '    return assertNever(entry)',
    '}',
  ].join('\n')
  // A `case` written inside a docblock is not an arm, and that is what reading the STRIPPED copy
  // for structure buys. Built as an array join so the fixture carries a real newline without a
  // heredoc or an escape anybody has to count.
  const ghosted = ['switch (entry.kind) {', "  // case 'ghost': not an arm"].join('\n')
  const table = seamTable(dispatcher)
  ok(
    'rule 1 derives the seam kinds from the dispatcher, default arm included',
    JSON.stringify(table.map((r) => r.kind)) === JSON.stringify(['authorizer', 'middleware', null])
  )
  ok('rule 1 marks the exhaustiveness arm as `default` rather than as a broken case', table[2].arm === 'default')
  ok(
    'the arm reader does not mistake a DESTRUCTURED `default:` for an arm, which cost a run',
    // Every real arm of the dispatcher opens with `const { default: Registry } = await import(...)`,
    // so a matcher that read text found an arm inside the binding and the first seam lost its module
    // to it. This is that exact text, at depth two, where no arm may be found.
    armsOf(strip(dispatcher), switchBody(strip(dispatcher))).length === 3
  )
  ok(
    'the arm reader does not mistake a longer identifier for a keyword',
    armsOf('{ const caseOf = 1; const defaultValue = 2 }', { start: 0, end: 43 }).length === 0
  )
  ok('rule 1 does not report the default arm', checkSeamSet(table).length === 0)
  ok(
    'rule 1 derives each seam module from its own case body',
    table[0].module === './unpublished/authorizer_registry.js'
  )
  ok(
    'rule 1 is clean on a readable dispatcher with modules',
    checkSeamSet([{ kind: 'a', module: './x.js', arm: 'case' }]).length === 0
  )
  red('rule 1 refuses an unreadable dispatcher', checkSeamSet(null), 'would')
  red('rule 1 refuses an empty seam set', checkSeamSet([]), 'no subject')
  red('rule 1 refuses a case naming no module', checkSeamSet([{ kind: 'a', module: null, arm: 'case' }]), 'names no')
  red(
    'rule 1 refuses a `case` label that is not a literal',
    checkSeamSet([{ kind: null, module: './x.js', arm: 'case' }]),
    'not a string literal'
  )
  ok(
    'rule 1 ignores a `case` written inside a docblock, because it reads the stripped copy',
    seamTable(dispatcher.replace('switch (entry.kind) {', ghosted)).length === table.length
  )
  ok(
    'the specifier resolver walks out of the dispatcher directory',
    resolveSpecifier('./unpublished/authorizer_registry.js') === 'src/plugin/unpublished/authorizer_registry.ts'
  )
  ok(
    'the specifier resolver handles a parent hop',
    resolveSpecifier('../http/request_macros.js') === 'src/http/request_macros.ts'
  )

  // --- rule 2 and rule 6 ---------------------------------------------------------------------
  const routed = 'await executeExtension(async (run) => run.complete(1), { label: "x", plugin })\n'
  const bare = 'await executeExtension(async (run) => run.complete(1), { label: "x" })\n'
  const seam = [{ kind: 'authorizer', module: './a.js' }]
  const reader = (map) => (path) => map[path] ?? null
  ok(
    'rule 2 admits a routed seam with no row',
    checkRouting(seam, {}, reader({ 'src/plugin/a.ts': routed })).violations.length === 0
  )
  ok(
    'rule 2 admits an unrouted seam WITH a row',
    checkRouting(seam, { authorizer: { wave: 9, why: 'x' } }, reader({ 'src/plugin/a.ts': bare })).violations.length === 0
  )
  red(
    'rule 2 refuses an unrouted seam with no row',
    checkRouting(seam, {}, reader({ 'src/plugin/a.ts': bare })).violations,
    'has no row for it'
  )
  red(
    'rule 2 refuses a routed seam that is ALSO declared, which is the other direction',
    checkRouting(seam, { authorizer: { wave: 9, why: 'x' } }, reader({ 'src/plugin/a.ts': routed })).violations,
    'AND the ledger declares'
  )
  red(
    'rule 2 refuses a row for a seam the dispatcher does not have',
    checkRouting(seam, { authorizer: { wave: 9, why: 'x' }, ghost: { wave: 9, why: 'x' } }, reader({ 'src/plugin/a.ts': bare })).violations,
    'has no such seam'
  )
  red(
    'rule 2 refuses a seam whose module is missing from disk',
    checkRouting(seam, {}, reader({})).violations,
    'does not call'
  )
  red(
    'rule 6 refuses a routed module whose SECOND invoker call passes no identity',
    checkRouting(seam, {}, reader({ 'src/plugin/a.ts': routed + bare })).violations,
    'pass no `plugin`'
  )
  ok(
    'rule 6 is quiet when every call carries the identity',
    checkRouting(seam, {}, reader({ 'src/plugin/a.ts': routed + routed })).violations.length === 0
  )
  ok(
    'the invoker-call reader counts nested parentheses as one call',
    invokerCalls('executeExtension(f(g(1)), { plugin })').length === 1
  )
  ok(
    'the invoker-call reader finds both calls',
    invokerCalls('executeExtension(a, b)\nexecuteExtension(c, d)\n').length === 2
  )

  // --- rule 7 --------------------------------------------------------------------------------
  // The rule a surviving plant put here: dropping `name` from the dispatcher's
  // `registerTenantRequestMacro(entry, name)` left the suite and every other rule green.
  const withName = [{ kind: 'authorizer', module: './a.js', arm: 'case', body: "case 'authorizer': { r.register(entry, name) }" }]
  const withoutName = [{ kind: 'authorizer', module: './a.js', arm: 'case', body: "case 'authorizer': { r.register(entry) }" }]
  ok(
    'rule 7 admits a routed seam whose case passes the name',
    checkDispatcherIdentity(withName, new Set(['authorizer'])).length === 0
  )
  red(
    'rule 7 refuses a routed seam whose case drops the name',
    checkDispatcherIdentity(withoutName, new Set(['authorizer'])),
    'mints for nobody'
  )
  ok(
    'rule 7 says nothing about an UNROUTED seam, which is the direction `capability` needs',
    checkDispatcherIdentity(withoutName, new Set()).length === 0
  )
  ok(
    'rule 7 skips the default arm, which has no seam and no registrar',
    checkDispatcherIdentity([{ kind: null, module: null, arm: 'default', body: 'default: return assertNever(entry)' }], new Set()).length === 0
  )
  red(
    'rule 7 matches the identifier on a word boundary, so `nameOf(x)` is not passing `name`',
    checkDispatcherIdentity(
      [
        {
          kind: 'authorizer',
          module: './a.js',
          arm: 'case',
          body: "case 'authorizer': { r.register(entry, nameOf(x)) }",
        },
      ],
      new Set(['authorizer'])
    ),
    'mints for nobody'
  )
  ok(
    'rule 7 admits the name reached through a property, which is how a dispatcher may spell it',
    checkDispatcherIdentity(
      [
        {
          kind: 'authorizer',
          module: './a.js',
          arm: 'case',
          body: "case 'authorizer': { r.register(entry, spec.name) }",
        },
      ],
      new Set(['authorizer'])
    ).length === 0
  )

  // --- rule 3 --------------------------------------------------------------------------------
  ok('rule 3 admits exactly the allowed callers', checkMintCallers(['a.ts', 'b.ts'], ['a.ts', 'b.ts']).length === 0)
  red('rule 3 refuses a caller not on the list', checkMintCallers(['a.ts', 'c.ts'], ['a.ts']), 'second way to install')
  red('rule 3 refuses a stale entry, which is the other direction', checkMintCallers(['a.ts'], ['a.ts', 'b.ts']), 'widens the')

  // --- rule 4 --------------------------------------------------------------------------------
  ok('rule 4 is quiet when the predicate is gone', checkForbidden([]).length === 0)
  red('rule 4 refuses a file naming it in code', checkForbidden(['src/x.ts']), 'PLT-01 deleted that module')

  // --- rule 5 --------------------------------------------------------------------------------
  ok(
    'rule 5 reads the type argument of a store',
    JSON.stringify(storageTypes('const a = new AsyncLocalStorage<PluginCapabilities>()')) ===
      JSON.stringify(['PluginCapabilities'])
  )
  ok(
    'rule 5 admits a store whose type has no trust flag',
    checkNoTrustFlag([{ file: 'a.ts', type: 'PluginCapabilities' }], () => ['plugin', 'tenantPlane']).length === 0
  )
  red(
    'rule 5 refuses a store whose type carries `trusted`',
    checkNoTrustFlag([{ file: 'a.ts', type: 'PluginExecutionContext' }], () => ['plugin', 'trusted']),
    'trust flag'
  )
  ok(
    'rule 5 is quiet about a type it cannot resolve rather than guessing',
    checkNoTrustFlag([{ file: 'a.ts', type: 'Foreign' }], () => null).length === 0
  )

  // THE INHERITANCE WALK, which a real-tree plant put here after rule 5 reported green over the
  // defect it exists to catch. The fixture is the shape this wave actually ships: the brand on one
  // interface, every grant on the one it extends.
  const split = {
    'types/x.ts': [
      'export interface Grants {',
      '  readonly plugin: string',
      '  readonly tenantPlane: string',
      '}',
      'export interface Caps extends Grants {',
      "  readonly [BRAND]: 'Caps'",
      '}',
    ].join('\n'),
  }
  const splitRead = (f) => split[f] ?? null
  const splitFiles = Object.keys(split)
  ok(
    'the declaration reader reads a base list',
    JSON.stringify(declarationOf('Caps', splitFiles, splitRead).bases) === JSON.stringify(['Grants'])
  )
  ok(
    'the member walk reaches an INHERITED member, which is what rule 5 was blind to',
    membersOfTypeDeep('Caps', splitFiles, splitRead).includes('tenantPlane')
  )
  red(
    'rule 5 refuses a trust flag declared one `extends` away from the stored type',
    checkNoTrustFlag([{ file: 'a.ts', type: 'Caps' }], (t) =>
      membersOfTypeDeep(t, ['types/y.ts'], (f) =>
        f === 'types/y.ts'
          ? 'export interface Base {\n  readonly trusted: boolean\n}\nexport interface Caps extends Base {\n  readonly plugin: string\n}\n'
          : null
      )
    ),
    'trust flag'
  )
  ok(
    'the member walk does not loop on a cycle it cannot rule out',
    membersOfTypeDeep('A', ['z.ts'], () => 'export interface A extends B {\n  readonly a: 1\n}\nexport interface B extends A {\n  readonly b: 2\n}\n').length === 2
  )
  ok(
    'the member walk returns null for a type declared nowhere',
    membersOfTypeDeep('Nope', splitFiles, splitRead) === null
  )

  console.log(`check-plugin-capability-mint --self-test: ${ran} case(s), ${failed} failure(s)`)
  return failed === 0 ? 0 : 1
}

// The floor is tested by the PROPERTY that makes it matter rather than by parsing a version string,
// which is the shape every guard here uses and the shape a first version of this one got wrong: it
// read `process.version.slice(4)` for a minor number and refused Node 24.15.0 as too old. The thing
// the floor exists for is that `import.meta.main` does not exist before 24.2.0, in which case the
// branch below never runs and the guard exits 0 having examined nothing.
if (import.meta.main === undefined) {
  console.error(
    `check-plugin-capability-mint: Node ${process.versions.node} does not have import.meta.main, so ` +
      `this guard would exit 0 having examined nothing. Use >=24.2.0.`
  )
  process.exit(2)
}
if (import.meta.main) process.exit(main(process.argv.slice(2)))
