#!/usr/bin/env node
/**
 * PLT-02's scan: a declared permission is enforced, the enforcement is reachable, and the two
 * residues are counted.
 *
 * THIS GUARD WAS AWAITED SINCE WAVE 1 WITH `wave: 5`, under the reason "a satellite's declared plugin
 * permissions stay coherent between the two places they live". A row in the frozen monorepo's carry
 * manifest put the file it was named for in `src/sdk/plugin_permissions.ts`; the guard itself was
 * never carried, so three committed documents named it in the present tense while
 * `plugin_doctor_service.ts` deferred two whole rules to it by name. Its subject is wider than that
 * row, because PLT-02 made the declaration decide the posture: coherence between two files is now the
 * cheapest of the five things below.
 *
 * WHAT THE COMPILER ALREADY HOLDS AND THIS GUARD THEREFORE DOES NOT. `PLUGIN_PERMISSION_ENFORCEMENT`
 * is `satisfies Record<PluginPermissionKind, PermissionEnforcement>`, so a kind with no row is a
 * compile error, and `plugin_permissions.ts` carries the completeness assertion for the direction
 * `satisfies` cannot see, a member added to the union and not to the array. A rule here restating
 * either would be the redundant device this bundle punishes. What the compiler cannot see is every
 * rule below.
 *
 * RULE 1: THE SPEC AND THE MANIFEST DECLARE THE SAME SET, in both directions, for every package that
 * calls `definePlugin`. The two live in different files in different languages and nothing compares
 * them: `configure` gates the INSTALL from the manifest while the mint derives the POSTURE from the
 * spec, so a satellite declaring `scheduler` in code and nothing in its manifest installs with no
 * consent prompt and still registers its tick. That is the row's own stated subject.
 *
 * RULE 2: A SPEC THAT USES A GATED SEAM DECLARES ITS PERMISSION. The runtime choke refuses an
 * undeclared registration, and it refuses it when the registration happens, which for a section that
 * reads config can be on the first host that sets a key. This rule is the static half and it is the
 * one that found the real violation: the AI satellite declares a `schedules` section, declared no
 * permissions at all in either place, and its section returns an empty array unless
 * `ai.audit.verify.schedule` is set, so the refusal was armed for the first host to set a cron and
 * nothing in this repository could have noticed.
 *
 * RULE 3: THE CHOKE IS CALLED FOR EVERY GATED SEAM, in both directions. Deleting
 * `this.#assertSeamPermitted('schedule')` from the dispatcher compiles, the suite's other plants stay
 * red, and the permission goes back to being disclosure. The gated set is READ OUT of the enforcement
 * table rather than listed here, so a seam that gains a row and no call is red, and a call naming a
 * seam no row gates is red too.
 *
 * RULE 4: EVERY GRANT ON THE MINT'S LITERAL IS A `grantOf(` CALL. The literal is annotated, so a
 * grant that is MISSING is a compile error; a grant written as the literal `'read-write'` is not, and
 * that is the shape this invariant exists to remove. The grant set comes from `PluginGrants` itself.
 *
 * RULE 5: THE TWO RESIDUES ARE RATCHETS, held in BOTH directions. `UNMEDIATED_CEILING` counts the
 * permissions sol does not mediate and `UNDECLARED_GRANT_CEILING` the grants no permission declares.
 * A fifth of either is red, and closing one without lowering its ceiling here is red too, which is
 * what makes them ratchets rather than tallies. They are the honest half of PLT-02: the invariant
 * says "nothing can be granted that was not declared" and that is false of two of the three grants,
 * so the number is written down where a reader meets it instead of in a record nobody opens.
 *
 * IT PARSES RATHER THAN MATCHES, and that is not a preference. Four times in this wave a text matcher
 * read this repository's own explanations as its subject: a member reader that stopped at one
 * interface, an arm reader that found `default` in `const { default: Registry }`, a case-body reader
 * that found the word `name` in a comment saying the name is threaded, and a plant's inverse anchor
 * that matched a docblock naming the old spelling. Every rule below reads the TypeScript parse tree,
 * so a comment that says a permission is enforced is not evidence that it is.
 *
 * Run:  node scripts/check-plugin-permissions.mjs
 *       node scripts/check-plugin-permissions.mjs --self-test
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'

const ROOT = resolve(import.meta.dirname, '..')
const PACKAGES = 'packages'
const ENFORCEMENT = 'packages/sol/src/plugin/unpublished/plugin_permission_enforcement.ts'
const MINT = 'packages/sol/src/plugin/unpublished/plugin_capabilities.ts'
const DISPATCHER = 'packages/sol/src/plugin/define_plugin.ts'
const GRANTS = 'packages/sol/src/types/plugin_capabilities.ts'

/** The choke the dispatcher calls, as the private method name the class exposes to itself. */
export const CHOKE = '#assertSeamPermitted'

/** The mint's derivation, which every grant on the capability literal must come from. */
export const DERIVATION = 'grantOf'

/**
 * How many permission kinds sol does not mediate at all, held in BOTH directions by rule 5.
 *
 * One today, `network_external`, and the row in the enforcement table carries the reason: a plugin
 * runs in this process and holds its sockets, so nothing in this package stands between it and a host
 * outside the cluster. Lowering this is part of the diff that mediates one, and that is the point.
 */
// @sol-invariant PLT-02 scan
export const UNMEDIATED_CEILING = 1

/**
 * How many of the capability's grants no permission declares, held the same way.
 *
 * Two today, `hostSingletons` and `sensitiveCapabilities`, for which trust alone opens the gate
 * exactly as it did before PLT-02. Closing either means a wider permission vocabulary, which breaks
 * every satellite manifest, so this is a ratchet and not a debt row with a date.
 */
export const UNDECLARED_GRANT_CEILING = 2
// @sol-invariant-end PLT-02

/**
 * The `permission.*` builder each wire string comes from, which is how a spec and a manifest compare.
 *
 * It is the ONE place the two spellings meet in this guard, and it is held against
 * `plugin_permissions.ts` by rule 1's own precondition: every builder named here must exist on the
 * `permission` object and every kind in the enforcement table must be reachable from one of them, so
 * a fifth permission with a builder this map does not know is red rather than unchecked.
 */
export const BUILDER_WIRE = {
  scheduler: { kind: 'scheduler', wire: () => 'scheduler' },
  dataChange: { kind: 'data_change', wire: (models) => `data_change:${models.join(',')}` },
  networkExternal: { kind: 'network_external', wire: () => 'network:external' },
  dbWrite: { kind: 'db_write', wire: () => 'db:write' },
}

/** The `PluginSpec` section each gated seam is registered from, for rule 2. */
export const SEAM_SECTION = {
  schedule: 'schedules',
  dataChange: 'onDataChange',
}

function read(relative) {
  const abs = join(ROOT, relative)
  return existsSync(abs) ? readFileSync(abs, 'utf8') : null
}

function parse(source, name = 'file.ts') {
  return ts.createSourceFile(source, '', ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    ? ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    : null
}

/* ------------------------------------------------------------------ readers over the parse tree */

/**
 * The keys of an object literal assigned to `name`, as an array of property names.
 *
 * Used for the enforcement table and for the grant posture map. Returns `null` when the declaration
 * is absent or is not an object literal, which every caller reports rather than treating as empty: a
 * reader whose subject silently becomes zero is `check-isthmus-pillar.mjs`'s failure mode.
 */
export function objectKeys(source, name) {
  const file = parse(source)
  let found = null
  const walk = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer
    ) {
      let init = node.initializer
      while (ts.isAsExpression(init) || ts.isSatisfiesExpression(init)) init = init.expression
      if (ts.isObjectLiteralExpression(init)) {
        found = init.properties
          .filter((p) => p.name !== undefined)
          .map((p) => (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : null))
          .filter((n) => n !== null)
      }
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return found
}

/**
 * The rows of the enforcement table as `{ kind, at, seam, grant }`, read from the parse tree.
 *
 * `at` is read as a string literal and nothing else: a row whose `at` is computed is reported rather
 * than guessed at, because a guess is how a table stops being the thing the guard measures.
 */
export function enforcementRows(source) {
  const file = parse(source)
  let rows = null
  const walk = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'PLUGIN_PERMISSION_ENFORCEMENT' &&
      node.initializer
    ) {
      let init = node.initializer
      while (ts.isAsExpression(init) || ts.isSatisfiesExpression(init)) init = init.expression
      if (ts.isObjectLiteralExpression(init)) {
        rows = []
        for (const prop of init.properties) {
          if (!ts.isPropertyAssignment(prop)) continue
          const kind = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null
          if (kind === null || !ts.isObjectLiteralExpression(prop.initializer)) continue
          const row = { kind, at: null, seam: null, grant: null, why: null }
          for (const member of prop.initializer.properties) {
            if (!ts.isPropertyAssignment(member) || !ts.isIdentifier(member.name)) continue
            const value = ts.isStringLiteral(member.initializer) ? member.initializer.text : null
            if (member.name.text === 'at') row.at = value
            if (member.name.text === 'seam') row.seam = value
            if (member.name.text === 'grant') row.grant = value
            if (member.name.text === 'why') row.why = member.initializer.getText()
          }
          rows.push(row)
        }
      }
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return rows
}

/** The members of the `PluginGrants` interface, minus the identity, which is what a mint derives. */
export function grantMembers(source) {
  const file = parse(source)
  let members = null
  const walk = (node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === 'PluginGrants') {
      members = node.members
        .filter((m) => ts.isPropertySignature(m) && m.name !== undefined && ts.isIdentifier(m.name))
        .map((m) => m.name.text)
        .filter((n) => n !== 'plugin')
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return members
}

/**
 * For the capability literal annotated `PluginGrants` in the mint, each property's initializer kind.
 *
 * Returns `{ member: 'call' | 'other' }`, where `call` means the initializer is a call to
 * {@link DERIVATION}. Rule 4 is the whole reason this is read structurally: `tenantPlane:
 * 'read-write'` and `tenantPlane: grantOf('tenantPlane', ...)` are the same number of properties and
 * the same compile result, and only one of them is PLT-02.
 */
export function mintGrantSources(source) {
  const file = parse(source)
  let out = null
  const walk = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      node.type !== undefined &&
      node.type.getText() === 'PluginGrants' &&
      node.initializer !== undefined &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      out = {}
      for (const prop of node.initializer.properties) {
        if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue
        const init = prop.initializer
        const isCall =
          ts.isCallExpression(init) &&
          ts.isIdentifier(init.expression) &&
          init.expression.text === DERIVATION
        out[prop.name.text] = isCall ? 'call' : 'other'
      }
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return out
}

/** Every string-literal first argument to `CHOKE` in a source, which is the seam it gates. */
export function chokedSeams(source) {
  const file = parse(source)
  const seams = []
  const walk = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.getText() === CHOKE &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      seams.push(node.arguments[0].text)
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return seams
}

/**
 * The `permissions` section of a `definePlugin({...})` call, as wire strings.
 *
 * Reads only `permission.<builder>(...)` calls, because that is the one sanctioned way to populate
 * the section and anything else is reported: a spec that builds its permissions from a variable is
 * not a spec this guard can compare to a manifest, and saying so is better than comparing an empty
 * set and passing.
 */
export function specPermissions(source) {
  const file = parse(source)
  let result = null
  const walk = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'definePlugin' &&
      node.arguments.length > 0 &&
      ts.isObjectLiteralExpression(node.arguments[0])
    ) {
      result = { permissions: [], sections: [], opaque: [] }
      for (const prop of node.arguments[0].properties) {
        const key =
          prop.name !== undefined && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))
            ? prop.name.text
            : null
        if (key === null) continue
        result.sections.push(key)
        if (key !== 'permissions') continue
        if (!ts.isPropertyAssignment(prop) || !ts.isArrayLiteralExpression(prop.initializer)) {
          result.opaque.push('the `permissions` section is not an array literal')
          continue
        }
        for (const element of prop.initializer.elements) {
          if (
            !ts.isCallExpression(element) ||
            !ts.isPropertyAccessExpression(element.expression) ||
            element.expression.expression.getText() !== 'permission'
          ) {
            result.opaque.push(`\`${element.getText()}\` is not a \`permission.*\` builder call`)
            continue
          }
          const builder = element.expression.name.getText()
          const row = BUILDER_WIRE[builder]
          if (row === undefined) {
            result.opaque.push(`\`permission.${builder}\` is not a builder this guard knows`)
            continue
          }
          const models = element.arguments.map((a) => (ts.isStringLiteral(a) ? a.text : null))
          if (models.some((m) => m === null)) {
            result.opaque.push(`\`permission.${builder}\` is called with a non-literal argument`)
            continue
          }
          result.permissions.push(row.wire(models))
        }
      }
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return result
}

/* ------------------------------------------------------------------------------------- the rules */

/** Rule 1. */
export function checkCoherence(packageName, spec, manifest) {
  const v = []
  for (const reason of spec.opaque) {
    v.push(
      `${packageName}: ${reason}, so its declared set cannot be compared with its manifest. The ` +
        '`permission.*` builders are the only sanctioned way to populate the section'
    )
  }
  const declared = [...spec.permissions].sort()
  const mirrored = [...(manifest ?? [])].sort()
  for (const wire of declared) {
    if (!mirrored.includes(wire)) {
      v.push(
        `${packageName}: the spec declares \`${wire}\` and package.json#lasagnaSatellite.permissions ` +
          'does not. `configure` gates the install from the manifest, so this plugin installs with no ' +
          'consent prompt and still gets what it declared'
      )
    }
  }
  for (const wire of mirrored) {
    if (!declared.includes(wire)) {
      v.push(
        `${packageName}: package.json#lasagnaSatellite.permissions declares \`${wire}\` and the spec ` +
          'does not. The operator consented to something no code asks for, and the mint derives from ' +
          'the spec, so the consent buys nothing'
      )
    }
  }
  return v
}

/** Rule 2. */
export function checkSeamSections(packageName, spec, gatedSeams, sectionOf = SEAM_SECTION) {
  const v = []
  for (const seam of gatedSeams) {
    const section = sectionOf[seam]
    if (section === undefined) {
      v.push(
        `${seam}: the enforcement table gates it and this guard does not know which \`PluginSpec\` ` +
          'section registers it. Add it to SEAM_SECTION, or rule 2 checks nothing for that seam'
      )
      continue
    }
    if (!spec.sections.includes(section)) continue
    const gating = gatedSeams.gatingOf?.(seam) ?? []
    const held = gating.filter((wire) => spec.permissions.some((p) => p.split(':')[0] === wire))
    if (gating.length > 0 && held.length === 0) {
      v.push(
        `${packageName}: declares a \`${section}\` section and no permission that gates the ` +
          `"${seam}" seam. The runtime choke refuses the registration when it happens, which for a ` +
          'section that reads config is the first host to set the key, so this is the half that ' +
          'fails before a deploy'
      )
    }
  }
  return v
}

/** Rule 3. */
export function checkChoke(called, gated) {
  const v = []
  for (const seam of gated) {
    if (!called.includes(seam)) {
      v.push(
        `${seam}: the enforcement table gates it at registration and \`${CHOKE}\` is never called ` +
          'with it in the dispatcher. Deleting that call compiles and puts the permission back to ' +
          'being disclosure, which is the sentence PLT-02 deleted'
      )
    }
  }
  for (const seam of called) {
    if (!gated.includes(seam)) {
      v.push(
        `${seam}: the dispatcher chokes on it and no row of the enforcement table gates it. A choke ` +
          'over a seam nothing declares refuses every registration or none, and neither is a rule'
      )
    }
  }
  return v
}

/** Rule 4. */
export function checkMintDerives(sources, members) {
  const v = []
  if (sources === null) {
    return [
      `${MINT}: no object literal annotated \`PluginGrants\` was found. The mint's annotation is what ` +
        'makes a grant added to the interface a compile error there, and this rule cannot read it',
    ]
  }
  for (const member of members) {
    if (sources[member] === undefined) {
      v.push(
        `${member}: \`PluginGrants\` carries it and the mint's literal does not write it. That is a ` +
          'compile error too; this rule reports it because the two readers must not disagree'
      )
    } else if (sources[member] !== 'call') {
      v.push(
        `${member}: the mint writes it as something other than a \`${DERIVATION}(\` call, so it is ` +
          'not derived from the declared set. A literal there compiles and is exactly the grant ' +
          'PLT-02 exists to stop handing out undeclared'
      )
    }
  }
  return v
}

/** Rule 5. */
export function checkRatchets(rows, grants, declaredGrants) {
  const v = []
  const unmediated = rows.filter((row) => row.at === 'unmediated')
  if (unmediated.length !== UNMEDIATED_CEILING) {
    v.push(
      `UNMEDIATED_CEILING is ${UNMEDIATED_CEILING} and the table has ${unmediated.length} ` +
        `unmediated permission(s) (${unmediated.map((r) => r.kind).join(', ') || 'none'}). ` +
        (unmediated.length > UNMEDIATED_CEILING
          ? 'A permission sol does not mediate is a declaration that grants nothing, so it is ' +
            'declared with its reason and counted rather than added quietly'
          : 'Mediating one is good news and it lowers this ceiling in the same diff, which is what ' +
            'makes it a ratchet rather than a tally')
    )
  }
  for (const row of unmediated) {
    if (row.why === null) {
      v.push(
        `${row.kind}: its row is \`at: 'unmediated'\` with no \`why\`. An arm that grants nothing in ` +
          'silence is the defect; one that says what contains it instead is the honest bound'
      )
    }
  }
  const undeclared = grants.filter((member) => !declaredGrants.includes(member))
  if (undeclared.length !== UNDECLARED_GRANT_CEILING) {
    v.push(
      `UNDECLARED_GRANT_CEILING is ${UNDECLARED_GRANT_CEILING} and ${undeclared.length} grant(s) ` +
        `have no permission declaring them (${undeclared.join(', ') || 'none'}). ` +
        (undeclared.length > UNDECLARED_GRANT_CEILING
          ? 'A grant trust alone opens is the direction PLT-02\'s statement does not cover, so a new ' +
            'one arrives with a permission or it arrives counted'
          : 'Declaring one lowers this ceiling in the same diff')
    )
  }
  return v
}

/* ------------------------------------------------------------------------------------------ disk */

/** Every workspace package directory that has a package.json. */
function packageDirs() {
  const base = join(ROOT, PACKAGES)
  if (!existsSync(base)) return []
  return readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => existsSync(join(base, name, 'package.json')))
}

/** Every `.ts` under a directory, for finding the one module that calls `definePlugin`. */
function sourcesUnder(dir) {
  const out = []
  const walk = (current) => {
    if (!existsSync(current)) return
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const next = join(current, entry.name)
      if (entry.isDirectory()) walk(next)
      else if (entry.name.endsWith('.ts')) out.push(next)
    }
  }
  walk(dir)
  return out
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest()

  const enforcementSource = read(ENFORCEMENT)
  if (enforcementSource === null) {
    console.error(`check-plugin-permissions: ${ENFORCEMENT} does not exist`)
    return 2
  }
  const rows = enforcementRows(enforcementSource)
  if (rows === null || rows.length === 0) {
    console.error(
      'check-plugin-permissions: PLUGIN_PERMISSION_ENFORCEMENT could not be read as an object ' +
        'literal. Every rule here derives from it, and a derivation over an empty table passes'
    )
    return 2
  }
  const grantsSource = read(GRANTS)
  const members = grantsSource === null ? null : grantMembers(grantsSource)
  if (members === null || members.length === 0) {
    console.error(`check-plugin-permissions: PluginGrants could not be read from ${GRANTS}`)
    return 2
  }

  const gated = rows.filter((row) => row.at === 'registration').map((row) => row.seam)
  const declaredGrants = rows.filter((row) => row.at === 'invocation').map((row) => row.grant)
  const gatingOf = (seam) =>
    rows.filter((row) => row.at === 'registration' && row.seam === seam).map((row) => row.kind)

  const failures = []

  // Rules 1 and 2, over every package that defines a plugin.
  let specs = 0
  for (const name of packageDirs()) {
    const dir = join(ROOT, PACKAGES, name)
    const manifestRaw = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    const manifest = manifestRaw.lasagnaSatellite?.permissions ?? null
    let spec = null
    for (const file of sourcesUnder(join(dir, 'src'))) {
      const source = readFileSync(file, 'utf8')
      if (!source.includes('definePlugin(')) continue
      const parsed = specPermissions(source)
      if (parsed !== null) {
        spec = parsed
        break
      }
    }
    if (spec === null) {
      if (manifest !== null && manifest.length > 0) {
        failures.push(
          `${name}: package.json#lasagnaSatellite.permissions declares ${manifest.length} ` +
            'permission(s) and no module calls `definePlugin`, so nothing derives a posture from them'
        )
      }
      continue
    }
    specs += 1
    const gatedSeams = Object.assign([...new Set(gated)], { gatingOf })
    failures.push(...checkCoherence(name, spec, manifest))
    failures.push(...checkSeamSections(name, spec, gatedSeams))
  }

  // Rule 3, over the dispatcher.
  const dispatcherSource = read(DISPATCHER)
  if (dispatcherSource === null) {
    console.error(`check-plugin-permissions: ${DISPATCHER} does not exist`)
    return 2
  }
  const called = chokedSeams(dispatcherSource)
  failures.push(...checkChoke(called, [...new Set(gated)]))

  // Rule 4, over the mint.
  const mintSource = read(MINT)
  if (mintSource === null) {
    console.error(`check-plugin-permissions: ${MINT} does not exist`)
    return 2
  }
  failures.push(...checkMintDerives(mintGrantSources(mintSource), members))

  // Rule 5, the two ratchets.
  failures.push(...checkRatchets(rows, members, declaredGrants))

  console.log(
    `check-plugin-permissions: ${rows.length} permission row(s), ` +
      `${new Set(gated).size} gated seam(s) choked at ${called.length} site(s), ` +
      `${members.length} grant(s) with ${declaredGrants.length} declared, ` +
      `${specs} plugin spec(s) held against their manifests`
  )

  if (failures.length > 0) {
    console.error(`check-plugin-permissions: ${failures.length} violation(s)`)
    for (const failure of failures) console.error(`  - ${failure}`)
    return 1
  }
  console.log(
    'check-plugin-permissions: OK, every declared permission is enforced where its row says, the ' +
      'two places a declaration lives agree, and both residues are at their ceiling'
  )
  return 0
}

/* ------------------------------------------------------------------------------------ self-test */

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

  const TABLE = `
export const PLUGIN_PERMISSION_ENFORCEMENT = {
  scheduler: { at: 'registration', seam: 'schedule' },
  data_change: { at: 'registration', seam: 'dataChange' },
  network_external: { at: 'unmediated', why: 'sol mediates no egress for plugin code.' },
  db_write: { at: 'invocation', grant: 'tenantPlane' },
} as const satisfies Record<PluginPermissionKind, PermissionEnforcement>
`

  // --- enforcementRows -----------------------------------------------------------------------
  const rows = enforcementRows(TABLE)
  ok('enforcementRows reads four rows', rows !== null && rows.length === 4)
  ok(
    'enforcementRows reads the registration seam',
    rows.find((r) => r.kind === 'scheduler').seam === 'schedule'
  )
  ok(
    'enforcementRows reads the invocation grant',
    rows.find((r) => r.kind === 'db_write').grant === 'tenantPlane'
  )
  ok(
    'enforcementRows reads the unmediated reason',
    rows.find((r) => r.kind === 'network_external').why !== null
  )
  ok('enforcementRows is null for a table that is not there', enforcementRows('const x = 1\n') === null)
  // A computed `at` is read as null rather than guessed: the row then matches no arm, which rule 5
  // reports as a count that moved rather than passing over silently.
  ok(
    'enforcementRows refuses to guess a computed `at`',
    enforcementRows(
      "export const PLUGIN_PERMISSION_ENFORCEMENT = { a: { at: SOME_CONST } } as const\n"
    )[0].at === null
  )
  // THE REASON THIS READS THE PARSE TREE. A docblock above the table that quotes a row is not a row.
  ok(
    'a row quoted in a comment is not a row',
    enforcementRows(
      "/** planted: { at: 'unmediated', why: 'x' } */\n" + TABLE
    ).length === 4
  )

  // --- grantMembers --------------------------------------------------------------------------
  const GRANTS_SRC = `
export interface PluginGrants {
  readonly plugin: PluginName | undefined
  readonly tenantPlane: TenantPlaneAccess
  readonly hostSingletons: FunnelAccess
  readonly sensitiveCapabilities: FunnelAccess
}
`
  ok(
    'grantMembers drops the identity and keeps the three grants',
    JSON.stringify(grantMembers(GRANTS_SRC)) ===
      JSON.stringify(['tenantPlane', 'hostSingletons', 'sensitiveCapabilities'])
  )
  ok('grantMembers is null without the interface', grantMembers('export interface Other {}\n') === null)

  // --- mintGrantSources and rule 4 -----------------------------------------------------------
  const MINT_OK = `
const unbranded: PluginGrants = {
  plugin,
  tenantPlane: grantOf('tenantPlane', trusted, declared),
  hostSingletons: grantOf('hostSingletons', trusted, declared),
  sensitiveCapabilities: grantOf('sensitiveCapabilities', trusted, declared),
}
`
  const members = grantMembers(GRANTS_SRC)
  ok('rule 4 passes on the real shape', checkMintDerives(mintGrantSources(MINT_OK), members).length === 0)
  // THE PLANT THE COMPILER CANNOT SEE. A literal grant has the same property count and the same
  // compile result as a derived one, and it is PLT-02's whole subject.
  red(
    'rule 4 reds a grant written as a literal',
    checkMintDerives(
      mintGrantSources(MINT_OK.replace("grantOf('tenantPlane', trusted, declared)", "'read-write'")),
      members
    ),
    'tenantPlane: the mint writes it as something other than'
  )
  red(
    'rule 4 reds a grant derived by some other function',
    checkMintDerives(
      mintGrantSources(MINT_OK.replace("grantOf('hostSingletons'", "legacyTrustOf('hostSingletons'")),
      members
    ),
    'hostSingletons: the mint writes it as something other than'
  )
  red(
    'rule 4 reds a grant the literal omits',
    checkMintDerives(
      mintGrantSources(
        MINT_OK.replace("  sensitiveCapabilities: grantOf('sensitiveCapabilities', trusted, declared),\n", '')
      ),
      members
    ),
    'sensitiveCapabilities: `PluginGrants` carries it and the mint'
  )
  red(
    'rule 4 reds a mint with no annotated literal at all',
    checkMintDerives(mintGrantSources('const unbranded = { plugin }\n'), members),
    'no object literal annotated `PluginGrants` was found'
  )
  // A capability literal that is annotated with something else is not the mint's, so rule 4 must not
  // read it and call the real one absent.
  ok(
    'rule 4 ignores a literal annotated with another type',
    checkMintDerives(
      mintGrantSources('const other: SomethingElse = { tenantPlane: "read-write" }\n'),
      members
    ).length === 1
  )

  // --- chokedSeams and rule 3 ----------------------------------------------------------------
  const DISPATCH = `
case 'schedule': {
  this.#assertSeamPermitted('schedule')
  return
}
for (const sub of subs) this.#assertSeamPermitted('dataChange', sub.models)
`
  ok(
    'chokedSeams reads both call sites',
    JSON.stringify(chokedSeams(DISPATCH)) === JSON.stringify(['schedule', 'dataChange'])
  )
  ok('rule 3 passes with both seams choked', checkChoke(chokedSeams(DISPATCH), ['schedule', 'dataChange']).length === 0)
  red(
    'rule 3 reds a gated seam with no choke',
    checkChoke(['schedule'], ['schedule', 'dataChange']),
    'dataChange: the enforcement table gates it at registration'
  )
  red(
    'rule 3 reds a choke over a seam nothing gates',
    checkChoke(['schedule', 'planted'], ['schedule']),
    'planted: the dispatcher chokes on it and no row'
  )
  // THE PLANT THAT BROKE THE FIRST VERSION OF THIS READER. The dispatcher's own comments name the
  // seam and say the choke runs, so a text matcher stays green over the deleted call.
  ok(
    'a choke named only in a comment is not a choke',
    chokedSeams("// this.#assertSeamPermitted('schedule') runs here\nreturn\n").length === 0
  )
  ok(
    'a choke named only in a string is not a choke',
    chokedSeams("log(\"this.#assertSeamPermitted('schedule')\")\n").length === 0
  )

  // --- specPermissions and rule 1 ------------------------------------------------------------
  const SPEC = `
export default definePlugin({
  name: 'ai',
  satelliteApi: 1,
  permissions: [permission.scheduler()],
  schedules(app) { return [] },
})
`
  const spec = specPermissions(SPEC)
  ok('specPermissions reads the wire form', JSON.stringify(spec.permissions) === JSON.stringify(['scheduler']))
  ok('specPermissions reads the section names', spec.sections.includes('schedules'))
  ok('specPermissions finds nothing opaque in the real shape', spec.opaque.length === 0)
  ok(
    'specPermissions serialises a dataChange payload the way the manifest spells it',
    JSON.stringify(specPermissions("definePlugin({ permissions: [permission.dataChange('users','orders')] })\n").permissions) ===
      JSON.stringify(['data_change:users,orders'])
  )
  ok('specPermissions is null without a definePlugin call', specPermissions('const x = 1\n') === null)
  red(
    'rule 1 reds a spec declaring what the manifest does not',
    checkCoherence('ai', spec, []),
    'the spec declares `scheduler` and package.json#lasagnaSatellite.permissions does not'
  )
  red(
    'rule 1 reds a manifest declaring what the spec does not',
    checkCoherence('ai', { permissions: [], sections: [], opaque: [] }, ['db:write']),
    'declares `db:write` and the spec does not'
  )
  ok('rule 1 passes when the two agree', checkCoherence('ai', spec, ['scheduler']).length === 0)
  // A SET THIS GUARD CANNOT READ IS REPORTED AND NEVER COMPARED AS EMPTY, which is the difference
  // between a scan and a scan that passes over its subject.
  red(
    'rule 1 reds a permissions section built from a variable',
    checkCoherence('ai', specPermissions('definePlugin({ permissions: MY_PERMISSIONS })\n'), []),
    'is not an array literal'
  )
  red(
    'rule 1 reds a non-builder element',
    checkCoherence('ai', specPermissions("definePlugin({ permissions: [{ kind: 'db_write' }] })\n"), []),
    'is not a `permission.*` builder call'
  )
  red(
    'rule 1 reds a builder this guard does not know',
    checkCoherence('ai', specPermissions('definePlugin({ permissions: [permission.planted()] })\n'), []),
    '`permission.planted` is not a builder this guard knows'
  )
  red(
    'rule 1 reds a dataChange with a computed model name',
    checkCoherence('ai', specPermissions('definePlugin({ permissions: [permission.dataChange(MODEL)] })\n'), []),
    'is called with a non-literal argument'
  )

  // --- rule 2 --------------------------------------------------------------------------------
  const gatingOf = (seam) => (seam === 'schedule' ? ['scheduler'] : ['data_change'])
  const seams = Object.assign(['schedule', 'dataChange'], { gatingOf })
  ok('rule 2 passes when the section and the permission agree', checkSeamSections('ai', spec, seams).length === 0)
  // THE REAL VIOLATION THIS RULE FOUND, reproduced as a case: the AI satellite declared a `schedules`
  // section and no permission in either place, and its section returns `[]` without a cron, so the
  // runtime choke was armed for the first host to set one.
  red(
    'rule 2 reds a schedules section with nothing declared',
    checkSeamSections('ai', { permissions: [], sections: ['schedules'], opaque: [] }, seams),
    'declares a `schedules` section and no permission that gates the "schedule" seam'
  )
  red(
    'rule 2 reds an onDataChange section with nothing declared',
    checkSeamSections('ai', { permissions: [], sections: ['onDataChange'], opaque: [] }, seams),
    'declares a `onDataChange` section and no permission that gates the "dataChange" seam'
  )
  ok(
    'rule 2 is quiet for a package with no gated section',
    checkSeamSections('ai', { permissions: [], sections: ['authorizers'], opaque: [] }, seams).length === 0
  )
  ok(
    'rule 2 accepts a scoped dataChange declaration against the section',
    checkSeamSections(
      'ai',
      { permissions: ['data_change:users'], sections: ['onDataChange'], opaque: [] },
      seams
    ).length === 0
  )
  red(
    'rule 2 reds a gated seam this guard has no section for',
    checkSeamSections('ai', spec, Object.assign(['planted'], { gatingOf })),
    'planted: the enforcement table gates it and this guard does not know'
  )

  // --- rule 5, the two ratchets --------------------------------------------------------------
  const realRows = enforcementRows(TABLE)
  const realMembers = grantMembers(GRANTS_SRC)
  const realDeclared = realRows.filter((r) => r.at === 'invocation').map((r) => r.grant)
  ok('rule 5 passes at the ceilings', checkRatchets(realRows, realMembers, realDeclared).length === 0)
  red(
    'rule 5 reds a second unmediated permission',
    checkRatchets(
      [...realRows, { kind: 'planted', at: 'unmediated', why: "'x'", seam: null, grant: null }],
      realMembers,
      realDeclared
    ),
    'UNMEDIATED_CEILING is 1 and the table has 2'
  )
  red(
    'rule 5 reds an unmediated permission with no reason',
    checkRatchets(
      realRows.map((r) => (r.at === 'unmediated' ? { ...r, why: null } : r)),
      realMembers,
      realDeclared
    ),
    "network_external: its row is `at: 'unmediated'` with no `why`"
  )
  // THE DIRECTION THAT MAKES IT A RATCHET. Mediating egress is good news and it has to lower the
  // ceiling in the same diff, or the number stops meaning anything.
  red(
    'rule 5 reds a ceiling nobody lowered after mediating one',
    checkRatchets(
      realRows.map((r) => (r.at === 'unmediated' ? { ...r, at: 'invocation', grant: 'tenantPlane' } : r)),
      realMembers,
      realDeclared
    ),
    'UNMEDIATED_CEILING is 1 and the table has 0'
  )
  red(
    'rule 5 reds a fourth grant arriving with no permission',
    checkRatchets(realRows, [...realMembers, 'plantedGrant'], realDeclared),
    'UNDECLARED_GRANT_CEILING is 2 and 3 grant(s) have no permission'
  )
  red(
    'rule 5 reds a declared grant whose ceiling nobody lowered',
    checkRatchets(realRows, realMembers, ['tenantPlane', 'hostSingletons']),
    'UNDECLARED_GRANT_CEILING is 2 and 1 grant(s) have no permission'
  )

  // --- BUILDER_WIRE is total over the vocabulary ----------------------------------------------
  // A builder map missing a kind would compare an incomplete set and pass, which is rule 1 reading
  // its subject as smaller than it is.
  const builderKinds = Object.values(BUILDER_WIRE).map((row) => row.kind).sort()
  ok(
    'BUILDER_WIRE covers every kind the enforcement table carries',
    JSON.stringify(builderKinds) === JSON.stringify(realRows.map((r) => r.kind).sort())
  )
  ok(
    'SEAM_SECTION covers every seam the table gates',
    realRows
      .filter((r) => r.at === 'registration')
      .every((r) => SEAM_SECTION[r.seam] !== undefined)
  )

  // --- the real tree, which is the case that found something ---------------------------------
  const realEnforcement = read(ENFORCEMENT)
  ok('the real enforcement table parses', realEnforcement !== null && enforcementRows(realEnforcement).length === 4)
  const realGrants = read(GRANTS)
  ok('the real PluginGrants parses', realGrants !== null && grantMembers(realGrants).length === 3)
  const realMint = read(MINT)
  ok(
    'the real mint derives every grant',
    realMint !== null && checkMintDerives(mintGrantSources(realMint), grantMembers(realGrants)).length === 0
  )
  const realDispatcher = read(DISPATCHER)
  ok(
    'the real dispatcher chokes both gated seams',
    realDispatcher !== null &&
      checkChoke(chokedSeams(realDispatcher), ['schedule', 'dataChange']).length === 0
  )

  console.log(`check-plugin-permissions self-test: ${ran} case(s), ${failed} failure(s)`)
  return failed === 0 ? 0 : 1
}

// The Node floor, and it is tested by the property that makes it matter rather than by parsing
// `process.version`: `import.meta.main` does not exist before 24.2.0, in which case this guard would
// exit 0 having examined nothing, which is the shape this repository is named after.
if (import.meta.main === undefined) {
  console.error(
    `check-plugin-permissions: Node ${process.versions.node} does not have import.meta.main, so ` +
      'this guard would exit 0 having examined nothing. Use Node >= 24.2.0 (see .nvmrc).'
  )
  process.exit(2)
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
