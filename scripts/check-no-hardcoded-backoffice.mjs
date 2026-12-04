#!/usr/bin/env node
/**
 * ISO-10's scan: no file sol ships or compiles carries a literal for a name the CONFIGURATION owns,
 * and the subject is DERIVED from the package's own manifest rather than filtered by a path test.
 *
 * WHAT THE DEFECT WAS, and it was not in the stub. The carried guard at
 * `scripts/check-no-hardcoded-backoffice.mjs` in the frozen monorepo exempted whole directories with
 * substring tests on a path, `rel.includes('/tests/') || rel.includes('/stubs/') ||
 * rel.startsWith('examples/')`, and the file that exemption let through is the one the invariant
 * names: `stubs/migrations/enable_rls_backoffice_isolation.stub:33`, `const SCHEMA = 'backoffice'`,
 * beside `utils/backoffice_table.ts` and the probe's `schema` argument, which both honour the
 * configuration. A host that renamed its shared schema got its policies created in `backoffice`
 * while every query sol issues went to the configured name, so the backstop guarded a schema nothing
 * read. ISO-10's altitude is explicit that the defect "is not in the stub. It is in a control whose
 * subject is a substring test on a path", which is the same shape as the section 2 guard ISO-02
 * replaced, whose subject was one method name.
 *
 * SO THE SUBJECT IS ARITHMETIC OVER THE MANIFEST, which is rule 1 and the reason this file exists:
 *
 *     subject = (what tsconfig.json compiles) UNION (what package.json ships) MINUS (outDir)
 *
 * Each term is read from the package rather than written here. The union is what covers both halves:
 * sources carry the configuration-reading code and the non-compiled assets under `files` are where
 * the templates live, and ISO-10 is explicit that `files` alone "loses every source the current guard
 * covers, and in a job that runs `npm run check` before `npm run build` it can resolve to the stubs
 * alone". The subtraction is not tidiness either: `files` resolves to build output as well as stubs,
 * so without it every source that legitimately carries the literal appears twice, once at its source
 * path and once at its compiled twin, and a declared exclusion keyed on the source path does not
 * match the twin. The scan would then go red on a file nobody wrote, on any run of `npm run check`
 * that follows a build, and the cheap repair for that is an exclusion on the build directory, which
 * is a substring test on a path, which is the exact defect this invariant spends its altitude on.
 *
 * ONE DIVERGENCE FROM THE INVARIANT'S WORDING, measured here and named rather than smoothed over.
 * ISO-10 says the subtraction is read from "`tsconfig.json`'s `outDir` ... from the same file rather
 * than written as a path literal". In this package `tsconfig.json` declares no `outDir` at all: the
 * build config `tsconfig.build.json` extends it and declares `outDir: "./build"`. Reading `outDir`
 * from `tsconfig.json` would therefore answer `undefined`, the subtraction would silently not happen,
 * and rule 5 exists because that failure is invisible until somebody runs a build first. So the
 * reader follows the `extends` chain from the build config, which is still a read of the package's
 * own manifest and not a path literal; `outDir` written nowhere is a refusal rather than an empty
 * subtraction, because "there is nothing to subtract" and "I could not find out what to subtract" are
 * the two states this bundle is named after.
 *
 * THE RULES ARE OVER USES AND NOT OVER THE BARE LITERAL, and that is forced rather than chosen. The
 * string `'backoffice'` means two different things in this package: it is the default value of
 * `backofficeSchemaName` and `backofficeConnectionName`, which the configuration owns, and it is also
 * a member of `ISOLATION_PLANES`, sol's own closed plane vocabulary, where it is the correct and only
 * spelling. `src/isolation/plane_row_scope.ts`, `src/isolation/row_scope.ts` and
 * `src/boot/isolation_wiring.ts` all carry it legitimately for that reason. A blanket ban on the
 * literal would therefore need an exclusion per plane-key site, which is the exclusion list ISO-10's
 * altitude says it replaces. So the patterns name the FIVE USES the configuration owns: a
 * schema-qualified reference in raw SQL, a connection wired by name, the name assigned to a
 * schema- or connection-shaped identifier, the name written as a QUOTED identifier, which is the
 * form sol's own qualifier emits and which was added on 2026-12-01 after a plant measured the other
 * three blind to it, and the name handed to that qualifier as a literal ARGUMENT, added on
 * 2026-12-03 after a plant measured the other five blind to THAT. ISO-12 adds two more over the same
 * subject, so there are seven patterns in all.
 *
 * THE FIFTH AND THE SEVENTH ARE THE SAME LESSON TWICE, AND THE SECOND TIME IT WAS A PATTERN RATHER
 * THAN THE TABLE. On 2026-12-01 one exclusion ENTRY covered every pattern's hits in the file it
 * named, so the entry written for a legitimate call excused a hardcoded prefix beside it, and the
 * repair was to scope an entry to the pattern it was written for. On 2026-12-03 the same collapse
 * turned up one level in: one PATTERN, `raw-qualify`, covered two different defects at the same
 * spelling, a call that bypasses ISO-12's choke and a literal schema handed to that call, so an
 * entry scoped to that single id still excused both. Scoping cannot separate what one id has
 * merged, which is why the seventh pattern exists and why it carries no exclusion row anywhere: no
 * legitimate caller in this package passes the qualifier a literal, so the five modules that call it
 * legitimately keep their `raw-qualify` rows and are red on the literal.
 *
 * AND THE CONFIGURATION'S OWN FIELDS ARE EXCLUDED BY CONSTRUCTION, WITH NO LIST, which is the one
 * thing in this file worth checking before changing a regex. A test fixture or the host's config
 * template writing `backofficeSchemaName: 'backoffice'` is SUPPLYING the configuration, not
 * bypassing it, and there are seven such sites. Each pattern therefore anchors its identifier at a
 * word boundary: `\bschemaname` does not match inside `backofficeSchemaName`, because the character
 * before `S` is `e` and two word characters have no boundary between them, and `\bconnectionName`
 * does not match inside `backofficeConnectionName` for the same reason. So the field that owns the
 * name is admitted by the shape of its own spelling and not by an entry somebody maintains. The
 * discrimination cases in the self-test are what hold it, because the property is a fact about a
 * regex and would otherwise be a claim in this paragraph, AND THIS PARAGRAPH WAS WRONG ONCE: before
 * the schema pattern carried `i`, what admitted `backofficeSchemaName` was case and not the
 * boundary, which the ISO-10 campaign's M6 measured by dropping the `\b` and watching nothing fire.
 *
 * THE RESIDUAL LIMIT OF THAT CONSTRUCTION, stated because it is the price of having no list. A LOCAL
 * named like the field, `const backofficeSchema = 'backoffice'`, is admitted too, and it is baking
 * the literal rather than supplying configuration. No spelling rule can separate the two, because
 * they are the same spelling; what separates them is which binding the value flows into, which needs
 * a type and not a regex. The honest form of this scan's claim is therefore that a name the
 * configuration owns cannot be written as a literal under a SCHEMA- or CONNECTION-shaped identifier
 * that is not itself the configuration's own field name.
 *
 * WHERE THIS IS HONESTLY WEAK, in four places.
 *
 * 1. It reads SPELLINGS and not types. A schema name assembled by concatenation,
 *    `` `${'back'}${'office'}` ``, matches nothing here, and neither does a name read from an
 *    environment variable. ISO-12's own weak field makes the same admission about
 *    `` `${getConfig().backofficeSchemaName}.tenant_plans` ``, and what answers the spellings a scan
 *    cannot see is the engine backstop rather than this file.
 * 2. It does not reach the central schema's literal, and that is a decision with a measured reason.
 *    `centralSchemaName` is a configured name too, and `enable_rls_tenant_isolation.stub` carried
 *    `const SCHEMA = 'public'` for it, which this change renders out. The scan does NOT cover
 *    `'public'`, because that string is also the PostgreSQL public pseudo-role, which ISO-08's policy
 *    grant vocabulary carries as its own arm and which appears throughout this package's catalog
 *    reads; a rule over it would fire on the role far more often than on the schema. So that literal
 *    was repaired and is not guarded, which is stated here rather than left for a reader to assume
 *    symmetry.
 * 3. It reaches sol's own package and no further, which is ISO-10's own bound: the subject is one
 *    package's `tsconfig.json` and one package's `package.json`, so `const SCHEMA = 'backoffice'`
 *    written in a satellite's stub is exactly as unspelled after this scan as before it. What sol can
 *    offer is this scan with its subject derivation taking the manifest as an argument, which
 *    `--package` already does, and making that a condition of the satellite ABI is the manifest
 *    surface's work.
 * 4. NOTHING IN THIS REPOSITORY COMPILES A STUB. The templates this scan now holds import from
 *    `@adonisjs-lasagna/sol` and `@adonisjs-lasagna/sol/isolation`, and no typecheck covers them, so
 *    a stub importing a name no entry publishes would ship. That is not this invariant's subject and
 *    it is not covered here; what partly answers it is the stub spec in
 *    `rls_catalog_declaration.spec.ts`, which holds each stub's sol imports against the committed
 *    goldens, so a name the entry does not publish is a red spec rather than a host's broken
 *    migration.
 *
 * Run: `node scripts/check-no-hardcoded-backoffice.mjs [--package <dir>]`
 *      `node scripts/check-no-hardcoded-backoffice.mjs --self-test`
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { stripJsonComments } from './read-jsonc.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

/**
 * NO `@sol-invariant` MARKER IN THIS FILE, and the reason is the invariant and not an omission here.
 * `check-anchors.mjs` resolves every marker against an anchor its invariant DECLARES, and ISO-10 has
 * no `*Anchors.*` field: it is one of the two blocks in `06-isolation.md` without one, ISO-09 being
 * the other, and giving it anchors means editing an invariant body, which owes a behaviour-only
 * closing round under VRF-06 and is open debt the user holds. So this gate is named by ISO-10's
 * *Guard* field in prose and by the guard register, and a marker written here would close against
 * nothing. A first version of this file carried `@sol-invariant-begin ISO-10`, which is not a
 * spelling the gate reads at all, and the pair was reported as an end with no opener.
 */

// @sol-invariant ISO-12 scan
// ISO-12's scan half as well as ISO-10's. The patterns that refuse a shared-plane relation qualified
// by hand instead of reached through the published choke, which is what makes `backoffice.table`
// the one door rather than the preferred one.
/**
 * The six patterns: ISO-10's four uses of the shared schema's name that the configuration owns, and
 * ISO-12's two over the builders that reach a shared-plane relation.
 *
 * Each is a line-level regex, and each of ISO-10's first three anchors its identifier at a word
 * boundary. `quoted-schema` does not and does not need to, because a quoted identifier carries its
 * own delimiters. The comments below carry why; the self-test's discrimination cases carry that it
 * is true, which is the only reason any of it is checkable.
 */
export const PATTERNS = [
  {
    id: 'raw-sql',
    // A `backoffice.<relation>` reference in raw SQL. The negative lookahead excludes module file
    // extensions (`./backoffice.js`), so only a real relation reference matches.
    //
    // THE LOOKBEHIND IS THIS PACKAGE'S AND NOT THE FROZEN GUARD'S, and it is the one pattern change
    // this scan could not inherit. The carried regex opened with `\b`, which was enough in a tree
    // where `backoffice` was only ever a schema; here it is also a KEY of ISO-09's
    // `PLANE_ROW_SCOPE`, so `PLANE_ROW_SCOPE.backoffice.guc` is a property path and matched `\b`
    // exactly as a qualified relation does. On the first run over the real package that cost four
    // false positives in `rls.ts`, `row_scope.ts` and two specs, which is the shape that gets a
    // guard silenced. `(?<![.\w$])` says the name is not itself a property, and it keeps the frozen
    // guard's other exclusion for free: `setup_backoffice.ts` is preceded by a word character.
    // THE SECOND LOOKAHEAD IS ISO-12'S AND IT IS AS NARROW AS IT IS ON PURPOSE. ISO-12 publishes its
    // choke as a namespace object named `backoffice`, so `backoffice.table(trx, name)` is the
    // spelling every correct caller writes and it is textually what this pattern forbids. The
    // lookbehind above cannot help: a namespace object at the start of an expression is preceded by
    // no dot. What was tried first and REFUSED was excluding any member followed by `(`, on the
    // reasoning that a SQL relation reference never is: that would have blinded this pattern to a
    // qualified FUNCTION call, which is 14 references per file of the exact defect ISO-10 had just
    // repaired in the two WORM stubs (`EXECUTE FUNCTION backoffice.worm_ledger_no_mutate()`). So the
    // exclusion names the ONE member the choke publishes, and the self-test holds both halves.
    re: /(?<![.\w$])backoffice\.(?!(?:js|ts|mjs|cjs|json|d\.ts)\b)(?!table\s*\()[a-z_]{2,}/,
    says: 'a schema-qualified `backoffice.<relation>` reference, which a renamed schema makes wrong',
  },
  {
    id: 'connection',
    re: /\b(?:connectionName|connection)\s*[:=]\s*['"]backoffice['"]|\.connection\(\s*['"]backoffice['"]\s*\)/,
    says: 'the shared connection wired by name rather than from `backofficeConnectionName`',
  },
  {
    id: 'schema',
    // CASE-INSENSITIVE, AND THE `i` IS WHAT MAKES THE WORD BOUNDARY DO THE WORK. Written without it,
    // the alternatives were `schema|schemaName|SCHEMA|schema_name` and the reason
    // `backofficeSchemaName: 'backoffice'` was admitted turned out to be CASE and not the boundary:
    // the substring is `SchemaName`, which none of those four spellings matches. The campaign for
    // this invariant measured it, M6, by dropping the `\b` and watching nothing fire. So the header
    // above was describing a mechanism the pattern did not have. With `i` the boundary is the real
    // discriminator, and the pattern also gains two spellings it was silently missing,
    // `const Schema = 'backoffice'` and `SchemaName: 'backoffice'`.
    re: /\b(?:schema|schemaname|schema_name)\s*[:=]\s*['"]backoffice['"]|\.withSchema\(\s*['"]backoffice['"]\s*\)|"backoffice"\."?[a-z_]{2,}/i,
    says: 'the shared schema named as a literal rather than read from `backofficeSchemaName`',
  },
  {
    id: 'quoted-schema',
    // THE SIXTH PATTERN, AND IT EXISTS BECAUSE A PLANT FOUND THIS SCAN BLIND TO THE ONE SPELLING
    // SOL'S OWN QUALIFIER EMITS. `ef8d232` hardcoded `"backoffice"."${WORM_LEDGER_TABLE}"` in
    // `src/audit/worm_ledger_writer.ts` in place of the `qualifyBackofficeTable` call, and measured
    // what the five patterns above made of it: ZERO hits. The clean writer has exactly one, from
    // `raw-qualify`, on the CORRECT line, and `EXCLUSIONS` carries the file precisely to excuse it,
    // so the plant did not merely go unnoticed, it went red by rule 6's stale-exclusion arm instead,
    // printing that the entry "carries no literal any more" and must leave. That is true of the text
    // and the opposite of what happened: a reader who followed it would delete the one entry and
    // make a host-breaking hardcoded prefix permanently invisible. Red for the wrong reason with a
    // printed repair that licenses the defect, which is why rule 6's message now names both causes.
    //
    // THE GAP IS NARROWER THAN "THE QUOTED FORM", and that was measured rather than assumed. The
    // `schema` pattern above already ends in `"backoffice"\."?[a-z_]{2,}`, so a quoted schema whose
    // TABLE part is a bare or quoted lowercase identifier is caught today: `"backoffice"."worm_ledger"`
    // and `"backoffice".worm_ledger` both fire. What it cannot reach is a table part that is not
    // `[a-z_]`, which is every spelling a real copy of the qualifier's output takes: an interpolation
    // `"backoffice"."${WORM_LEDGER_TABLE}"` and a concatenation `'"backoffice"."' + TABLE + '"'`. So
    // the discriminator is not the quoting of the table, it is the quoting of the SCHEMA, and this
    // pattern reads that and nothing else.
    //
    // WHICH IS WHY THE SCHEMA SIDE IS THE WHOLE RULE AND THE TABLE SIDE IS A BARE `"`. The qualifier
    // renders `` `"${schema}"."${table}"` `` at `isolation/backoffice_table.ts:32` with BOTH parts
    // interpolated, and that is the legitimate form: a quoted schema that came from configuration
    // carries `${` and not a name. So `"backoffice"."` is wrong whatever follows it, and
    // `"${anything}"."` is right whatever follows it, with no third case to separate. Measured at
    // zero hits over the derived subject of all five packages, 1183 files, so it adds no red to a
    // clean tree.
    //
    // THE TRAILING `"` IS LOAD-BEARING AND A FALSE POSITIVE PAID FOR IT. The first version was
    // `/"backoffice"\s*\./`, on the reasoning that a quoted schema followed by a dot is wrong
    // whatever comes next, and it fired on
    // `tests/@guarantees/isolation/unit/isolation_protected_set.spec.ts:468`, where the dot is a
    // REGEX METACHARACTER in `/"backoffice".*derives no relation to protect/s`. Requiring the dot to
    // be followed by the opening quote of an identifier separates a SQL qualification from a regex
    // wildcard, because a quoted relation reference always quotes the relation too.
    re: /"backoffice"\s*\.\s*"/i,
    // The `i` is unmeasurable on today's tree, both folds scanning to zero, and it is the safer
    // side rather than a copy of the `schema` pattern's habit: a quoted identifier is CASE-SENSITIVE
    // to the engine, so `"BackOffice"."x"` is a hardcoded reference to a schema no configuration
    // owns at all, which is worse than the one this pattern is named for rather than better.
    says:
      'the shared schema written as a quoted literal, which is the form sol\'s own qualifier emits, ' +
      'so a hand-copy of its OUTPUT reaches the relation with the configured name bypassed',
  },
  {
    id: 'qualify-literal',
    // THE SEVENTH PATTERN, AND IT IS ISO-10's RATHER THAN ISO-12's, which is the whole reason it is
    // a pattern of its own instead of a narrowing of the one below it. The two uses of
    // `qualifyBackofficeTable(` are different defects: passing it the CONFIGURED schema is correct
    // about the name and says nothing about the tenant filter, which is ISO-12's subject, and
    // passing it a literal schema bakes a name the configuration owns, which is ISO-10's. One
    // pattern covering both meant one excuse row had to cover both, and `raw-qualify` has five of
    // them, so a renderer that wrote `qualifyBackofficeTable('backoffice', table)` was caught by
    // NOTHING in the five files where this call is legitimate.
    //
    // MEASURED BY PLANTING, 2026-12-03, and the plant is the one the withdrawal of M13 in
    // `round-2026-11-03/kill-iso10-mutants.mjs` says it verified. Both renderers in
    // `src/audit/unpublished/immutability_trigger_ddl.ts` were given the literal and the gate exited
    // 0 over 535 files with the same summary line as the clean tree. The other six patterns cannot
    // reach it: `schema` needs a `:` or an `=` before the quoted name or a `"backoffice".` prefix,
    // `quoted-schema` needs the schema quoted the way the ENGINE quotes it, and a bare argument is
    // neither.
    //
    // WHY A SPLIT RATHER THAN THE NARROWING THAT WITHDRAWAL NAMED. That note proposed narrowing
    // `raw-qualify` itself to a quoted first argument, which would have let three excuse rows leave.
    // It would also have deleted ISO-12's subject: that invariant's mechanism names
    // `qualifyBackofficeTable(` as its scan, the audit counted 144 raw-spelling lines behind it, and
    // what the pattern buys today is a RATCHET, since every call in sol is declared and a sixth
    // caller is therefore red. The rows were only worth removing because they were blinding, and
    // scoping the excuse to one pattern is what stops them blinding: the five rows stay, ISO-12's
    // ratchet stays, and the literal is red in all 535 files rather than in 530 of them. That is the
    // same correction the exclusion table itself took on 2026-12-01, one level in.
    //
    // THE FIRST ARGUMENT AND ONLY THE FIRST, because the SECOND is legitimately a literal almost
    // everywhere: `qualifyBackofficeTable(schema, 'tenant_audit_logs')` names a relation, which is
    // not a name the configuration owns. So the pattern anchors on the opening quote that follows
    // the open parenthesis and reads nothing else, and the discrimination cases below hold both
    // directions of that.
    re: /\bqualifyBackofficeTable\s*\(\s*['"]/,
    says:
      'the shared schema handed to sol\'s own qualifier as a literal, so the one function that ' +
      'exists to apply the configured name is given a baked one instead',
  },
  {
    id: 'raw-qualify',
    // ISO-12's first added subject. `qualifyBackofficeTable(` is the spelling the frozen monorepo
    // reached a shared-plane relation with in seven production files, and it is not a hardcoded name
    // at all: it takes the CONFIGURED schema and returns a safe reference, which is why ISO-10's
    // three patterns are all green over it. What makes it ISO-12's subject is the other half of the
    // call, the builder it feeds: `db.from(qualifyBackofficeTable(schema, 'billing_customers'))` is
    // correctly qualified AND carries no tenant filter, which is the decision this invariant moved
    // into one choke. So the pattern is the call itself, anywhere but the choke that is now its only
    // legitimate caller.
    re: /\bqualifyBackofficeTable\s*\(/,
    says:
      'a shared-plane relation qualified by hand rather than reached through the published choke, ' +
      'which carries the tenant filter a caller would otherwise have to remember',
  },
  {
    id: 'raw-with-schema',
    // ISO-12's second added subject, and BROADER THAN THE `schema` PATTERN ABOVE ON PURPOSE. That one
    // matches `.withSchema('backoffice')`, the literal; this one matches every `.withSchema(`, because
    // the spelling the old tree actually uses is `.withSchema(schema)` with the name read from
    // configuration, which is correct about the name and silent about the tenant. The audit counted it
    // at `tenant_adapter.ts:44` and `:68`, `flusher.ts:98` and `:155` and `factory.ts:48`.
    // THE RECEIVER IS PART OF THE PATTERN, measured on this scan's first run over the real package:
    // ten of its sixteen hits were `this.schema.withSchema(schema).createTable(...)` in sol's own
    // migration stubs. That is DDL, and ISO-12's subject is "a raw read or write of a shared-plane
    // relation", which a `createTable` is neither: it creates the relation this invariant then
    // filters reads of, and it has no tenant to filter by because no row exists yet. Lucid's schema
    // builder is reached as `this.schema` inside a migration and a query client never is, so the
    // lookbehind separates the two exactly, and what the pattern keeps is the five sites the audit
    // actually counted.
    re: /(?<!this\.schema)\.withSchema\s*\(/,
    says:
      'a builder pointed at a schema by hand, which reaches a shared-plane relation with no tenant ' +
      'filter whatever the schema name came from',
  },
]

/**
 * The declared exclusions: a file that carries the literal legitimately, naming WHICH PATTERN it is
 * excused for, with the reason written out.
 *
 * ISO-10 permits exactly this and no more, "every remaining exclusion is a declared entry with a
 * written reason", and the thing it replaces is the carried guard's four substring tests on a path,
 * which exempted `/tests/`, `/stubs/`, `examples/` and the test kit WHOLESALE and let the file the
 * invariant names by line straight through. TEN entries over eleven (file, pattern) pairs as of
 * 2026-12-03, where this line read seven over eight from the day it was written until the day the
 * count was taken off a run instead, and rule 6 holds the table against what the scan finds in BOTH
 * directions, so a declared pair the scan no longer produces is red: the list can only shrink.
 *
 * A path and not a glob, deliberately. A directory here would be the defect again.
 *
 * AND AN ENTRY NAMES A PATTERN BECAUSE A WHOLE-FILE EXCUSE CANNOT BE REPAIRED, which was measured on
 * 2026-12-01 rather than reasoned about. The value here used to be the reason string alone, and one
 * entry then excused every pattern's hits in the file it named. `ef8d232` hardcoded
 * `"backoffice"."${WORM_LEDGER_TABLE}"` into `src/audit/worm_ledger_writer.ts` and found the five
 * patterns of that day blind to it; adding the sixth made the hit exist, and the whole-file entry
 * standing over this writer's LEGITIMATE `qualifyBackofficeTable` call swallowed it, so the plant
 * went from a wrong-reason red to a SILENT GREEN. The sixth pattern could not close the finding it
 * came from without this change, which is the useful half: the blindness was two defects wearing one
 * symptom, a pattern that could not see the spelling and a table that could not scope the excuse.
 * Scoping it costs nothing measured, because no entry needs `quoted-schema` or `qualify-literal`, and
 * what it buys is that a hardcoded prefix, and a literal handed to the qualifier, are red in all
 * 535 files rather than in 525 of them.
 *
 * THE PATTERN SETS BELOW ARE MEASURED AND NOT DECLARED BY HAND. Each is the id set the scan actually
 * produces for that file on a clean tree, so a reader can re-derive the whole column by running the
 * scan with the table emptied, and rule 6's ratchet is what keeps it honest afterwards.
 */
export const EXCLUSIONS = new Map([
  [
    'src/models/backoffice_base_model.ts',
    {
      patterns: ['connection'],
      why:
    'the published base class\'s own field default, which `boot/isolation_wiring.ts` overwrites from ' +
      '`backofficeConnectionName` for every model that registered. It is carried from the frozen ' +
      'guard, whose own allow-list named it for the same reason, and it is stronger here than it was ' +
      'there: the state the default is reachable in is a backoffice model that never registered, ' +
      'which ISO-01\'s choke refuses at compile time and ISO-05\'s derivation refuses at boot, so ' +
      'nothing this literal can reach is a relation sol would query.',
    },
  ],
  [
    'src/models/tenant_backoffice_model.ts',
    {
      patterns: ['connection'],
      why:
    'the same field default on the per-tenant shared-plane base class, overwritten at boot by the ' +
      'same line, and reachable only in the same unregistered state ISO-01 refuses.',
    },
  ],

  // ISO-12's four, added 2026-11-03 with the two patterns above. The invariant predicted TWO, "the
  // choke's own file and ISO-10's stub renderer", and the stub renderer is not among them: with the
  // receiver in the `raw-with-schema` pattern a migration's DDL no longer matches at all, so the
  // stubs need no row. The three that replace it were measured on the scan's first run and each is a
  // legitimate reach that the pattern cannot distinguish from an illegitimate one.
  [
    'src/isolation/backoffice_table.ts',
    {
      patterns: ['raw-qualify', 'raw-sql'],
      why:
    "THE CHOKE ITSELF, which ISO-12 names as an exclusion and which needs the row for two separate " +
      "reasons. `qualifyBackofficeTable` is DECLARED here and called here, because the choke is what " +
      "turns a relation name into a qualified reference now that nothing else may. And the published " +
      "namespace object is called `backoffice`, so `backoffice.table` in this file is a member " +
      "expression that the `raw-sql` pattern reads as a schema-qualified relation: that pattern " +
      "already carries a lookbehind for the PLANE_ROW_SCOPE key of the same name, and a namespace " +
      "object at the start of an expression is not preceded by a dot, so the lookbehind cannot reach " +
      "it. WHAT THE ROW COSTS is that a genuine hardcoded `backoffice.` reference in this one file " +
      "would pass, and what bounds it is that this file has one job: every reference it builds goes " +
      "through `getConfig().backofficeSchemaName` two lines from the call.",
    },
  ],
  [
    'src/isolation/unpublished/tenant_adapter.ts',
    {
      patterns: ['raw-with-schema'],
      why:
    "sol's OWN plane routing, which is the one `.withSchema(` in this package that is not a caller " +
      "deciding where a relation lives: it reads the model's plane through ISO-01's total `planeOf` " +
      "and points the builder at the configured shared schema for a model declared on that plane. " +
      "ISO-12's statement names this very method and says it is NOT the choke for relation queries, " +
      "which is why the hooks exist; it does not say the adapter should stop qualifying. The tenant " +
      "filter for these same queries is added by `relation_scope_hooks.ts` on the model, so the two " +
      "halves meet on one builder.",
    },
  ],
  [
    'src/audit/audit_chain_writer.ts',
    {
      patterns: ['raw-qualify'],
      why:
        "WRM-03's writer, added 2026-12-03, on exactly the footing the ledger writer below it has " +
        "and for the same two reasons. It is the second subject of the one chain implementation " +
        "WRM-01 asks for, so it qualifies its own relation once in a constructor and hands the " +
        "reference to `unpublished/chain_core.ts`; and it is barrel-free by design, taking its " +
        "schema through injected deps rather than reading the config singleton, which is the " +
        "arrangement `backoffice_table.ts`'s own docblock describes and the reason this module " +
        "stays constructible in a process that booted no application. It cannot reach the choke for " +
        "the reason the choke exists, since `qualifyBackofficeTable` returns a reference for a " +
        "FILTERED read and an append admitted whatever claim the writing transaction carries is the " +
        "opposite of that by invariant. WHAT THE ROW COSTS is bounded the way its sibling's is: the " +
        "one relation it names is a literal the compiler holds against `ImmutableTable`, and the " +
        "seventh pattern of this scan is what makes a LITERAL schema in this file red whatever this " +
        "row says, which is the whole point of splitting the two uses apart.",
    },
  ],
  [
    'src/audit/worm_ledger_writer.ts',
    {
      patterns: ['raw-qualify'],
      why:
    "WRM-11's own writer, and ISO-13 is explicit that its appends are WRM-11's and not this " +
      "invariant's: the renderer emits NO platform write policy for a member of `IMMUTABLE_TABLES` " +
      "and gives it a `FOR SELECT` tenant policy, because a second route to the chain would be a " +
      "second answer to who may write the evidence. This writer is barrel-free by design and takes " +
      "its schema through injected deps, which is the arrangement `backoffice_table.ts`'s own " +
      "docblock describes, so it calls the qualifier directly rather than reading the config " +
      "singleton.",
    },
  ],
  [
    'src/audit/unpublished/worm_append.ts',
    {
      patterns: ['raw-qualify'],
      why:
    "WRM-11's LEDGER append, landed 2026-12-02, on exactly the footing its sibling below it has and " +
      "for the same two reasons. `13-audit-worm.md`'s WRM-11 names one append route per chain table, " +
      "and this module is `worm_ledger`'s: the two functions' qualified names, their DDL and the " +
      "privilege statements that make them the only route. It cannot reach the choke for the reason " +
      "the choke exists, since `qualifyBackofficeTable` returns a reference for a FILTERED read and " +
      "an append admitted whatever claim the writing transaction carries is the opposite of that by " +
      "invariant. And it takes the schema as a PARAMETER rather than reading the config singleton, " +
      "which ISO-10 requires of anything a migration renders: the stub that creates these functions " +
      "runs before any boot and has no configuration to read. TWO functions rather than one by the " +
      "user's decision of 2026-12-02, because sol computes the chain checksum in TypeScript over a " +
      "canonical text whose second field is the row's position, so a caller cannot compute a " +
      "checksum for a position a function has not chosen yet. WHAT THE ROW COSTS is bounded the same " +
      "way: every reference this module builds names `WORM_LEDGER_TABLE`, which `immutable_tables.ts` " +
      "declares, and none is written here.",
    },
  ],
  [
    'src/audit/unpublished/immutability_trigger_ddl.ts',
    {
      patterns: ['raw-qualify'],
      why:
        "WRM-05's trigger generator, added 2026-12-03, on exactly the footing the two append modules " +
        "below it stand on. It renders the refusing function and the three triggers for each member " +
        "of `IMMUTABLE_TABLES`, which is DDL a MIGRATION runs: the stub that creates them executes " +
        "before any boot and has no configuration singleton to read, so the schema is a PARAMETER, " +
        "which ISO-10 requires of anything a migration renders. It cannot reach the choke for the " +
        "reason the choke exists, since `backofficeTable` returns a reference for a FILTERED read and " +
        "`ALTER TABLE` is not a read at all. The caller that DOES read the configuration is the " +
        "published face, `audit/immutability_trigger_install.ts`, which is the one place `getConfig()` " +
        "is consulted for this renderer. WHAT THE ROW COSTS is bounded the same way its siblings' is: " +
        "every relation this module names is an `ImmutableTable`, so the compiler refuses a relation " +
        "`immutable_tables.ts` does not declare, and the trigger and function names are DERIVED from " +
        "the table rather than written here.",
    },
  ],
  [
    'src/audit/unpublished/audit_append.ts',
    {
      patterns: ['raw-qualify'],
      why:
    "WRM-11's OTHER append, on the same footing as the writer above it and added 2026-11-05 with " +
      "the function itself. `13-audit-worm.md`'s WRM-11 names one append function per chain table, " +
      "`sol_audit_append` for `tenant_audit_logs` and the writer's own for `worm_ledger`, and this " +
      "module is the first of those two: the function's qualified name, its DDL and the privilege " +
      "statements that make it the only route. It cannot reach the choke for the reason the choke " +
      "exists: `qualifyBackofficeTable` returns a reference for a FILTERED read, and an append " +
      "admitted whatever claim the writing transaction carries is the opposite of that by " +
      "invariant. It also takes the schema as a PARAMETER rather than reading the config singleton, " +
      "which ISO-10 requires of anything a migration renders: the stub that creates this function " +
      "runs before any boot and has no configuration to read. WHAT THE ROW COSTS is bounded the way " +
      "the choke's own is: every reference this module builds is one of the two relation names " +
      "`immutable_tables.ts` declares, read from the model rather than written here.",
    },
  ],
  [
    'tests/@guarantees/security/unit/immutability_trigger_harden.spec.ts',
    {
      patterns: ['schema'],
      why:
        "WRM-05's hardening spec, added 2026-12-03, and the literal is the SUBJECT rather than a " +
        "lapse. One of its cases renders the install twice, once for a schema named `backoffice` and " +
        "once for one named `renamed_plane`, and asserts that every statement carries the name it was " +
        "given and never the other: that is the test which would go red if the renderer ever baked a " +
        "schema in, which is ISO-10's own defect. A spec that read the name from `getConfig()` could " +
        "not make that comparison, because there would be one name and nothing to contrast it with. " +
        "WHAT THE ROW COSTS is nothing a host can reach: this file ships in no package and renders no " +
        "DDL any database executes.",
    },
  ],
  [
    'src/testing/factory.ts',
    {
      patterns: ['raw-with-schema'],
      why:
    "the shipped test kit writing the `tenants` relation, which is PLATFORM-scoped: its rows belong " +
      "to the deployment and not to a tenant, so there is no tenant column to filter on and the " +
      "choke would return an unfiltered builder for it anyway. It also cannot reach the choke even " +
      "in principle, because the first overload needs a `ScopedTransaction` and this helper is what " +
      "CREATES the tenant a scope would be opened for. The explicit `.withSchema` is AD-08's, so a " +
      "shipped helper does not depend on the connection's search_path.",
    },
  ],
])

/** A prose line. Code is code, so only a line that BEGINS as a comment is skipped. */
function isComment(line) {
  const t = line.trim()
  return t.startsWith('*') || t.startsWith('//') || t.startsWith('/*')
}

/** Rules 2, 3 and 4: the three uses, over one file's text. */
export function scanText(text) {
  const lines = text.split('\n')
  const found = []
  for (let i = 0; i < lines.length; i++) {
    if (isComment(lines[i])) continue
    for (const pattern of PATTERNS) {
      if (pattern.re.test(lines[i])) found.push({ line: i + 1, id: pattern.id, says: pattern.says })
    }
  }
  return found
}

/**
 * Rule 1: the subject, derived.
 *
 * `compiled` is every file matching a `tsconfig.json` `include` pattern. `shipped` is every file
 * under a `package.json` `files` entry. `outDir` is resolved from the build config's `extends` chain
 * and subtracted from both. The three counts come back so rules 4 and 5 can be about coverage rather
 * than about non-emptiness: ISO-10 is explicit that "a subject that resolves to the stubs alone is
 * non-empty and blind, and a subject that resolves to zero files reports the same green as a clean
 * tree".
 */
export function deriveSubject(dir, { readFile = (p) => readFileSync(p, 'utf8') } = {}) {
  const tsconfigPath = join(dir, 'tsconfig.json')
  const pkgPath = join(dir, 'package.json')
  if (!existsSync(tsconfigPath)) return { error: `${dir} has no tsconfig.json, so there is nothing to derive what it compiles from` }
  if (!existsSync(pkgPath)) return { error: `${dir} has no package.json, so there is nothing to derive what it ships from` }

  const tsconfig = JSON.parse(stripJsonComments(readFile(tsconfigPath)))
  const pkg = JSON.parse(stripJsonComments(readFile(pkgPath)))
  const include = Array.isArray(tsconfig.include) ? tsconfig.include : []
  const files = Array.isArray(pkg.files) ? pkg.files : []
  if (include.length === 0) return { error: `${dir}/tsconfig.json declares no \`include\`, so the compiled half of the subject would be empty and this run would report nothing about it` }
  if (files.length === 0) return { error: `${dir}/package.json declares no \`files\`, so the shipped half of the subject would be empty and every template would be unread` }

  const outDir = resolveOutDir(dir, readFile)
  if (outDir.error) return outDir

  const compiled = []
  for (const pattern of include) compiled.push(...expandInclude(dir, pattern))
  const shipped = []
  for (const entry of files) shipped.push(...walkEntry(dir, entry))

  const underOut = (rel) => rel === outDir.rel || rel.startsWith(`${outDir.rel}/`)
  const keptCompiled = compiled.filter((rel) => !underOut(rel))
  const keptShipped = shipped.filter((rel) => !underOut(rel))
  const subtracted = compiled.length - keptCompiled.length + (shipped.length - keptShipped.length)

  // The union, with the compiled half winning a path both halves name, so a file is judged once.
  const compiledSet = new Set(keptCompiled)
  const assets = keptShipped.filter((rel) => !compiledSet.has(rel))
  return {
    outDir: outDir.rel,
    compiled: keptCompiled.sort(),
    assets: assets.sort(),
    subtracted,
    subject: [...keptCompiled, ...assets].sort(),
  }
}

/**
 * The `outDir` to subtract, followed through `extends` from the build config.
 *
 * It looks in `tsconfig.build.json` first and then in `tsconfig.json`, because this package declares
 * it in the former, and it follows `extends` so a package that declares it in a shared base is read
 * correctly. Not finding one anywhere is a REFUSAL: an empty subtraction and an unknown subtraction
 * are two states, and the second is the one that makes the scan go red on a compiled twin after a
 * build with nothing in the output saying why.
 */
function resolveOutDir(dir, readFile) {
  const seen = new Set()
  const look = (path) => {
    const abs = resolve(path)
    if (seen.has(abs) || !existsSync(abs)) return undefined
    seen.add(abs)
    const config = JSON.parse(stripJsonComments(readFile(abs)))
    const own = config.compilerOptions && config.compilerOptions.outDir
    if (typeof own === 'string') return resolve(dirname(abs), own)
    if (typeof config.extends === 'string') return look(resolve(dirname(abs), config.extends))
    return undefined
  }
  for (const candidate of ['tsconfig.build.json', 'tsconfig.json']) {
    const found = look(join(dir, candidate))
    if (found !== undefined) {
      return { rel: relative(dir, found).split(sep).join('/') }
    }
  }
  return {
    error:
      `${dir} declares no \`outDir\` in tsconfig.build.json or tsconfig.json, or in anything they ` +
      `extend, so this scan cannot subtract the build output from what \`package.json\`'s \`files\` ` +
      `ships. It refuses rather than subtracting nothing: an empty subtraction reads identically to ` +
      `a correct one until somebody runs a build, and then every source with a legitimate literal is ` +
      `reported twice, once at its own path and once at its compiled twin.`
  }
}

/** Expand one `include` pattern. Only the `**` and `*` forms tsconfig actually uses are handled. */
function expandInclude(dir, pattern) {
  const m = /^(.*?)\/?\*\*\/\*(\.[A-Za-z.]+)$/.exec(pattern)
  if (m) return walkMatching(dir, m[1], (rel) => rel.endsWith(m[2]))
  const single = /^(.*?)\/\*(\.[A-Za-z.]+)$/.exec(pattern)
  if (single) {
    const base = join(dir, single[1])
    if (!existsSync(base)) return []
    return readdirSync(base)
      .filter((name) => name.endsWith(single[2]) && statSync(join(base, name)).isFile())
      .map((name) => `${single[1]}/${name}`)
  }
  // A plain path: a file is itself, a directory is everything under it.
  return walkEntry(dir, pattern)
}

function walkMatching(dir, base, keep) {
  const start = base === '' ? dir : join(dir, base)
  if (!existsSync(start)) return []
  const out = []
  const walk = (abs) => {
    for (const name of readdirSync(abs)) {
      if (name === 'node_modules' || name.startsWith('.')) continue
      const child = join(abs, name)
      const st = statSync(child)
      if (st.isDirectory()) walk(child)
      else {
        const rel = relative(dir, child).split(sep).join('/')
        if (keep(rel)) out.push(rel)
      }
    }
  }
  walk(start)
  return out
}

function walkEntry(dir, entry) {
  const abs = join(dir, entry)
  if (!existsSync(abs)) return []
  if (statSync(abs).isFile()) return [entry.split(sep).join('/')]
  return walkMatching(dir, entry, () => true)
}

/**
 * The six rules over one package.
 *
 * Rules 4 and 5 are about the SUBJECT and not about the files, which is the half a reader should
 * look at first: a scan whose subject lost a term reports the same green as a clean tree.
 */
export function judge(state, exclusions = EXCLUSIONS) {
  const violations = []
  const excused = new Map()
  for (const rel of state.subject) {
    let text
    try {
      text = state.read(rel)
    } catch {
      continue
    }
    const hits = scanText(text)
    const entry = exclusions.get(rel)
    for (const hit of hits) {
      // AN EXCLUSION EXCUSES A PATTERN AND NOT A FILE, which is the change `ef8d232`'s plant forced
      // and the reason the sixth pattern could not close that finding alone. The table used to be
      // keyed by path with a prose reason, and one entry excused every pattern's hits in the file it
      // named. So the entry written to excuse this writer's legitimate `qualifyBackofficeTable` call
      // also excused the hardcoded `"backoffice"."${WORM_LEDGER_TABLE}"` planted on the very same
      // line: the plant DELETES the `raw-qualify` hit and adds a `quoted-schema` one, a different
      // pattern for a different defect, and a whole-file entry cannot tell those apart. Adding the
      // sixth pattern on its own therefore moved that plant from red-for-the-wrong-reason to SILENT
      // GREEN, measured, which is strictly worse than the state it was meant to repair. Scoping the
      // entry to the id it was written for is what makes the pattern reach the file it was found in.
      // No entry needs `quoted-schema` or `qualify-literal`, so a hardcoded prefix and a literal
      // schema handed to the qualifier are now red in all 535 files rather than in 525 of them.
      if (entry !== undefined && entry.patterns.includes(hit.id)) {
        let ids = excused.get(rel)
        if (ids === undefined) {
          ids = new Set()
          excused.set(rel, ids)
        }
        ids.add(hit.id)
        continue
      }
      violations.push({ rel, line: hit.line, id: hit.id, says: hit.says })
    }
  }

  // Rule 6, the other direction. An entry whose file no longer carries the literal is a violation,
  // so the table only shrinks, which is the ratchet every other ledger in this repository uses. An
  // entry naming a file outside the subject is the same finding with a different cause and gets its
  // own sentence, because "somebody repaired it" and "somebody moved it out of the subject" are two
  // states and the second one means this scan stopped reading the file it excused.
  //
  // AND THE STALE ARM NAMES TWO CAUSES FOR THE SAME REASON THE OTHER ARM ALREADY DID, which is the
  // asymmetry `ef8d232`'s plant turned into a finding. That arm asserted one cause, "the entry is
  // stale and must leave", and a plant on `src/audit/worm_ledger_writer.ts` reached it by the other:
  // the hardcoded prefix was a spelling no pattern matched, so the file had zero hits, was not
  // excused, and this message told the reader to delete the one entry standing over a real defect.
  // A reader who complied would have made it permanently invisible. The scan was repaired by the
  // `quoted-schema` pattern, so that particular blindness is closed, but the message is the part
  // that generalises: every future blind spot arrives here wearing the same clothes as a repair, and
  // this arm cannot tell them apart any more than the other one can. So it asks rather than
  // instructs, and the cheap check it names is the one that answers it, since a file that was
  // genuinely repaired reads as configuration at the line the entry's reason describes.
  // THE RATCHET IS PER (FILE, PATTERN) NOW, which is the reverse direction of the same change. A
  // file-keyed ratchet could only say "this file still carries something", so an entry declaring two
  // patterns stayed green when one of them was repaired and went on excusing an id nothing produced.
  // Each declared pair is held on its own, so the table shrinks one pattern at a time.
  const known = new Set(PATTERNS.map((p) => p.id))
  for (const [rel, entry] of exclusions) {
    const inSubject = state.subject.includes(rel)
    if (!inSubject) {
      violations.push({
        rel,
        line: 0,
        id: 'exclusion',
        says:
          `is a declared exclusion the derived subject does not contain, so this scan is excusing a ` +
          `file it never reads. Either the file moved or a subject term was lost.`,
      })
      continue
    }
    for (const id of entry.patterns) {
      // AN ID NO PATTERN DECLARES IS ITS OWN VIOLATION rather than a quiet nothing. Without this a
      // typo in the table excuses no hit at all, which is fail-closed and would be defensible, but
      // it then arrives at the stale arm below wearing the clothes of a repair, which is the exact
      // confusion this whole change exists to remove. A renamed pattern is the realistic cause.
      if (!known.has(id)) {
        violations.push({
          rel,
          line: 0,
          id: 'exclusion',
          says:
            `declares the pattern \`${id}\`, which no pattern in this scan has. It excuses nothing, ` +
            `so whatever it was written to admit is either red elsewhere or unseen. Known ids are ` +
            `${[...known].join(', ')}.`,
        })
        continue
      }
      if (excused.get(rel)?.has(id)) continue
      violations.push({
        rel,
        line: 0,
        id: 'exclusion',
        says:
          `is a declared exclusion for the pattern \`${id}\` and this scan now finds no \`${id}\` ` +
          `hit in it. EITHER the file was repaired, in which case that pattern must leave the ` +
          `entry, OR the pattern went blind to the spelling the file carries now, in which case ` +
          `deleting it hides the defect it was standing over. Read the file at the site this reason ` +
          `describes before editing the table: configuration there means the first, a hardcoded ` +
          `name means the second and the repair is a pattern. Its reason was: ${entry.why}`,
      })
    }
  }

  // Rule 4: COVERAGE, in both halves. ISO-10's guard field asks for exactly this instead of
  // non-emptiness, because the subject can lose one whole term and stay non-empty.
  if (state.compiled.length === 0) {
    violations.push({
      rel: state.label,
      line: 0,
      id: 'subject',
      says:
        'the derived subject carries no COMPILED source, so every configuration-reading module in ' +
        'this package went unread while the run still reported green',
    })
  }
  if (state.assets.length === 0) {
    violations.push({
      rel: state.label,
      line: 0,
      id: 'subject',
      says:
        'the derived subject carries no shipped NON-COMPILED asset, so every template went unread, ' +
        'which is where the literal this invariant is named for actually lived',
    })
  }

  // Rule 5: the subtraction is watched rather than assumed, which is ISO-10's third planted mutant.
  const twin = state.subject.find((rel) => rel === state.outDir || rel.startsWith(`${state.outDir}/`))
  if (twin !== undefined) {
    violations.push({
      rel: twin,
      line: 0,
      id: 'subject',
      says: `is under the resolved outDir \`${state.outDir}\` and reached the subject anyway, so a compiled twin is being judged as a source`,
    })
  }

  return {
    violations,
    counts: {
      subject: state.subject.length,
      compiled: state.compiled.length,
      assets: state.assets.length,
      subtracted: state.subtracted,
      // A COUNT OF (FILE, PATTERN) PAIRS AND NOT OF FILES, since that is what an entry excuses now.
      // The run line calls them "excused (file, pattern) pair(s)" rather than exclusions, because a
      // reader who reads 9 here and counts 7 rows in the table should find the arithmetic and not a
      // discrepancy: `backoffice_table.ts` declares two patterns and is two pairs.
      excused: [...excused.values()].reduce((n, ids) => n + ids.size, 0),
    },
  }
}

// -------------------------------------------------------------------------------------------------
// The run.
// -------------------------------------------------------------------------------------------------

/** Which packages to judge. `--package` repeats; the default is sol. */
export function subjects(argv, root) {
  const dirs = []
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] !== '--package') continue
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) {
      return { error: '`--package` needs a directory after it' }
    }
    dirs.push(resolve(root, value))
    i++
  }
  const unknown = argv.filter(
    (a, i) => a.startsWith('--') && a !== '--package' && a !== '--self-test' && argv[i - 1] !== '--package'
  )
  if (unknown.length > 0) return { error: `unknown argument(s): ${unknown.join(', ')}` }
  return { dirs: dirs.length > 0 ? dirs : [join(root, 'packages', 'sol')] }
}

export function readPackage(dir) {
  if (!existsSync(dir)) {
    return { error: `${dir} does not exist, so this run would report nothing about it and say nothing` }
  }
  const derived = deriveSubject(dir)
  if (derived.error) return { error: derived.error }
  return { label: relative(ROOT, dir).split(sep).join('/') || dir, read: (rel) => readFileSync(join(dir, rel), 'utf8'), ...derived }
}

export function main(argv) {
  const chosen = subjects(argv, ROOT)
  if (chosen.error) {
    console.error(`check-no-hardcoded-backoffice: ${chosen.error}`)
    process.exit(2)
  }
  const violations = []
  let judged = 0
  for (const dir of chosen.dirs) {
    const state = readPackage(dir)
    if (state.error) {
      console.error(`check-no-hardcoded-backoffice: ${state.error}`)
      process.exit(2)
    }
    judged++
    const { violations: found, counts } = judge(state)
    for (const v of found) violations.push({ ...v, label: state.label })
    console.log(
      `${state.label}: ${counts.subject} file(s) in the derived subject, ${counts.compiled} compiled ` +
        `and ${counts.assets} shipped asset(s), with ${counts.subtracted} path(s) subtracted as ` +
        `build output under \`${state.outDir}\`, and ${counts.excused} excused (file, pattern) pair(s)`
    )
  }
  if (judged === 0) {
    console.error('check-no-hardcoded-backoffice: judged no package, so this run reports nothing about ISO-10')
    process.exit(1)
  }
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`VIOLATION  ${v.label}/${v.rel}${v.line > 0 ? `:${v.line}` : ''}  ${v.says}`)
    }
    console.error(
      `check-no-hardcoded-backoffice: ${violations.length} violation(s). The shared schema and its ` +
        `connection are OPERATOR configuration (\`backofficeSchemaName\`, \`backofficeConnectionName\`); ` +
        `read them through \`getConfig()\` or qualify a relation with \`backofficeTable\`.`
    )
    process.exit(1)
  }
  console.log(`check-no-hardcoded-backoffice: ISO-10's derived subject holds over ${judged} package(s)`)
}

/**
 * `--self-test` plants each violation against a built tree and asserts the run finds it.
 *
 * ISO-10's guard field asks for four things by name and they are the first groups below: a fixture
 * under `src/` and one under `stubs/` that must BOTH be found, "because the current guard passes by
 * not looking rather than by finding nothing"; a negative fixture; and a case asserting the derived
 * subject is non-empty, sharpened into coverage of both halves for the reason that field gives. Its
 * third planted mutant is the group after: "plant the literal in a compiled twin under `outDir`
 * while its source is a declared exclusion, and it must not be counted, so the subtraction is itself
 * watched rather than assumed".
 *
 * THE LAST CASE IS THE REAL PACKAGE, which is the arrangement `check-platform-sessions.mjs` uses and
 * the one that found three things on its first run: a gate judged only against fixtures it wrote
 * itself is a gate whose subject derivation has never met a real manifest.
 */
export function selfTest() {
  // A FIXTURE PACKAGE IS JUDGED WITH NO EXCLUSIONS, and that is rule 6 working rather than a
  // concession to it. The real table names two files of `packages/sol`; a scratch package judged
  // against it is excusing files it does not contain, which rule 6 reports, correctly, as a scan
  // excusing something it never reads. So fixtures pass their own table and rule 6 gets its own
  // cases below, with a fixture file that really does carry the literal.
  const NONE = new Map()
  let cases = 0
  const failures = []
  const say = (name, pass, detail = '') => {
    cases++
    console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass || detail === '' ? '' : ` :: ${detail}`}`)
    if (!pass) failures.push(`${name}${detail === '' ? '' : ` :: ${detail}`}`)
  }

  const scratch = mkdtempSync(join(tmpdir(), 'iso10-'))
  try {
    // ---- The discrimination the whole rule set rests on ----------------------------------------
    // Each case is one line of source. The seven real sites that SUPPLY the configuration are why
    // these exist: a word boundary is what admits `backofficeSchemaName` with no exclusion list, and
    // that is a fact about a regex rather than a sentence in this file's header.
    const discrimination = [
      ["  backofficeSchemaName: 'backoffice',", false, 'the config field being supplied'],
      ["  backofficeConnectionName: 'backoffice',", false, 'the connection field being supplied'],
      ["const SCHEMA = 'backoffice'", true, 'baked into a local, which is the named defect'],
      ["const schema = 'backoffice'", true, 'baked into a local, lower case'],
      ["  schema: 'backoffice',", true, 'baked into an option'],
      ["  schemaName: 'backoffice',", true, 'baked into an option'],
      ["db.connection('backoffice').table('x')", true, 'the connection wired by name'],
      ["new Writer({ connectionName: 'backoffice' })", true, 'the connection wired in an object'],
      ['const sql = `SELECT * FROM backoffice.worm_ledger`', true, 'a qualified reference in raw SQL'],
      ['const ref = `"backoffice"."tenant_plans"`', true, 'a quoted qualified reference'],
      ["this.schema.withSchema('backoffice').createTable(t)", true, 'the schema selected by literal'],
      ["const Schema = 'backoffice'", true, 'a capitalised local, which the pattern missed before `i`'],
      ["  SchemaName: 'backoffice',", true, 'a capitalised option key, missed before `i`'],
      ["const backofficeSchema = 'backoffice'", false, 'a local named like the field, which is the stated residual limit'],
      ['connectionName: getConfig().backofficeConnectionName,', false, 'config-derived connection'],
      ['const schema = getConfig().backofficeSchemaName', false, 'config-derived schema'],
      ['const t = backofficeTable(table)', false, 'through the qualifying choke'],
      [' * writes to backoffice.worm_ledger through the helper', false, 'prose'],
      ["// const SCHEMA = 'backoffice' is what this replaced", false, 'a commented-out line'],
      ["const ref = './backoffice.js'", false, 'a module path and not a relation'],
      ["import setup from './setup_backoffice.ts'", false, 'a file name carrying the word'],
      // ISO-12's two added patterns, planted, and the three negatives that say how narrow they are.
      [
        "db.from(qualifyBackofficeTable(schema, 'billing_customers'))",
        true,
        "ISO-12's first added spelling: correctly qualified and carrying no tenant filter",
      ],
      [
        "const b = client.withSchema(getConfig().backofficeSchemaName).from('x')",
        true,
        "ISO-12's second: the schema read from config and the tenant still unfiltered",
      ],
      [
        'this.schema.withSchema(schema).createTable(t)',
        false,
        "a migration's DDL, which is neither a read nor a write of rows",
      ],
      [
        "const rows = await backoffice.table(trx, 'tenant_metrics')",
        false,
        "the published choke being CALLED, which the raw-sql pattern read as a qualified relation",
      ],
      [
        'EXECUTE FUNCTION backoffice.worm_ledger_no_mutate()',
        true,
        'a qualified FUNCTION call, which the choke exclusion must not blind the pattern to',
      ],

      // THE SIXTH PATTERN'S SEVEN, and the first of them is the plant `ef8d232` measured at zero
      // hits over the other five. These are the cases that hold the claim that the discriminator is
      // the quoting of the SCHEMA rather than of the table, because without them that claim is a
      // sentence in this file's header and nothing else.
      [
        'this.#table = `"backoffice"."${WORM_LEDGER_TABLE}"`',
        true,
        "a hand-copy of the qualifier's OUTPUT, the plant the other five patterns scored at zero",
      ],
      [
        `this.#table = '"backoffice"."' + WORM_LEDGER_TABLE + '"'`,
        true,
        'the same prefix reached by concatenation rather than interpolation',
      ],
      [
        `this.#table = '"backoffice"."worm_ledger"'`,
        true,
        'both parts quoted literals, which the `schema` pattern already caught and must keep catching',
      ],
      [
        `this.#table = '"backoffice".worm_ledger'`,
        true,
        'a quoted schema with a BARE table, which is the `schema` pattern\'s half of the subject',
      ],
      [
        'return `"${schema}"."${table}"`',
        false,
        "the qualifier's own render, which is the legitimate form and the reason the rule is the schema side",
      ],
      [
        'this.#table = `"${deps.schemaName}"."${WORM_LEDGER_TABLE}"`',
        false,
        'a configured schema with an interpolated table, which is what the repaired writer does',
      ],
      [
        '/"backoffice".*derives no relation to protect/s',
        false,
        'a REGEX whose dot is a metacharacter, which the first draft of the pattern fired on',
      ],

    ]
    for (const [line, want, why] of discrimination) {
      const got = scanText(line).length > 0
      say(`discrimination: ${why} is ${want ? 'flagged' : 'admitted'}`, got === want, JSON.stringify(line))
    }

    // ---- Attribution, which is what an any-hit assertion cannot see -----------------------------
    // THE CASES ABOVE ASK WHETHER A LINE IS FLAGGED AND NEVER BY WHICH PATTERN, and for the
    // qualifier that question has no useful answer: every spelling of
    // `qualifyBackofficeTable(` fires `raw-qualify`, so a case written up there for the seventh
    // pattern would have passed whether that pattern existed or not. That is the inert-witness shape
    // this bundle keeps paying for, and it matters here precisely because the whole change is that
    // ONE LINE can carry two different defects with two different excuses. So these cases name the
    // id set, exactly, in both directions.
    const attribution = [
      [
        "  const qualified = qualifyBackofficeTable('backoffice', table)",
        ['qualify-literal', 'raw-qualify'],
        'the planted literal carries BOTH ids, which is what lets one be excused and the other not',
      ],
      [
        'return qualifyBackofficeTable(deps.schemaName, WORM_LEDGER_TABLE)',
        ['raw-qualify'],
        "every legitimate call in the package: ISO-12's id alone, which its row excuses",
      ],
      [
        "const fn = qualifyBackofficeTable(schema, 'sol_audit_append')",
        ['raw-qualify'],
        'a literal RELATION name, which the configuration does not own, under a configured schema',
      ],
      [
        "return qualifyBackofficeTable('renamed_plane', immutabilityFunctionName(table))",
        ['qualify-literal', 'raw-qualify'],
        'a baked schema that is not the default one, which no pattern keyed on `backoffice` can read',
      ],
      [
        "const ref = qualifyBackofficeTable( 'backoffice' , table)",
        ['qualify-literal', 'raw-qualify'],
        'the same call spaced out, since the rule is the argument and not the spacing',
      ],
    ]
    for (const [line, want, why] of attribution) {
      const got = [...new Set(scanText(line).map((h) => h.id))].sort()
      const wanted = [...want].sort()
      say(
        `attribution: ${why}`,
        got.length === wanted.length && got.every((id, i) => id === wanted[i]),
        `${JSON.stringify(line)} gave [${got.join(', ')}], wanted [${wanted.join(', ')}]`
      )
    }

    // ---- A built package, with ISO-10's three planted fixtures ----------------------------------
    const pkg = join(scratch, 'pkg')
    const write = (rel, text) => {
      const abs = join(pkg, rel)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, text)
    }
    const manifests = () => {
      write('tsconfig.json', JSON.stringify({ include: ['src/**/*.ts', 'tests/**/*.ts'] }))
      write(
        'tsconfig.build.json',
        JSON.stringify({ extends: './tsconfig.json', compilerOptions: { outDir: './build' } })
      )
      write('package.json', JSON.stringify({ name: 'p', files: ['build', 'stubs'] }))
    }
    manifests()
    write('src/clean.ts', 'export const s = getConfig().backofficeSchemaName\n')
    write('stubs/clean.stub', 'const schema = getConfig().backofficeSchemaName\n')

    let state = readPackage(pkg)
    let out = judge(state, NONE)
    say('the negative fixture: a clean built package holds every rule', out.violations.length === 0, JSON.stringify(out.violations))
    say('and its subject carries both halves', state.compiled.length > 0 && state.assets.length > 0, `${state.compiled.length} compiled, ${state.assets.length} asset(s)`)

    write('src/utils/baked.ts', "const SCHEMA = 'backoffice'\n")
    state = readPackage(pkg)
    out = judge(state, NONE)
    say('a literal planted under src/ is found', out.violations.some((v) => v.rel === 'src/utils/baked.ts'), JSON.stringify(out.violations))

    write('stubs/migrations/baked.stub', "const SCHEMA = 'backoffice'\n")
    state = readPackage(pkg)
    out = judge(state, NONE)
    say('a literal planted under stubs/ is found too', out.violations.some((v) => v.rel === 'stubs/migrations/baked.stub'), JSON.stringify(out.violations))
    say('and both in the same run, which the path exemption prevented', out.violations.filter((v) => v.id === 'raw-sql' || v.id === 'schema' || v.id === 'connection').length === 2, JSON.stringify(out.violations.map((v) => `${v.rel}:${v.id}`)))

    write('build/src/utils/baked.js', "const SCHEMA = 'backoffice'\n")
    state = readPackage(pkg)
    out = judge(state, NONE)
    say('the compiled twin under outDir is NOT counted', !out.violations.some((v) => v.rel.startsWith('build/')), JSON.stringify(out.violations.map((v) => v.rel)))
    say('and the subtraction is reported rather than assumed', state.subtracted > 0, String(state.subtracted))
    say('rule 5 finds no outDir path in the subject', !state.subject.some((r) => r.startsWith('build/')), state.subject.filter((r) => r.startsWith('build/')).join(','))

    // ---- Rule 1's refusals: a subject term that cannot be derived -------------------------------
    rmSync(join(pkg, 'build'), { recursive: true, force: true })
    rmSync(join(pkg, 'src', 'utils'), { recursive: true, force: true })
    rmSync(join(pkg, 'stubs', 'migrations'), { recursive: true, force: true })

    write('tsconfig.json', JSON.stringify({ compilerOptions: {} }))
    say('a tsconfig with no include REFUSES rather than deriving an empty compiled half', String(readPackage(pkg).error).includes('no `include`'), String(readPackage(pkg).error))
    manifests()

    write('package.json', JSON.stringify({ name: 'p' }))
    say('a package.json with no files REFUSES rather than reading no template', String(readPackage(pkg).error).includes('no `files`'), String(readPackage(pkg).error))
    manifests()

    write('tsconfig.build.json', JSON.stringify({ extends: './tsconfig.json', compilerOptions: {} }))
    write('tsconfig.json', JSON.stringify({ include: ['src/**/*.ts'], compilerOptions: {} }))
    say('no outDir anywhere REFUSES rather than subtracting nothing', String(readPackage(pkg).error).includes('no `outDir`'), String(readPackage(pkg).error))
    manifests()

    write('tsconfig.build.json', JSON.stringify({ extends: './base.json' }))
    write('base.json', JSON.stringify({ compilerOptions: { outDir: './build' } }))
    say('outDir is followed through an extends chain, which is this package own shape', readPackage(pkg).outDir === 'build', String(readPackage(pkg).outDir))
    manifests()

    // ---- Rule 4: coverage, in each direction ---------------------------------------------------
    write('package.json', JSON.stringify({ name: 'p', files: ['build'] }))
    state = readPackage(pkg)
    say('a subject with no shipped asset is a VIOLATION and not a green run', judge(state, NONE).violations.some((v) => v.says.includes('NON-COMPILED')), JSON.stringify(judge(state, NONE).violations))
    manifests()

    write('tsconfig.json', JSON.stringify({ include: ['nothing/**/*.ts'] }))
    state = readPackage(pkg)
    say('a subject with no compiled source is a VIOLATION too', judge(state, NONE).violations.some((v) => v.says.includes('COMPILED')), JSON.stringify(judge(state, NONE).violations))
    manifests()

    // ---- Rule 6: the exclusion table, held in both directions -----------------------------------
    // ISO-10 permits a declared exclusion with a written reason and nothing else, so the table needs
    // the same ratchet every ledger in this repository has: it only shrinks.
    write('src/excused.ts', "const SCHEMA = 'backoffice'\n")
    state = readPackage(pkg)
    const excuse = new Map([
      ['src/excused.ts', { patterns: ['schema'], why: 'a fixture that carries it on purpose' }],
    ])
    say('a declared exclusion excuses the pattern it names', judge(state, excuse).violations.length === 0, JSON.stringify(judge(state, excuse).violations))
    say('and the run reports how much it excused rather than hiding it', judge(state, excuse).counts.excused === 1, String(judge(state, excuse).counts.excused))
    say('without the entry the same file is a violation', judge(state, NONE).violations.some((v) => v.rel === 'src/excused.ts'))

    // THE ROOT-FIX CASE, and it is `ef8d232`'s plant reproduced in a fixture. An entry excuses ONE
    // pattern, so a different pattern's hit in the same file is still a violation. Before this, the
    // entry written for the legitimate call excused the hardcoded prefix beside it, and adding the
    // sixth pattern alone turned that plant from a wrong-reason red into a silent green. The
    // interpolated form is used deliberately: it is the one spelling that matches `quoted-schema`
    // and NOTHING else, so a green here cannot be another pattern doing the work.
    write('src/excused.ts', "const SCHEMA = 'backoffice'\nconst t = `\"backoffice\".\"${TABLE}\"`\n")
    state = readPackage(pkg)
    say(
      "an entry for one pattern does NOT excuse another pattern's hit in the same file",
      judge(state, excuse).violations.some((v) => v.rel === 'src/excused.ts' && v.id === 'quoted-schema'),
      JSON.stringify(judge(state, excuse).violations)
    )
    say(
      'and the pattern it DOES name is still excused in that same run, so the entry is narrowed rather than voided',
      !judge(state, excuse).violations.some((v) => v.rel === 'src/excused.ts' && v.id === 'schema'),
      JSON.stringify(judge(state, excuse).violations.map((v) => v.id))
    )

    // THE SAME CASE FOR THE SEVENTH PATTERN, which is the blindness measured on 2026-12-03 and the
    // one the exclusion table could not narrow its way out of, because both ids came from one
    // pattern. The fixture is a DDL renderer's shape: the legitimate call declared, and the literal
    // beside it. `raw-qualify` is excused and `qualify-literal` is not, on the same line as well as
    // on another, since the planted call carries both ids at once.
    const ddl = new Map([
      [
        'src/renderer.ts',
        { patterns: ['raw-qualify'], why: 'a fixture renderer that cannot reach the choke' },
      ],
    ])
    write(
      'src/renderer.ts',
      'const a = qualifyBackofficeTable(schema, table)\n' +
        "const b = qualifyBackofficeTable('backoffice', table)\n"
    )
    state = readPackage(pkg)
    say(
      "an entry for ISO-12's call does NOT excuse ISO-10's literal in the same file",
      judge(state, ddl).violations.some(
        (v) => v.rel === 'src/renderer.ts' && v.id === 'qualify-literal' && v.line === 2
      ),
      JSON.stringify(judge(state, ddl).violations)
    )
    say(
      'and the legitimate call one line above it is still excused, so the renderer is not made unwritable',
      !judge(state, ddl).violations.some(
        (v) => v.rel === 'src/renderer.ts' && v.id === 'raw-qualify'
      ),
      JSON.stringify(judge(state, ddl).violations.map((v) => `${v.id}:${v.line}`))
    )
    rmSync(join(pkg, 'src', 'renderer.ts'), { force: true })

    write('src/excused.ts', 'const schema = getConfig().backofficeSchemaName\n')
    state = readPackage(pkg)
    say('a STALE entry, whose file no longer carries the pattern it names, is a violation', judge(state, excuse).violations.some((v) => v.id === 'exclusion' && v.says.includes('finds no `schema` hit')), JSON.stringify(judge(state, excuse).violations))
    // AND IT NAMES THE SECOND CAUSE, which is the half `ef8d232`'s plant reached and the message
    // used to deny. A zero-hit excused pair is either a repair or a blind pattern, this arm cannot
    // tell which, and the version that asserted "the entry is stale and must leave" sent a reader to
    // delete the entry standing over a live hardcoded prefix. Without this case the two-cause
    // wording is a paragraph in the rule's comment and the next edit can quietly restore the old
    // instruction, which is this repository's prose-is-not-a-control rule applied to a diagnostic.
    say(
      'and the stale message names BLINDNESS as the other cause rather than instructing a deletion',
      judge(state, excuse).violations.some(
        (v) => v.id === 'exclusion' && v.says.includes('blind') && v.says.includes('hides the defect')
      ),
      JSON.stringify(judge(state, excuse).violations.map((v) => v.says))
    )

    // AND THE RATCHET IS PER PAIR, which a file-keyed one could not hold: an entry declaring two
    // patterns where only one still fires used to read as green because the FILE still carried
    // something.
    write('src/excused.ts', "const SCHEMA = 'backoffice'\n")
    state = readPackage(pkg)
    const twoPatterns = new Map([
      ['src/excused.ts', { patterns: ['schema', 'quoted-schema'], why: 'two declared, one repaired' }],
    ])
    say(
      'an entry declaring two patterns where only one still fires is a violation for the other',
      judge(state, twoPatterns).violations.some((v) => v.id === 'exclusion' && v.says.includes('finds no `quoted-schema` hit')),
      JSON.stringify(judge(state, twoPatterns).violations.map((v) => v.says))
    )

    // AN ID NO PATTERN DECLARES is its own sentence rather than arriving dressed as a repair.
    const typo = new Map([['src/excused.ts', { patterns: ['schmea'], why: 'a renamed or mistyped id' }]])
    say(
      'an exclusion naming a pattern this scan does not have is its own violation',
      judge(state, typo).violations.some((v) => v.id === 'exclusion' && v.says.includes('which no pattern in this scan has')),
      JSON.stringify(judge(state, typo).violations.map((v) => v.says))
    )
    say(
      'and the file it names is judged rather than excused by the bad entry',
      judge(state, typo).violations.some((v) => v.rel === 'src/excused.ts' && v.id === 'schema'),
      JSON.stringify(judge(state, typo).violations.map((v) => v.id))
    )
    rmSync(join(pkg, 'src', 'excused.ts'), { force: true })
    state = readPackage(pkg)
    say('an entry naming a file the subject does not contain is its own violation', judge(state, excuse).violations.some((v) => v.id === 'exclusion' && v.says.includes('never reads')), JSON.stringify(judge(state, excuse).violations))

    // ---- The argument surface ------------------------------------------------------------------
    say('`--package` with no value refuses', String(subjects(['--package'], ROOT).error).length > 4)
    say('an argument it does not take refuses', String(subjects(['--nonsense'], ROOT).error).includes('unknown'))
    say('a missing directory refuses rather than judging nothing', String(readPackage(join(scratch, 'absent')).error).includes('does not exist'))

    // ---- The LAST case is the real package -----------------------------------------------------
    const real = readPackage(join(ROOT, 'packages', 'sol'))
    if (real.error) {
      say('real: packages/sol derives a subject', false, real.error)
    } else {
      const realOut = judge(real)
      say('real: packages/sol holds every rule', realOut.violations.length === 0, JSON.stringify(realOut.violations))
      say('real: its subject carries both halves', real.compiled.length > 0 && real.assets.length > 0, `${real.compiled.length} compiled, ${real.assets.length} asset(s)`)
      say('real: the stubs are in it, which the carried guard exempted wholesale', real.assets.some((r) => r.startsWith('stubs/')), real.assets.slice(0, 3).join(','))
      say('real: the tests are in it, which the carried guard exempted too', real.compiled.some((r) => r.startsWith('tests/')), String(real.compiled.length))
      say('real: outDir resolves to build', real.outDir === 'build', String(real.outDir))
      const rls = real.read('stubs/migrations/enable_rls_backoffice_isolation.stub')
      say('real: the stub ISO-10 names by line carries no schema literal', scanText(rls).length === 0, JSON.stringify(scanText(rls)))
      // RE-POINTED ON 2026-11-06, and the reason is the point. This case asserted that the stub
      // names `DEFAULT_BACKOFFICE_RLS_GUC`, which `783abe0` deliberately removed when it made the
      // stub DELEGATE to the renderer instead of carrying its own `const GUC`, a hand-written
      // `TABLES` array and its own `CREATE POLICY` text. So the gate asserted the presence of the
      // very literal `rls_catalog_declaration.spec.ts` asserts the absence of: two witnesses over
      // one file, contradicting each other, with the run that would have said so not in the
      // cadence anybody reads. The intent here was never the const, it was that the stub does not
      // carry a SECOND answer to where the setting name comes from, and the delegation is what
      // carries that now, so the delegation is what this asserts.
      say(
        'real: and reads its setting from ISO-09 record, by delegating to the renderer',
        rls.includes('renderRegisteredRelationPolicies()') && !rls.includes('const GUC'),
        'the stub calls the renderer and names no setting of its own'
      )
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  console.log(`check-no-hardcoded-backoffice --self-test: ${cases} case(s), ${failures.length} failure(s)`)
  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL ${f}`)
    process.exit(1)
  }
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard in this repository guarded this way is a silent no-op, and finding 1 of
// `WAVE-2-2026-10-31-the-carry.md` is the measurement: 33 of them printed nothing and exited 0.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main(process.argv.slice(2))
}
// @sol-invariant-end ISO-12
