# Lens 3, closing round over `f19aa7f`: the three gates this pass added or changed

Worktree `C:\lasagna-round\lens3`, detached at `e520c5a`, `node` v24.15.0 from
`C:\Users\abdou\.nvm\versions\node\v24.15.0`. Baseline re-read at the end of the run:
`sol test harness: 617 tests, 612 passed, 5 failed`, the five being
`isolation_provider_wiring.spec.ts`'s declared debt by name. **No sixth name appeared on any of the
three full runs I made**, including the two I made with a plant in the tree, so the floor behaved as
the oracle the briefing says it now is.

Every plant was restored with `git checkout --` or `rm`, and the restore was verified with
`git status --short --untracked-files=all` (empty), by re-running each gate to exit 0, by
`node scripts/check.mjs` (`OK, 26 guardas, 1 roja por deuda declarada`, exit 0), and by re-reading
the harness line above. **I state that I did this.** No file in the tree differs from `e520c5a`.

Subjects covered: `scripts/check-sql-placeholders.mjs`, `scripts/check-rls-probe-choke.mjs`'s
`skippable` rule, `scripts/check-config-has-reader.mjs`'s per-object reader, and
`scripts/check-departed-relations.mjs`'s case fold. I ranged beyond that into
`packages/sol/src/boot/isolation_wiring.ts`'s phase split, `scripts/guards.register.mjs`'s
stamp-and-floor rows, and a package-wide sweep for a live `$n` and a live placeholder/bindings
mismatch (both came back zero, which is reported under retractions because it is what makes every
finding below non-blocking).

**Headline: no finding here is blocking.** I swept the whole package for the defect each gate exists
to refuse and found none surviving, so the four values really are fixed and nothing else carries one.
What I did find is that each of the three gates can be walked around by a shape a maintainer would
plausibly write, and in the choke gate's case the walk-around is the exact plant the pass was written
to close.

---

## 1. FINDINGS

### Finding 1. Rules 8 and 9 of `check-rls-probe-choke.mjs` pin no host, so SCP-04's and SCP-05's per-statement installs can move into `ready()`, after the HTTP server is listening, with the gate green

**Route.** The pass split this gate's subject across two lifecycle phases: `HOST_METHOD` moved to
`'ready'` and the choke moved with it, while `installStatementGate(drivers)` and
`registerRelationScopeHooksFromRegistry()` stayed in `boot()`. Read `judge` at
`scripts/check-rls-probe-choke.mjs:704` (rule 2's host pin) against rule 8 at `:762-800` and rule 9
at `:806-840`: **rule 2 is the only rule that compares `call.host`**. Rules 8 and 9 check arity,
`nesting` and `skippable` and nothing else. They cannot check the host, because the calls they judge
live in `boot` while `HOST_METHOD` now says `ready`, so the host-blindness that was harmless while
all three calls sat in one method became load-bearing the moment this pass moved one of them.

So a maintainer who tidies by following this pass's own move, and puts the rest of the isolation
wiring in the phase the choke now runs in, gets a green gate and installs SCP-04's statement-time
compare and SCP-05's authority check **after `app.start`'s callback has started the HTTP server
listening**. That is the same window the pass declares and accepts for ISO-05 and ISO-06 at
`packages/sol/src/boot/isolation_wiring.ts:317-324`, with one difference that matters: ISO-06's
refusal takes the process down, so an operator meets it, while a per-statement gate that is not yet
installed refuses nothing and serves the request unchecked.

**File and line.** `scripts/check-rls-probe-choke.mjs:762` (rule 8) and `:806` (rule 9); the calls at
`packages/sol/src/boot/isolation_wiring.ts:169-170`.

**Reproduced.** I moved both calls from `boot()` into `ready()`, immediately above
`assertSolChainModelsRegistered()`, taking `drivers` from the `const drivers = await
ctx.app.container.make(IsolationDriverRegistry)` that `ready` already has.

```
node scripts/check-rls-probe-choke.mjs
  ... 1 call(s) of assertIsolationPreconditions over 386 module(s), 19 entry barrel(s) ...
  check-rls-probe-choke: ISO-06's choke holds over 1 package(s)
  exit=0
node scripts/check-rls-probe-choke.mjs --self-test
  check-rls-probe-choke --self-test: 90 case(s), 0 failure(s)
cd packages/sol && npm test 2>&1 | grep -E "sol test harness|sol failing test"
  sol test harness: 617 tests, 612 passed, 5 failed.      (the same five names)
```

Nothing in the cadence pins the phase of the per-statement install.

**NON-BLOCKING**, by the round's definition: the installs are in `boot` today, so no host is
currently harmed. It is the highest-severity item in this report because the control it fails to pin
is the only thing in the package that watches a relation read, a mass write or a pivot insert, and
because rules 8 and 9 exist specifically to stop that control being lost.

### Finding 2. `skippable` reads only the innermost function, so one early `return` plus a one-line helper restores finding 13's plant exactly

**Route.** `skippableBy` at `scripts/check-rls-probe-choke.mjs:283-304` takes
`chain.find(p => isMethodDeclaration(p) || isFunctionDeclaration(p) || isFunctionExpression(p) ||
isArrowFunction(p))`, that is the **innermost** enclosing function, and walks only that function's own
top-level statements. Its docblock claims the rule is "deliberately coarse: ANY preceding top-level
statement that can return or throw makes the call conditionally reachable". It is coarse about the
inner function and blind about every function above it.

Combined with finding 1 (rules 8 and 9 do not pin the host), the extraction a maintainer reaches for
first defeats it:

```ts
// in boot()
if (config.isolation?.driver === 'sqlite-memory') return
installPerStatementControls(drivers)
...
function installPerStatementControls(drivers: IsolationDriverRegistry): void {
  installStatementGate(drivers)
  registerRelationScopeHooksFromRegistry()
}
```

The two calls are now the first statements of a function with nothing above them, so `skippable` is
`null`; `nesting` is `null`; the arity is right; the host is unchecked. On a chosen driver neither
control is installed at all, which is finding 13 of the round of 2026-11-06 word for word.

**File and line.** `scripts/check-rls-probe-choke.mjs:283-304`.

**Reproduced.** Exactly the plant above, in `packages/sol/src/boot/isolation_wiring.ts`:

```
node scripts/check-rls-probe-choke.mjs
  check-rls-probe-choke: ISO-06's choke holds over 1 package(s)       exit=0
node scripts/check-rls-probe-choke.mjs --self-test
  check-rls-probe-choke --self-test: 90 case(s), 0 failure(s)
cd packages/sol && npm test 2>&1 | grep -E "sol test harness|sol failing test"
  sol test harness: 617 tests, 612 passed, 5 failed.      (the same five names)
```

A note on the witness rather than the fix: the gate's self-test plants the early return and the
early throw **only against rule 9** (`gate-skipped-by-return`, `gate-skipped-by-throw` at
`:1250-1269`). Neutering `skippableBy` to `return null` produces exactly four failures, all of them
rule 9's. Rules 2 and 8 inherit the rule with no plant of their own, so if `skippable` were ever
narrowed to rule 9's shape nothing would notice for the other two.

**NON-BLOCKING** on the same footing as finding 1.

### Finding 3. `nesting` has no entry for a labelled statement, so a labelled `break` is a conditional neither `nesting` nor `skippable` sees, in one statement and with no helper

**Route.** The `nesting` reader at `scripts/check-rls-probe-choke.mjs:325-340` enumerates `if`,
ternary, `&&`/`||`/`??`, the five loops, `try`/`catch` and `switch`. A `LabeledStatement` and a plain
`Block` are in neither that list nor `skippable`'s, and `skippable` stops at the statement that
*holds* the call, which for a labelled block is the label itself. So:

```ts
perStatement: {
  if (config.isolation?.driver === 'sqlite-memory') break perStatement
  installStatementGate(drivers)
  registerRelationScopeHooksFromRegistry()
}
```

is a conditional install, in the right method, with no helper and no `return`, and it reads as
unconditional, singular and top-level.

**File and line.** `scripts/check-rls-probe-choke.mjs:325-340`.

**Reproduced.** Planted verbatim in `boot()`:

```
node scripts/check-rls-probe-choke.mjs
  check-rls-probe-choke: ISO-06's choke holds over 1 package(s)       exit=0
```

**NON-BLOCKING.** I report it separately from finding 2 because it is a different reader and a
different repair, and because it is the only one of the three that needs no second function. I will
say plainly that a labelled `break` is a less likely spelling than an extracted helper.

### Finding 4. `check-sql-placeholders.mjs` rule 1 is case-sensitive while PostgreSQL and knex are not, and this package already ships four lowercase SQL statements, one of them the one platform-claim set site

**Route.** `SQL_KEYWORDS` at `scripts/check-sql-placeholders.mjs:78-79` carries no `i` flag, and
`looksLikeSql` is the only thing that admits a literal into rule 1's subject. A statement written in
lower case is not SQL to this gate and its `$n` is never examined. The same commit fixed exactly this
class in `check-departed-relations.mjs` ("PostgreSQL folds an unquoted identifier", finding 18) and
did not apply it to the gate it was writing in the same change. The docblock's "WHAT IT DOES NOT
REACH" names an object literal in another module and a concatenation; it does not name case.

The population is not hypothetical. Scanning every literal with a case-insensitive copy of the gate's
own regex, four shipped statements are SQL that rule 1 cannot see:

| file and line | statement |
| --- | --- |
| `packages/sol/src/isolation/unpublished/row_scope_guc.ts:76` | `'select set_config(?, ?, true)'`, ISO-13's tenant GUC setter, two bound parameters |
| `packages/sol/src/isolation/unpublished/platform_transaction.ts:228` | `` `select pg_catalog.set_config('${PLATFORM_CLAIM}', ` `` plus `` `? \|\| ...` ``, SCP-05's one set site, one bound parameter |
| `packages/sol/src/isolation/unpublished/platform_transaction.ts:196` | `` `select ${qualifiedCentral('sol_platform_session_assert')}()` `` |
| `packages/sol/src/isolation/unpublished/derive_connection_ceiling.ts:261` | `` `select current_setting('max_connections') ...` `` |

Two of those four are on the platform-session mint path, and `setPlatformClaim` is the one place in
the package that presents the claim. Written `$1` instead of `?`, it would fail every
`runAsPlatform` call with `Expected 0 bindings, saw 1` and this gate would say the package was clean.

**File and line.** `scripts/check-sql-placeholders.mjs:78-79` and `:126-128`.

**Reproduced,** as an A/B on one statement with nothing but its case changed, in
`packages/sol/src/isolation/unpublished/derive_protected_relations.ts:323`:

```
# upper case
.rawQuery(`SELECT name FROM "${schema}".adonis_schema WHERE id = $1`, [tag])
  packages/sol: 138 SQL literal(s) across 399 file(s) walked
  VIOLATION  rule 1: ...:323 is a SQL statement carrying $1. ...
  check-sql-placeholders: 2 violation(s)     exit=1

# the same statement, lower case
.rawQuery(`select name from "${schema}".adonis_schema where id = $1`, [tag])
  packages/sol: 137 SQL literal(s) across 399 file(s) walked
  (rule 1 silent; only rule 2 fires, and only because the bindings arity disagrees)
```

Note the subject count falling from 138 to 137: `SQL_FLOOR` is 120, so eighteen more literals can
leave rule 1's subject this way before the floor notices.

**NON-BLOCKING:** I swept every string and template literal in `src` and `stubs` with dollar-quoted
bodies stripped and found **zero** `$n` outside one, so nothing is currently wrong behind this.

### Finding 5. Rule 2 never looks at a one-argument `raw`/`rawQuery`, so the error in the gate's own docblock is the one shape it cannot report, and with finding 4 both rules go green on a live `$1`

**Route.** `bindingCallsOf` requires `node.arguments.length >= 2` at
`scripts/check-sql-placeholders.mjs:219`. A statement carrying `?` handed to `rawQuery` with the
bindings argument forgotten is therefore unchecked, and that is precisely
`Expected 1 bindings, saw 0`, the string the docblock quotes as the reason the gate exists. There are
**38 one-argument `raw`/`rawQuery` call sites in shipped code**, so the shape is this package's
ordinary spelling rather than an exotic one.

**File and line.** `scripts/check-sql-placeholders.mjs:214-234`.

**Reproduced,** twice, at the same site as finding 4.

```
# uppercase, a ? placeholder, no bindings argument
.rawQuery(`SELECT name FROM "${schema}".adonis_schema WHERE id = ?`)
  packages/sol: 138 SQL literal(s) across 399 file(s) walked
  check-sql-placeholders: every SQL statement uses placeholders knex substitutes     exit=0

# lowercase, a $1 placeholder, no bindings argument: BOTH rules blind at once
.rawQuery(`select name from "${schema}".adonis_schema where id = $1`)
  packages/sol: 137 SQL literal(s) across 399 file(s) walked
  check-sql-placeholders: every SQL statement uses placeholders knex substitutes     exit=0
node scripts/check-sql-placeholders.mjs --self-test
  check-sql-placeholders --self-test: 36 case(s), 0 failure(s)
```

The second of those is the whole defect the gate was written for, in shipped code, on the path
ISO-05's derivation reads, with the gate and its own self-test both green.

**NON-BLOCKING.** I resolved every `raw`/`rawQuery` call in the package, following module-level
`const` identifiers and `+` concatenations, and compared each statement's `?` count against its
bindings arity counting a missing argument as zero: **no live mismatch**. The seven calls my
resolver could not reach are the two `liveDesignatedRolesSql(...)` calls, the `set transaction`
ternary, and four stub loops over a rendered `statement`; I read each of those statements and none
carries a placeholder.

### Finding 6. A `?` inside a template hole counts as a placeholder, so `?.`, `??` and a ternary in an interpolation can make rule 2 agree on a count that is wrong in both directions

**Route.** `sqlLiteralsOf` and `bindingCallsOf` both count placeholders over `node.getText(sf)`,
"the whole span, holes included" (`:154`), and `placeholderCount` is a regex over that text. A hole's
JavaScript is therefore counted as SQL. `${opts?.schema}`, `${s ?? 'public'}` and `${f ? 1 : 2}` each
contribute one phantom placeholder. The masking direction:

```ts
await client.rawQuery(`SELECT a FROM ${opts?.schema}.t WHERE id = ?`, [a, b])
```

has one real placeholder and two bindings, which knex refuses, and the gate reads two and two and
says nothing. The other direction is a false red on correct code.

**File and line.** `scripts/check-sql-placeholders.mjs:131-135` and `:154-163`.

**Reproduced** against the gate's own `judge`, with `?.`, `??` and a ternary, all three GREEN over a
real mismatch; the full probe is at
`C:\Users\abdou\AppData\Local\Temp\claude\c--LASAGNA\9bdc968f-f3c2-4776-8225-51642a42f019\scratchpad\probe\sql1.mjs`.

**NON-BLOCKING,** and the weakest item here: I scanned every template span of every SQL literal in
the subject and **no hole in the package contains a `?` today**.

### Finding 7. `check-config-has-reader.mjs`'s surviving whole-string-literal rule leaves a 766-name collision surface, and a block named `audit`, `quota`, `redis`, `database`, `schema`, `session`, `timeout`, `limits` or `connection` passes unread

**Route.** The pass narrowed the reader in two ways and kept a third: at `:187-201` **any** string
literal whose text matches `^[A-Za-z_$][A-Za-z0-9_$]*$` still counts as a read of a block of that
name, anywhere in the package, tied to nothing. The docblock justifies it by the two `acknowledge*`
blocks reached as `config[finding.flag]`, which is a real need, and I confirmed those two are the
only blocks that depend on it. The price is that the gate's read universe is **787 names**, of which
**766 come from the string rule**, so a block is "read" whenever its name is any identifier-shaped
string in the package.

Of fifty plausible top-level config block names I tested, twenty collide: `audit`, `middleware`,
`logger`, `database`, `schema`, `redis`, `warn`, `tenant`, `central`, `backoffice`, `testing`,
`migrations`, `session`, `retry`, `timeout`, `limits`, `vector`, `connection`, `name`, `schedule`,
and separately `diagnostics` and `quota`. These are the names a config block is most likely to carry.

**File and line.** `scripts/check-config-has-reader.mjs:187-201`.

**Reproduced,** as an A/B with a control, by renaming one published block in its declaration only so
that its real reader stops matching it:

```
# packages/sol/src/types/config.ts:706,  doctor?: {  ->  retentionPolicy?: {
#   (measured absent from the 787-name read universe)
node scripts/check-config-has-reader.mjs
  VIOLATION  MultitenancyConfig.retentionPolicy is published and nothing in this package reads it...
  check-config-has-reader: 1 violation(s)      exit=1

# the identical edit, naming a block `audit` instead
node scripts/check-config-has-reader.mjs
  packages/sol: 36 top-level config block(s), 365 reader file(s) walked, 3 declared with no reader
  check-config-has-reader: every published config block is read, or says why not     exit=0
```

Same block, same absence of a reader, opposite verdict, on the name alone. This is the pass's own
`label` plant with a name a real author would choose.

**NON-BLOCKING.** I measured which rule makes each of the 36 blocks read: 32 by a config-tied
property access or destructuring, 2 by the string rule and those are the intended `acknowledge*`
pair, and 3 by nothing at all, which are exactly the three rows of
`packages/sol/config-readers.ledger.json`. The gate's current verdict is honest.

### Finding 8. The "validating a block is not reading it" half of that gate is a hand-written path list, and a fifth bounds module silently becomes a reader

**Route.** `NOT_READERS` at `scripts/check-config-has-reader.mjs:83-89` lists `src/types/`,
`config_defaults.ts`, `assert_config_bounds.ts`, `numeric_config_fields.ts` and
`secret_config_fields.ts`. Nothing derives that list or holds it against the set of modules that
validate configuration, so the sharpening the docblock is proudest of rests on five strings somebody
typed. A bounds row for a top-level block is written `path: 'schemaCacheTtl'`
(`packages/sol/src/boot/numeric_config_fields.ts:103`), that is the bare block name as a whole string
literal, so the moment such a row lives in a module not on the list the block is "read". I measured
that the excluded modules would contribute **eight** subject names if counted, one of which,
`schemaCacheTtl`, is a genuinely unread block that is in the ledger only because its bounds module
happens to be excluded.

**File and line.** `scripts/check-config-has-reader.mjs:83-89`.

**Reproduced.** The `retentionPolicy` rename above, which is red on its own, plus one new file in the
established shape:

```ts
// packages/sol/src/boot/retention_config_fields.ts
export const RETENTION_CONFIG_FIELDS = [{ path: 'retentionPolicy', enforce: false }]
```

```
node scripts/check-config-has-reader.mjs
  packages/sol: 36 top-level config block(s), 366 reader file(s) walked, 3 declared with no reader
  check-config-has-reader: every published config block is read, or says why not     exit=0
```

A file that does nothing but declare a bound turned a reported block into an unreported one. That is
the gate's own stated failure mode, the one it describes finding on the pre-repair tree with
`impersonation`, restored by adding a module.

**NON-BLOCKING.**

### Finding 9. `check-departed-relations.mjs` never examines a string literal inside a `${...}` hole, and `${qualify('relation')}` is this package's own idiom for a qualified name in SQL

**Route.** `stringLiteralsOf` at `scripts/check-departed-relations.mjs:135-178` skips a template hole
by brace depth and appends a `\u0000` boundary, so the hole's own contents are never scanned. Its
docblock describes the boundary effect; the "WHAT IT STILL CANNOT SEE" paragraph names only
concatenation. So the hole is an undeclared blind spot, and it is one the package's own spelling walks
straight into: `packages/sol/src/isolation/unpublished/platform_transaction.ts:196` writes a
qualified name in SQL as `` `select ${qualifiedCentral('sol_platform_session_assert')}()` ``. The same
spelling with a departed relation is invisible to the one gate that exists to refuse it.

**File and line.** `scripts/check-departed-relations.mjs:135-178`.

**Reproduced** against the gate's own `hitsIn` with the real departed set derived from
`CARRY-MANIFEST.md`:

```
HIT   control: a bare literal                              'tenant_plans'
HIT   control: schema-qualified in a template              `ALTER TABLE ${schema}.tenant_plans ...`
HIT   control: upper case (the fix of this pass)           `... ${schema}.TENANT_PLANS ...`
MISS  a literal default inside a hole                      `... ${schema}.${name ?? 'tenant_plans'} ...`
MISS  a literal in a call inside a hole                    `... ${qualify('tenant_plans')} ...`
MISS  a nested template inside a hole                      `... ${`${schema}.tenant_plans`} ...`
```

**NON-BLOCKING.** I walked all **1305** template spans in the gate's own subject files with an AST
reader and found **no departed relation name inside a hole today**. I did not report the declared
billing and SSO blind spot, and I confirmed the derivation itself is complete: all eight `departs`
rows naming a migration stub are `create_<relation>_table.stub`, so none is lost to that pattern.

### Finding 10. The one new gate's self-test prints a hardcoded case count, so deleting cases from it is invisible to every reader and to the register

**Route.** `scripts/check-sql-placeholders.mjs:429` prints
``` `check-sql-placeholders --self-test: 36 case(s), ${failures} failure(s)` ```. The 36 is a string
literal and not a count, unlike its two siblings in this pass, which both print `${cases}`
(`check-rls-probe-choke.mjs:1428`, `check-config-has-reader.mjs:464`). And the register row for this
guard (`scripts/guards.register.mjs:156-158`) declares `selfTest: true` with no `stamp` and no
`floor`, so the only row in the whole register whose case count is held against a floor is
`check-api-report.mjs` at 198. There is therefore nothing anywhere that can tell that this suite
shrank, which is the shape `CLAUDE.md` states as "an exit code is not a suite, and a floor is what
makes the difference visible", in the one gate of this pass whose first recorded mistake was a
fabricated number in its own docblock.

**File and line.** `scripts/check-sql-placeholders.mjs:429`.

**Reproduced.** I deleted three cases (`'sql: a SELECT is SQL'`, `'count: none'`,
`'count: three placeholders'`) and re-ran:

```
check-sql-placeholders --self-test: 36 case(s), 0 failure(s)
selftest exit=0
```

**NON-BLOCKING.** A smaller note on the same gate, measured and not worth its own finding: a
violation inside a `.stub` is reported at the wrong line, because TypeScript's error recovery over the
stub's escaped backticks moves the node start. A planted `$1` in the `DROP TABLE` statement at
`packages/sol/stubs/migrations/create_platform_plane_functions.stub:140` was reported as `:119`. The
refusal fires, which is what matters, and it sends a reader 21 lines away.

---

## 2. ARGUMENTS I RETRACTED

1. **"A live `$n` survives somewhere the gate cannot see."** This was the one thing that would have
   made findings 4, 5 and 6 blocking, and it is false. I scanned every string literal, no-substitution
   template and template expression in `src` and `stubs`, stripped dollar-quoted bodies with the
   gate's own `stripDollarQuoted`, and matched `/\$[1-9][0-9]*/` regardless of `looksLikeSql`. The
   answer is **zero**. The four values are genuinely fixed.

2. **"A live placeholder/bindings mismatch survives in a call rule 2 cannot resolve."** Also false. I
   resolved every `raw`/`rawQuery` call in the subject, following module-level `const` identifiers and
   `+` concatenations that rule 2 does not follow, and counted a missing bindings argument as zero
   rather than skipping it. Zero mismatches. The seven unresolved calls are two
   `liveDesignatedRolesSql(...)`, one `set transaction` ternary and four stub loops over a rendered
   `statement`; I read all of those statements and none carries a placeholder. I had specifically
   expected `rls_boot_probe.ts:745`, a one-argument `rawQuery(HELD_ROLES_SQL)`, to be a live
   `Expected N bindings, saw 0`, and it is not.

3. **"Concatenation is why `setPlatformClaim` is outside rule 1."** Wrong, and I had it backwards for
   a while. Rule 1 visits each literal of a concatenation independently, so both halves of a `+`
   statement are scanned for `$n`; concatenation is a **rule 2** limitation only, which the docblock
   declares. The reason `setPlatformClaim` is invisible to rule 1 is case alone, which is finding 4.
   `liveDesignatedRolesSql` is the control: it is concatenated, its halves are upper case, and rule 1
   does see them.

4. **My first config-gate plant proved nothing, and my control is what told me.** I renamed
   `doctor` to `audit`, watched the gate stay green, and was about to write it up. The control,
   renaming to `diagnostics`, **also** stayed green, so the experiment distinguished nothing. The
   cause was that I had guessed `diagnostics` as a non-colliding name and it is in fact a bare string
   literal in `src/boot/diagnostics_wiring.ts`. I then enumerated the gate's whole 787-name read
   universe, picked `retentionPolicy` because it is measurably absent from it, and re-ran the A/B.
   This is the trap the pass itself records as "the first attempt at the config-reader plant went red
   for the WRONG reason", hit from the other side: a plant that goes GREEN for the wrong reason.

5. **"`check-config-has-reader.mjs` is currently green over an unread published block."** False, and
   this is the measurement I most expected to produce a blocking finding. I recomputed the readers
   with the string-literal rule switched off and compared: 32 of the 36 blocks are read by a
   config-tied property access, element access or destructuring; exactly 2 depend on the string rule
   and they are the `acknowledgeNoBackofficeBackstop` and `acknowledgeServingRoleOwnsAuditChain` pair
   the docblock names and justifies; and the 3 read by nothing are precisely the three ledger rows.
   The collision surface is latent, not realised.

6. **"`NOT_READERS` is no longer load-bearing, since the dotted-prefix rule is gone."** I argued this
   from the fact that a bounds row reads `path: 'onboarding.wizardTtl'`, which the new reader does not
   split. Then I measured it, and the excluded modules would still contribute eight subject names,
   including `schemaCacheTtl` whose bounds row is the bare `path: 'schemaCacheTtl'`. So finding 8
   stands and my reason for dropping it was wrong.

7. **"`check-sql-placeholders.mjs`'s keyword list is missing families a `$n` would hide in."** I
   tested `TRUNCATE`, `COMMENT ON`, `SET ROLE`, `ALTER POLICY`, `CREATE TRIGGER`,
   `CREATE OR REPLACE FUNCTION` and `CREATE VIEW`, and all but the last are invisible to
   `looksLikeSql`. I dropped it as a finding because PostgreSQL does not accept a bound parameter in
   any of those positions, so I could not construct a statement a real author would parameterise
   there. The keyword list also gates rule 1 only: `bindingCallsOf` never calls `looksLikeSql`, so
   rule 2 covers a `?`/bindings mismatch in any statement regardless of its keywords. The
   case-insensitivity in finding 4 is the version of this argument that survives, because it covers
   every keyword at once and because the package already writes four statements that way.

8. **"`SQL_FLOOR = 120` against a reading of 138 is the hole."** Dropped as a finding of its own. The
   floor does what it claims, which is to refuse a subject that collapsed: I confirmed an empty
   subject and a broken reader both go red. What I could not construct is a reader break that costs
   between 1 and 18 literals other than the gradual one finding 4 describes, so the eighteen-literal
   slack is reported inside that finding rather than as a separate claim.

9. **"The SQL gate's file list misses somewhere SQL lives."** False. Everything but `bin/test.ts` is
   under `src/`, `configure.ts` is at `src/configure.ts` rather than at the package root as it was in
   the frozen monorepo, and `package.json`'s `files` ships only `build` and `stubs`, both of which the
   walk covers. I also confirmed the stub half genuinely bites, by planting a `$1` in
   `create_platform_plane_functions.stub` and watching rule 1 fire.

10. **"The departed gate's derivation loses departing rows whose stub is not `create_X_table.stub`."**
    False: all eight `departs` rows that name a migration stub are that shape, so the derivation is
    complete over the manifest and `DEPARTED_FLOOR = 8` is the whole set.

11. **"The departed gate's new `i` flag introduces a false positive on a quoted `"TENANT_PLANS"`,
    which is a different relation to PostgreSQL."** True in principle and dropped: it errs toward
    reporting, which is the safe direction for this gate, and no such occurrence exists.

12. **"One of these self-tests runs on import, or reads an exit code as a suite."** False for all
    three. Each is behind `import.meta.main`, and importing all three from my probe scripts printed
    nothing at all, which also satisfies `check-evidence-corpus.mjs` rule 11's silence requirement.

13. **"A rule body can be deleted without its own self-test noticing."** False for all three, and I
    tested it rather than reading it:
    - `skippableBy` neutered to `return null`: `90 case(s), 4 failure(s)`, exit 1.
    - the SQL gate's rule 1 push neutered: `36 case(s), 2 failure(s)`, exit 1.
    - the config gate's `isConfigRoot` regressed to accept any identifier, which is the pre-`f19aa7f`
      behaviour: `26 case(s), 1 failure(s)`, exit 1, naming `const a = opts.label`.

14. **"The real package is mentioned rather than judged."** False for all three, and each proved it
    under one of my plants. The SQL gate's `real: it is clean` case went red on the lowercase plant.
    The config gate's `real: every published config block is read, or declared` case went red on the
    `retentionPolicy` plant. The choke gate judges `packages/sol` as its last five cases and reports
    the call, barrel, seam and catalogue counts.

---

## 3. WHAT I COULD NOT REACH

- **No database.** I never saw knex actually throw `Expected N bindings, saw 0` on any planted
  statement, so every claim about what the engine or knex would do with a lowercase `$1`, with a
  one-argument `rawQuery`, or with `:name` against an array rests on the pass's own reading of
  `replaceRawArrBindings` and not on my own observation.
- **No second process, so I could not measure the listen-to-`ready` window.** Finding 1 says the
  per-statement installs can legally move to the far side of the HTTP listen; I could not boot a host,
  serve a request in that window and watch a statement reach the engine with no SCP-04 compare. That
  measurement is what would turn finding 1 from non-blocking into something else, in either direction.
- **`app.booted` ordering.** My first idea for finding 2 was to wrap the installs in the
  `void ctx.app.booted(async () => ...)` idiom the file already uses twice, which also defeats
  `skippable`. I used the extracted helper instead because I could not establish from a static read
  whether a `booted` callback lands before or after the listen, and asserting it without measuring is
  the habit this round exists to break.
- **More time on rule 2's resolution boundary.** I did not test a shadowed `const`, where a
  module-level statement and a function-local one of the same name disagree about the placeholder
  count, nor a statement imported from a sibling module, nor a `knex.raw` called as a bare imported
  function rather than a property access, which `bindingCallsOf` requires. The bare-function shape is
  green and I left it out because nothing in this package imports `raw` that way today.
- **The harness instrument.** `tests/helpers/runner_logic.ts` is the round's secondary subject and I
  used it as an oracle rather than attacking it: I read five names on every one of my three full runs
  and never a sixth. I did not test whether the tally line and the names can disagree, which the
  briefing asks for and which I assume is another lens's.
- **I ran no mutant campaign,** per the briefing, and I never piped a gate through `head` or `tail`.
