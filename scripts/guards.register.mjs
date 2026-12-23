/**
 * The guard register: the data half of `check.mjs`.
 *
 * It is a separate module for a measured reason. `check.mjs`'s first self-test asserted its
 * exported functions and never spawned the script, so both of its non-zero exits could be deleted
 * with every case still green, which is verbatim the defect wave 0's closing round removed from
 * `check-api-entry-coverage.mjs` and `check-api-report.mjs` and which reappeared in the one file
 * that runs them. A self-test that spawns needs a register it can patch, and a register in the same
 * file as the runner cannot be patched without rewriting the runner.
 */

/** Runs in the per-item line and must pass. */
export const ACTIVE = 'active'

/** Runs too, and is named here because `20-execution.md` section 5 also runs it per wave. */
export const CADENCE = 'cadence'

/** Present, and RED today because its subject does not exist yet. Run, and pinned red. */
export const AWAITING_SUBJECT = 'awaiting-subject'

/** Not a guard. */
export const TOOL = 'tool'

/** Not here. The wave that brings its subject brings it back. */
export const AWAITED = 'awaited'

export const STATES = [ACTIVE, CADENCE, AWAITING_SUBJECT, TOOL, AWAITED]

/** A satellite carried in wave 11, with the guards that travel with it. */
const carried = (wave, subject, files) =>
  files.map((file) => ({ file, state: AWAITED, wave, why: subject }))

export const REGISTER = [
  // Running in the per-item line. `selfTest` is whether the guard ships its own `--self-test`, and
  // a `false` carries the wave that writes one: a guard nobody has watched fail is not a guard, and
  // the register is where that debt is visible rather than assumed.
  {
    file: 'check-lockfile-workspaces.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: 2,
    why: 'carried from the frozen root with no self-test; wave 2 writes one with the lockfile cases it needs',
  },
  { file: 'check-api-entry-coverage.mjs', state: ACTIVE, selfTest: true },
  {
    file: 'check-acknowledgement-derivation.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    why:
      "HLT-04's scan, and the one thing it holds is the one thing its `Record` cannot. " +
      '`ACKNOWLEDGEMENT_LINE` is total over `AnyAcknowledgementFlag`, so a flag added to either ' +
      'config level is a compile error until somebody writes what it waives, and this gate does not ' +
      'duplicate that, which is the redundant device this bundle punishes. What the compiler cannot ' +
      'see is the DERIVATION being replaced: both halves of that union are ' +
      '`Extract<keyof ..., `acknowledge${string}`>`, and rewriting either as a literal union of the ' +
      'names that exist today typechecks cleanly, keeps every current row, and silently stops ' +
      'covering the next flag, which is exactly the hand-written list HLT-04 exists to replace. ' +
      '**AND THAT IS THE STATE THE INVARIANT FOUND, not a hypothetical**: `AcknowledgementFlag` read ' +
      '`keyof MultitenancyConfig` only, so the three flags in the `isolation` block were outside the ' +
      'one type that ties a flag name to the config, and `types/isolation_config.ts` says so about ' +
      'itself, that nothing "ties the name to the field the way `keyof` ties the four top-level ' +
      'ones". Three of seven waivers a host can set were uncovered, for a reason that had nothing to ' +
      'do with the guarantees: `11-config-boot.md` adjudicated their PLACEMENT against a top-level ' +
      'field budget. So the rules are that both derivations are an `Extract<keyof ...>` over a ' +
      'template literal, that the union names both levels, and that the declared fields and the ' +
      'table bind in BOTH directions, since a row naming a field no interface declares explains a ' +
      'waiver no host can set. It re-derives the fields from the SOURCE text rather than from the ' +
      'types, so it still answers on a tree that does not typecheck. Anti-inert in two halves, an ' +
      'empty field set and a renamed table, and comments are blanked so a commented-out flag is not ' +
      'a declaration. 13 self-test cases, 7 declared flags over two levels, and mutant 3 of ' +
      '`_evidence/round-2026-12-04/kill-hlt04-mutants.mjs` is planted against THIS gate rather than ' +
      'the suite, because dropping a union member is a type error and `tsx` does not check types',
  },
  {
    file: 'check-tick-fanout-derived.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    why:
      "BGD-03's scan, and the invariant's named subject DOES NOT EXIST, which is the measurement " +
      'this gate rests on. It asked that the scheduler fan-out be bounded by a number computed from ' +
      'the connection ceiling "not configured independently", and measured on 2026-12-05 there is no ' +
      'such number and no such connection: `TenantSchedule` declares nine fields and not one is a ' +
      'width, and `runTick` fans out through `repo.each`, awaiting each callback, so its width is ONE ' +
      'while each iteration only `queue.dispatch`es. The per-tenant connection belongs to whichever ' +
      "worker claims the job, under the host's own `queue:work` concurrency, which is not sol's " +
      'number to derive. So rules 1 and 2 hold the ABSENCE, a width on the schedule type over seven ' +
      'spellings and a connection-opening call inside the tick, and rule 4 holds the derivation that ' +
      'does exist for the paths that open connections, the clamp reaching the ceiling through ' +
      '`connectionCeiling()` rather than off `maxTenantConnectionsHardCeiling`. **RULE 3 EXISTS ' +
      'BECAUSE A COMMENT WAS FALSE**: the semaphore claimed the bulk paths\' combined connections can ' +
      'never exceed the budget "even when a caller fans work out without its own clamp", and there ' +
      'are three CONSUMPTION SHAPES over four call sites, only one of them the process-wide bound. ' +
      'The migration runner takes a permit, the warm pool reads the number as a local ' +
      '`mapWithConcurrency` width and takes none, and two commands clamp an operator flag whose ' +
      'units take permits anyway. So every call site is a declared row carrying its shape, in both ' +
      'directions. **AND THAT RULE WAS INERT ON ITS FIRST RUN, which its own campaign found**: ' +
      "mutant 6 of `_evidence/round-2026-12-04/kill-bgd03-bgd04-mutants.mjs` adds a fifth consumer " +
      'in a NEW module and SURVIVED, because the real corpus was a list of seven named files and the ' +
      'gate never opened it, while the self-test case for exactly that violation passed the whole ' +
      'time, since a self-test hands `validate` whatever corpus it likes. The corpus is the whole of ' +
      '`packages/sol/src` now and two cases assert the SUBJECT rather than a violation. What it ' +
      'cannot do: tell whether two permit-less fan-outs actually overlap at runtime, which is a fact ' +
      'about call sites and is why the module states it in prose instead of claiming it away. 24 ' +
      'self-test cases',
  },
  {
    file: 'check-queue-stays-lazy.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    why:
      "BGD-04's direct assertion, which exists because the spec that block named does not. BGD-04 is " +
      'one of the three DEFERRALS and so is not guard debt, but its mechanism said ' +
      '`jobs_lazy_import_queue.spec.ts` "stays as the direct assertion" and **there is no such file ' +
      'anywhere in this tree and it was never carried**, which is the second phantom spec of wave 9 ' +
      "after HLT-01's. A deferral may defer a mechanism; it cannot defer to a witness that does not " +
      'exist. The statement itself is TRUE of the tree, so nothing is repaired: `bullmq` is named by ' +
      'one module, its top-level import is `import type`, which the compiler erases, and the ' +
      'constructor comes from a memoized `import(\'bullmq\').then(...).catch(() => null)`. What had no ' +
      'mechanism is that it STAYS that way, and every way it stops is a one-token edit that compiles: ' +
      'dropping `type`, adding a second importer, letting the contract name the library. The ' +
      'laziness is load-bearing because the peer is OPTIONAL, so an eager import turns the published ' +
      'queue binding into a module that throws on a host which dispatches no jobs, taking its whole ' +
      "entry with it, which is EGR-06's class in this same wave. **ITS SUBJECT IS THE BARE SPECIFIER " +
      'AND NOT THE STRING, which the real package refuted on the first run**: `observability/queue.ts` ' +
      "imports `'../adapters/queue_bullmq.js'`, sol's own module, whose FILENAME contains the " +
      'library name, so a substring test reported the one legitimate consumer of the adapter as a ' +
      'second importer of the peer. That is the spelling-instead-of-a-rule class two of D4\'s guards ' +
      'were measured on, arriving from the direction where the spelling is a path, and the quotes are ' +
      'what make it exact. Rule 4 holds that the contract module imports NOTHING AT ALL rather than ' +
      "nothing from bullmq, because CTR-02's empty graph is what lets a host typecheck against the " +
      'queue with no peer installed. 15 self-test cases, and two mutants in ' +
      '`_evidence/round-2026-12-04/kill-bgd03-bgd04-mutants.mjs`',
  },
  {
    file: 'check-entry-kind-reaches-sinks.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    why:
      "BGD-01's scan, and what it holds is the half the compiler is blind to. `ScopeEntryOptions.entry` " +
      'is REQUIRED and typed over the closed `SCOPE_ENTRY_KINDS`, so a scope cannot be opened without ' +
      'saying what opened it and a fifth kind is a compile error at every transport `Record`; this ' +
      'gate does not duplicate that. What no compiler notices is a SINK that stops reading the field, ' +
      'because all three sinks are plain object literals and deleting a key from one compiles ' +
      'cleanly. **AND THAT IS THE STATE THE INVARIANT FOUND**: two of the three already carried the ' +
      'kind, because LIF-02 and LIF-04 needed it in the refusal event and the log bindings, while the ' +
      'SPAN had never carried it, with `options.entry` two statements below the `withSpan` call. A ' +
      'trace said which tenant was active and not which of the four doors opened it, which is the ' +
      '"four callers looking identical to everything downstream" this invariant replaces, surviving ' +
      'in the sink an operator reaches for FIRST. So the rules are one per sink plus the vocabulary: ' +
      'the array is `as const` with exactly the four members and `ScopeEntryKind` derives from it ' +
      'rather than being written out, the `tenancy.run` span attribute literal names the kind, the ' +
      '`guard.background_refused` metadata carries it, and the log bindings carry it. THE SPAN AND ' +
      'THE LOG RULES ARE A DECLARED DIVISION AND NOT A PREFERENCE: both literals are inside ' +
      '`runWithTenant`, which opens a tenant connection and needs a booted application, so the unit ' +
      'tier cannot drive them, and the first draft of the spec that pretended to assert the span was ' +
      'INERT, asserting that the tracer publishes what it is handed. Anti-inert per sink, so a ' +
      'renamed span channel or event id reports a violation rather than passing over nothing. What it ' +
      'cannot do: a FOURTH sink an operator reads is invisible here, because no scan enumerates the ' +
      'sinks nobody has written yet. 12 self-test cases, and five mutants in ' +
      '`_evidence/round-2026-12-04/kill-bgd01-mutants.mjs` of which four are planted against THIS ' +
      'gate for the reason above',
  },
  {
    file: 'check-one-permanence-vocabulary.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    why:
      "BGD-02's scan, and its subject is an ABSENCE, which is why it is a guard and not a type: the " +
      'thing to prevent is a SECOND DECLARATION and no type refuses one. BGD-02 asked for ' +
      '`ERROR_PERMANENCE` beside `SOL_ERROR_CODES` and for a permanence derived from ' +
      '`SOL_ERROR_META[code]`, and **both were refuted by measurement on 2026-12-05**: ' +
      "`tenant_lifecycle_disposition.ts` assigns permanence from the TENANT'S STATE six times and " +
      'all six carry one code, so a per-code table collapses `provisioning`, a race that resolves ' +
      'itself, into `suspended`, a host configuration problem, and is wrong in both directions ' +
      'whichever verdict it gives. The second array fails on its own terms too, since ' +
      '`REFUSAL_PERMANENCE` already exists with the same two members, is published from `/types` and ' +
      'keys three total `Record`s, while `error_codes.ts` cannot import it without giving up the ' +
      'empty import graph CTR-07 requires. So the rules are that exactly one `as const` array over ' +
      'the axis exists and it is in its published home under its published name, that ' +
      '`ERROR_PERMANENCE` is declared nowhere, that no `SOL_ERROR_META` exists, and that the ' +
      'transports keying on `RefusalPermanence` meet `TRANSPORT_FLOOR` in BOTH directions. **THAT ' +
      'LAST RULE WAS INERT IN ITS FIRST VERSION AND THE CAMPAIGN IS WHAT FOUND IT**: it asked for at ' +
      'least the two the design NAMES while the tree had three, so the plant that widens ' +
      "`JOB_REFUSAL`'s key to `string` left two and passed over the loss it exists to see. It reads " +
      'declarations textually with comments blanked, so a vocabulary assembled at runtime is ' +
      "invisible, and it cannot judge whether a `Record` is TOTAL, which is the compiler's job. If a " +
      'later wave wants a per-code table deliberately, rule 3 is where it says so rather than the ' +
      'rule to delete quietly. 14 self-test cases, one vocabulary and three transports in the real ' +
      'package, and four of the five mutants in ' +
      '`_evidence/round-2026-12-04/kill-bgd02-mutants.mjs` are planted against this gate',
  },
  {
    file: 'check-health-exit-codes.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    why:
      "HLT-03's scan, and it exists because the one shape that invariant deletes is reachable by no " +
      'spec in this repository. The mechanism is `HEALTH_EXIT_CODE[status]`, one derivation with two ' +
      'consumers, and a status with no row does not compile; what the compiler cannot see is a site ' +
      'that stops reading the table at all. The seven sites HLT-03 unified were each ' +
      '`totals.error > 0 ? 1 : 0`, which compiles perfectly, is what somebody writes again, and ' +
      'cannot be driven by a case: an ace command resolves its services from the container, so a ' +
      'spec would need a booted application and the unit tier has none. The campaign for HLT-03 ' +
      'declares that mutant NOT PLANTED for that reason and plants it against THIS gate instead. ' +
      'THE RULE IS A SHAPE AND IT ADMITS THE LITERAL, because most commands in this package answer ' +
      '`this.exitCode = 1` on their own failure, which is not a health verdict: an assignment is ' +
      'admitted when it is a numeric literal or when its value comes from `HEALTH_EXIT_CODE`, and ' +
      'refused when it is DERIVED from anything else, a ternary, a comparison or a count. It is read ' +
      'off the parse tree, so an assignment to a different property is not the subject. Anti-inert ' +
      'in two halves, an empty corpus and a corpus with no `this.exitCode =` at all, the second ' +
      'being the one that would happen quietly through a rename or a move. What it cannot tell: a ' +
      'command that computes a status by hand and indexes the table with it passes, because the rule ' +
      'is about where the NUMBER comes from and the status is held by the services that derive it. ' +
      '13 self-test cases, the last two over the real package, 34 command modules and 44 ' +
      'assignments, and one mutant in `_evidence/round-2026-12-04/kill-hlt01-hlt03-mutants.mjs`',
  },
  {
    file: 'check-advisory-lock-choke.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    why:
      "EGR-07's choke scan, over THREE holes with a closer each and none of them a second fence for " +
      'another. A number is not an `AdvisoryLockKey`, so an unallocated key has no unbranded spelling ' +
      'and the COMPILER closes that; a lock taken as a string in a raw query is invisible to the ' +
      'compiler and rule 1 closes it; a cast or a hand-written type predicate reaches the brand with ' +
      'no owner and is invisible to both, which rule 2 closes. RULE 1 MATCHES CASE-INSENSITIVELY ON ' +
      '`pg_(try_)?advisory`, which is what catches `pg_try_advisory_xact_lock`, the spelling sol own ' +
      'code wrote and which the literal `pg_advisory` does not contain: an earlier draft keyed on ' +
      'that literal would have been inert on the one statement the reconcile doctor had. The subject ' +
      "is sol's compiled source and its migrations, `.ts`, `.js` and `.sql` under `src` and " +
      '`database`, and NOT the design documents, which carry the literal by the dozen. RULE 1 ADMITS ' +
      'THE ALLOCATION TABLE ONLY INSIDE A DECLARED ROW `statement:` PROPERTY, which this gate own ' +
      'first run decided: EGR-08 asks each foreign row to carry the exact statement that meets it, ' +
      "so Lucid's migration lock is DATA in the pure module, and a rule that admitted the whole file " +
      'would admit a raw lock hiding beside it. Rule 3 is the half rule 1 cannot state, that the ' +
      'choke emits at least one lock, because a tree where NOTHING emits one passes a ban and is ' +
      'either a deleted choke or a renamed one with every serialisation gone. MEASURED AND RECORDED ' +
      'RATHER THAN SMUGGLED IN: `packages/ai` takes three single-key advisory locks no document ' +
      'names, at `audit/ai_audit_writer.ts:812` and `retrieval/vector_store_service.ts:263` and ' +
      '`:530`, so the collision this invariant is about is live between that package and sol until ' +
      'it adopts the allocator, and widening this subject today would open a red this wave cannot ' +
      'close. What it cannot tell: a statement assembled from fragments, and a key minted under the ' +
      'WRONG owner, which is a judgement rather than a scan. 16 self-test cases, the last three over ' +
      'the real package, and six mutants in ' +
      '`_evidence/round-2026-12-04/kill-egr07-egr08-mutants.mjs` of which two answer to this gate',
  },
  {
    file: 'check-no-exact-numeral-cast.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    why:
      "EGR-05's scan: the only way to obtain an `ExactNumeral` is to run the predicate. The brand key is " +
      'a `unique symbol` declared inside `sdk/exact_numeral.ts` and not exported, so no other module ' +
      'can WRITE the type, which leaves exactly three ways to reach it from outside and each is a ' +
      'different mistake: `as ExactNumeral`, the assertion; `<ExactNumeral>`, the same assertion in ' +
      'the spelling an `as` scan passes straight over; and `is ExactNumeral`, A SECOND TYPE ' +
      'PREDICATE, which the invariant calls out as the sharp case because it is a legal second mint ' +
      'that no cast scan sees and it reads like the real thing. ZERO EXEMPTIONS, which this gate can ' +
      'afford precisely because narrowing through the published predicate is the one legitimate way ' +
      'to obtain the brand, so a row here could only ever say "this module reached the brand without ' +
      'running the grammar", which is the violation itself. The brand is declared with its OWN ' +
      "symbol rather than through `brands.js`'s exported `Branded`, and that is what keeps the " +
      "forbidden set at three: `Branded<'ExactNumeral'>` would be a fourth spelling of the same type " +
      'that this gate does not match. COMMENTS AND ALL THREE QUOTE FORMS ARE BLANKED, which is ' +
      "`check-ai-no-count-cast.mjs`'s D9 correction one package over: a mutant corpus writes a " +
      'forbidden spelling out as DATA, and a gate that read inside quotes would be red over the row ' +
      'that proves it works, since the compiler reads six words of text and a cast inside a string ' +
      'literal is not a cast anywhere. The strip preserves line numbers, so a report points at the ' +
      'line somebody has to open. Rule 3 holds the ONE admitted file against the fact that justifies ' +
      'it, that it declares the type and carries the predicate, so moving the brand and leaving the ' +
      'exemption behind is red rather than a hole. The TESTS are in the corpus, because a fixture ' +
      'can launder a value as well as a reader can. WHAT IT CANNOT TELL, declared rather than ' +
      'discovered: a value of type `any` is assignable to the brand with no cast at all, which is ' +
      "EGR-05's own honesty bound, and `const amount: ExactNumeral = JSON.parse(body).amount` " +
      'compiles with nothing to see. 18 self-test cases, the last two over the real workspace, and ' +
      'four mutants in `_evidence/round-2026-12-04/kill-egr05-mutants.mjs` where the first two ' +
      'answer to this gate and the last two to the suite',
  },
  {
    file: 'check-entry-bare-import.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    why:
      "EGR-06's gate, and it is an EXECUTION rather than a parse: every key of sol's `exports` map is " +
      'imported in a fresh Node process with no application and no container. It answers, once and ' +
      'for every entry, the question the demand ledger asks four separate times in rows 4, 30 and 31 ' +
      'and again about `/exceptions`, and which no mechanism had ever answered. The subject is the ' +
      'map itself, which ABI-01 already made the api gate subject, so a new entry arrives already ' +
      'covered and the list cannot drift from a copy of it. THREE OUTCOMES, because a gate specified ' +
      'as fails-on-a-throw would HANG on the third: a clean exit is green, a throw is red naming the ' +
      'entry and the error, and no exit within the deadline is red naming the deadline. WATCHED RED ' +
      'FIRST over the real package on two entries of nineteen, `/health` and `/jobs`, both ' +
      "`TypeError: Cannot read properties of undefined (reading 'booted')`, which is a module whose " +
      'top level imports an AdonisJS service whose OWN top level awaits `app.booted`. IT LANDED WITH ' +
      'ZERO EXCEPTIONS, where the invariant reserves one for `/commands`: that entry imports cleanly ' +
      'because `commands/main.ts` resolves through `commands.json` with `await import()` at call ' +
      'time, and the row it would have taken is the one the document own honesty bound predicted ' +
      'would be abused. AND IT CORRECTS THE INVARIANT ABOUT ITS OWN THIRD OUTCOME: measured on Node ' +
      '24.15.0, a top level awaiting a promise nothing settles is DETECTED, warned about as an ' +
      'unsettled top-level await and exited 13, so it is red by exit code and names its own cause, ' +
      'while the deadline needs a module that holds the event loop OPEN as well. Exit 13 therefore ' +
      'gets a message of its own rather than reading as `exit 13`. It REFUSES with exit 2 when the ' +
      'build is absent, because the map points at `build/` and a run with none would be a wall of ' +
      'red that says nothing about the source. 21 self-test cases, SIX OF WHICH SPAWN, against three ' +
      'real modules in a scratch directory, because a gate whose runner is asserted only through ' +
      'fixtures has never been watched doing the one thing it does, and that is the only way the ' +
      'deadline branch is exercised at all. Four mutants in ' +
      '`_evidence/round-2026-12-04/kill-egr06-mutants.mjs`, where the BUILD is part of the plant and ' +
      'a mutant dies by its own entry and its own outcome. What it cannot see, by design: a lazy ' +
      '`await import()` inside a function body, which is the correct answer, since a lazily loaded ' +
      'dependency is exactly the shape that makes an entry bare-safe. Its subject is sol own map, so ' +
      "the AI satellite's `/routes` entry, which throws the same TypeError, is outside it and belongs " +
      'to that package wave',
  },
  {
    file: 'check-egress-http-class.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    why:
      "F117's scan, and it holds the one thing publishing a vocabulary cannot: a status becomes a word in ONE place. " +
      'F117 is the fourth escape `15-egress.md` section 1 names and the only one that is not about a dial failing. ' +
      '`safeFetch` RESOLVES a non-2xx on purpose, because the status is the destination answer, so every caller ' +
      'decided for itself what a 404, a 429 and a 302 meant while the transport own docblock claimed that every ' +
      'caller treats a 3xx as terminal. The decision of 2026-12-04 is that the kernel publishes the vocabulary ' +
      'WITHOUT a sixth failure kind and the satellite copy becomes a re-export, which is EGR-05 arrangement for ' +
      'the decimal grammar arriving first for this one. PUBLISHING IT FORCES NOTHING, which is why this gate ' +
      'exists: the two satellite call sites that compared `res.status < 200 || res.status >= 300` were CORRECT, ' +
      'and so is the next one somebody writes by hand, right up to the first author who writes `>= 400` instead ' +
      'and silently reclassifies every 3xx. RULE 1 IS IN TWO HALVES AND THE SECOND IS DERIVED, which the first ' +
      'run paid for: written as any status compared to a literal, it reported the satellite 401/403 arm, a ' +
      'distinction finer than the five classes carry and decided by that package D1 rail, which is the ' +
      'allowlist-on-day-one shape `check-no-bare-sqlstate.mjs` was narrowed out of in wave 8. So rule 1a is a ' +
      'RANGE comparison, which is the band decision itself, and rule 1b is an equality against a status the ' +
      'classifier singles out, read off its own equality arms so a sixth single-status class joins the rule the ' +
      'day it lands. An identifier named `status` counts as well as a property read, because this gate own ' +
      'anti-inert half reported ZERO admitted comparisons on its first run, `egressHttpClassOf` comparing its ' +
      'PARAMETER, and the same blindness is the cheapest way around rule 1 through a destructuring a reviewer ' +
      'reads past. Rule 2 is the half a ban cannot reach, that the vocabulary is total over the classifier arms ' +
      'in both directions, since the last arm takes everything and an unreachable class is invisible to the ' +
      'compiler. Rule 3 forbids a second copy by SHAPE rather than by filename, an array holding every class the ' +
      'kernel publishes. Rule 4 is anti-inert in two halves. WHAT IT CANNOT TELL, declared rather than left to ' +
      'be found: a status compared against a named constant passes, and so does `status === 500 || status === ' +
      '502`, which re-derives a band through equalities this rule admits; the forms that have been written here ' +
      'are a band comparison and a named special case, and a rule catching the third would have to report the ' +
      'second. 25 self-test cases, the last two over the real workspace, plus four mutants in ' +
      '`_evidence/round-2026-12-04/kill-f117-mutants.mjs` whose oracle is this gate rather than the suite',
  },
  {
    file: 'check-barrel-covers-modules.mjs',
    state: ACTIVE,
    selfTest: true,
    // MFT-07's scan, which `20-execution.md` fixes BEFORE the nineteen goldens and which the carry of
    // 2026-10-31 wrote them without. Finding 2 of `WAVE-2-2026-10-31-the-carry.md` is the measurement
    // this row exists for: a default-only module with a barrel line publishes nothing, and the ABI
    // gate, the goldens, the build and `npm run check` were all green over it.
    why: "MFT-07's barrel scan, finding 2 of WAVE-2-2026-10-31-the-carry.md closed. 62 self-test cases, and the two halves watched going red on the real package: a default-only module with a line, and a module with no line",
  },
  {
    file: 'check-carried-diff.mjs',
    state: ACTIVE,
    selfTest: true,
    // Four of its six rules need nothing but this repository, and two of them, the `git ls-tree`
    // half of rule 4 and the whole of rule 5, read the frozen package and run only where it is
    // reachable. The row says so because a run without it prints NOT RUN and still exits 0: what
    // holds `frozenBlob` there is the committed census, which is a second artefact rather than a root
    // of trust. `20-execution.md`'s wave 2 item 1 is the rule and section G of
    // `WAVE-2-2026-10-31-the-carry.md` is what it owed.
    //
    // RULE 6 IS WAVE 3'S, added 2026-11-01. The gate read the working tree as the landed state because
    // until wave 3 they were the same thing, so the first lifecycle commit would have turned rule 1 red
    // over 23 of the 186 ledgered rows. It now reads the landed body from the commit `wave-edits.json`
    // pins, and that file carries the two answers the user refused and why. Unlike the frozen corpus
    // this commit is part of THIS repository, so an unreachable history is a refusal with exit 2 here
    // rather than a NOT RUN.
    why: "item 1 of 20-execution.md's wave 2, which closes findings 3, 4 and 5 of the wave-2 record: a carried security guard altered, a re-verdict shipping an undeclared change, and a deleted carried file were all green before it. Rule 6 is wave 3's: a landing row's body is the one the carry landed unless wave-edits.json declares otherwise, held both ways. Rules 4 and 5 widen when it is given `--corpus <dir of the repository at e861abd>`, or SOL_FROZEN_CORPUS",
  },
  {
    file: 'check-no-raw-transaction.mjs',
    state: ACTIVE,
    selfTest: true,
    // SCP-04's scan, the third of its three constructs after the brand and the adapter's compare,
    // and the first guard in this register whose ledger is almost entirely legitimate. That is the
    // user's decision of 2026-11-01 and not an accident: 3 `.transaction(` sites against 35
    // `.connection(` ones means a red run is nearly always a NEW site, which is the one question a
    // reviewer could not answer before, and the price is that the ledger reads as declaration.
    // The plane a row claims is a WORD and not a derivation until ISO-10 lands in wave 4, and the
    // one half this gate derives is `seam`, which has to sit under src/isolation/.
    why: "SCP-04's scan over two subjects, `.transaction(` and `.connection(`, read from the TypeScript AST because a line-wise grep misses the two calls testing/factory.ts splits across lines. 64 self-test cases. The mint, src/scope/scoped_transaction.ts, is permitted in the gate's own source rather than in raw-transaction.debt.json, because a choke declared in a data file moves by editing data. ITS PLANE VOCABULARY GAINED A FIFTH WORD ON 2026-11-21 and the reason is that the first four were total over the wrong set: this gate reads `.connection(` by METHOD NAME on any receiver, having no checker to resolve one, which was unremarkable while every such call in the workspace was a database connection. `14-companion.md`'s P6 ended that, because the companion bus must subscribe through `RedisManager.connection()`, so `pubsub` means the call reaches no SQL plane at all. It is not a free label: rule 5 refuses it on a `.transaction(` row and refuses it in any module that opens a transaction, which are the two halves of the word this gate can derive, on the same footing as `seam` having to sit under src/isolation/. WHAT THE WORD DOES NOT BUY, measured by planting it: relabelling that same row `backoffice` is GREEN, because no rule here can tell a true plane claim from a false one for any member but `seam` and `pubsub`'s two negatives. So the word makes the honest declaration POSSIBLE and does not make the dishonest one impossible, which is the footing check-isthmus-pillar.mjs already states about a copied row, and the reason a plane claim is a diff a reviewer reads rather than a fact a gate holds",
  },
  {
    file: 'check-platform-sessions.mjs',
    state: ACTIVE,
    selfTest: true,
    // SCP-05's scan, the sixth of its seven constructs. It is three jobs sharing one reader, and the
    // two worth a reviewer's attention are the ones no type can do. A SYSTEM source's grants and
    // reason are chosen by the code that opens it rather than granted by a host, so the compiler
    // checks the spelling of the grants and has no opinion about whether anybody approved them: rule
    // 3 is what makes the ledger line the review. And the ledger's RELATIONS are written only through
    // `SECURITY DEFINER` functions the runtime role holds no privilege around, so a module naming one
    // is either implementing that arrangement or going around it, and rule 2 is a reviewer saying
    // which.
    //
    // ITS RULE 5 WAS WRONG ON ITS FIRST RUN AND THE GATE CAUGHT IT. The rule asked whether an owed
    // exclusion's FILE existed, and two of the five rows name modules wave 2 carried, `rls.ts` and
    // `rls_boot_probe.ts`, whose relation-naming code is ISO-13's and ISO-15's in wave 4. So the
    // question is whether the row does any WORK, which is the same correction `anchor-debt.json`'s
    // header records being made once already: a debt row says "not built yet" and not "no file yet".
    // AND ITS SUBJECT WAS A DIRECTORY TOO NARROW UNTIL 2026-12-09, which is the same class the
    // wave-10 commit of 2026-12-07 found in `check-model-declarations.mjs` and is worth the second
    // instance. `readPackage` read a package's `src/` alone, and sol is the only package in this tree
    // whose provider lives inside it; every satellite keeps `providers/` as a sibling. So the five
    // rules stopped at a boundary only sol is on the right side of, and the first session a satellite
    // provider opened, the metrics rollup's fleet read, was invisible to rules 3 and 5 at once: rule 5
    // reported the ledger row as a declaration nobody holds, which is the message that sends a reader
    // to delete the row rather than to widen the scan.
    why: "SCP-05's scan: the two ledger functions held to the mint by shape, the three relations held to a declared row, a system source required to be an object literal with a ledger line, and HttpContextFactory refused in production code. Its subject is a package's `src/` and its `providers/`, the second added 2026-12-09 when a satellite provider first opened a session. 65 self-test cases, with the real package judged as the last one, and three of them are the subject rather than a predicate: an unledgered session in a provider, its null mutant, and rule 5 binding the other way over the same directory. Five of its six relation rows are owed to wave 4, because ISO-13's policy renderer, the doctor's line and ISO-15's owner read all land there",
  },
  {
    file: 'check-no-bare-sqlstate.mjs',
    state: ACTIVE,
    selfTest: true,
    // TWO OF ITS FOUR CLAUSES ARE NARROWER THAN THE INVARIANT WRITES THEM, AND THE NARROWING IS A
    // MEASUREMENT. `13-audit-worm.md` writes clauses 2 and 3 over "`code`, `sqlstate` or
    // `constraint`". Run that way over this tree the first time, the gate reported ELEVEN violations
    // of which TEN were not PostgreSQL at all, because `code` is Node's universal error property:
    // six `as { code?: string }` assertions reading an `ERR_*` or an `ECONN*`, and one site labelling
    // a health failure with whatever code it found. Declaring ten rows on the first run of a rule
    // about PostgreSQL is the allowlist-on-day-one shape this bundle punishes, and WRM-05's own scan
    // records the same decision from the other side, being scoped to `pg_trigger` rather than to
    // `pg_class`. The eleventh was real and is repaired rather than declared.
    //
    // AND CLAUSE 1 IS ABOUT READING A SQLSTATE AND NOT ABOUT RAISING ONE, which is what let it land
    // with no allowlist at all. Sol WRITES `USING ERRCODE = '42501'` twenty-odd times inside the DDL
    // `plane_migration.ts` renders; those are text the database reads. The clause requires the
    // literal to sit in a comparison or a `case`, and one `=` inside a template literal is neither.
    why: "WRM-09's scan: a SQLSTATE sol READS is written in one module, `isolation/pg_error.ts`, and the retry predicate is never handed a constraint name as a literal. Four clauses over `packages/sol/src`: a SQLSTATE-shaped literal in a comparison or a `case`; a type assertion naming `sqlstate` or `constraint`; a catch-bound read of `.sqlstate` or `.constraint`, or of `.code` against `PG_SQLSTATE`, which is the one spelling clause 1 cannot see because importing the constant leaves no literal; and a string literal in `retryOnConstraint`'s constraint argument, which is the clause the invariant's previous draft credited itself with and did not have, since a constraint name is longer than five characters, is not an assertion and is not a catch-bound access, so it passed all three of the clauses that existed. 22 self-test cases, each with its opposite beside it so a narrowing cannot pass by matching nothing. STRINGS ARE KEPT AND COMMENTS ARE STRIPPED, which is the ordinary direction here and is forced the same way `check-plugin-keys.mjs` is forced the other way: the subject IS a string literal, and this gate's own prose names every spelling it forbids. What it cannot do is what the invariant says it cannot: `useUnknownInCatchVariables` is `false`, so `catch (error)` is typed `any`, and a value copied out of the catch binding into another variable before the comparison defeats clause 3. The residue clause 4 does not cover is a constraint name written inside a raw SQL string elsewhere in sol, which no name-shaped scan over identifiers can see",
  },
  {
    file: 'check-departed-relations.mjs',
    state: ACTIVE,
    selfTest: true,
    // THE DEFECT THIS ROW EXISTS FOR WAS SHIPPED AND MEASURED, which is why the gate is a scan and
    // not a convention. `enable_rls_backoffice_isolation.stub` carried eight hand-written table
    // names and SEVEN of them had departed with their satellite packages, so the loop skipped them
    // on every host and the file read as protection it was not providing. That is the R6 shape on
    // the one surface where an absent relation means an absent POLICY, and nothing could see it,
    // because a string naming a table nobody owns typechecks, lints and passes every golden.
    //
    // ITS SUBJECT IS DERIVED AND NOT LISTED. The departed set comes from `CARRY-MANIFEST.md`'s
    // `departs` rows, so the day a relation leaves for a satellite the gate covers it without an
    // edit here, and `DEPARTED_FLOOR` refuses a run whose derivation collapsed: a manifest reader
    // that silently matched nothing would make this gate green over the whole class it guards.
    //
    // THE LIMIT IS IN THE LEDGER RATHER THAN IN A ROW, and it is the honest half of the row count.
    // Billing and SSO left the old monorepo BEFORE the carry was taken, so no manifest row names
    // them and no relation of theirs is derivable; `tenant_sso_configs` in `secret_at_rest.ts` is a
    // literal this gate cannot see. It is named in the ledger's `limit` field instead of as a row,
    // because a declared row with no hit is red by design and a gate made green by a fake row is
    // worse than one with a stated blind spot.
    why: "every string literal in packages/sol naming a relation that departed with a satellite, derived from CARRY-MANIFEST.md's departing create_<rel>_table.stub rows and held against packages/sol/departed-relations.ledger.json in both directions, so an undeclared literal is red and a row that outlived its line is red. Each row owes `why` AND `removedWhen`, because the two legitimate cases here are a judgement (the rotation tool correctly skipping an uninstalled satellite) and a debt, and a ledger that cannot tell them apart is a list. Comments and prose are stripped before matching, by a scanner that tracks blocks and strings rather than by matching line prefixes, and the subject is the CONTENTS of string literals matched on word boundaries, so `'backoffice.tenant_plans'` and the interpolated `` `${schema}.tenant_plans` `` that every migration stub uses are both reachable where the first version saw neither. The 12 prose mentions of a departed relation are documentation rather than code and stay out. An identifier such as `tenantPlansStorage` is never examined, because it is code and not a string, and `tenant_plans_archive` cannot match `tenant_plans` because `_` is a word character. A name assembled by concatenation is the declared limit and is not seen. 26 self-test cases",
  },
  {
    file: 'check-config-has-reader.mjs',
    state: ACTIVE,
    selfTest: true,
    // THE CLASS THIS ROW EXISTS FOR WAS SHIPPED THREE TIMES AND REPAIRED ONCE, which is the whole
    // argument for a gate rather than three fixes. `044cf63` removed `plans`, whose `'auto'` storage
    // mode was documented as a boot probe for a relation that departs to the quotas satellite; the
    // round of 2026-11-05 then found `compliance` and `impersonation` in the same state, so one
    // instance had been repaired and nothing had looked for the others.
    //
    // THE THREE FAIL IN THREE DIFFERENT WAYS, and that is why "unread" is the subject rather than
    // "undocumented". `compliance.anonymize` was a GDPR Article 17 erasure seam, so the failure was
    // SILENT on a legal obligation. `impersonation` kept its VALIDATION, so a host carrying its old
    // config could be refused the boot over a secret length for a service sol does not have. `plans`
    // let a host select a storage mode whose probe had left.
    //
    // VALIDATING A BLOCK IS NOT READING IT, which is the sharpest thing this gate knows and was
    // measured on its first run: with the three config-bounds modules counted as readers it found
    // `compliance` on the pre-repair tree and MISSED `impersonation`, whose only reader was the
    // cross-field refusal that made it harmful. Excluding them also found three more blocks nobody
    // reads, two of them REQUIRED and written into every host by `multitenancy.stub`, which are
    // declared debt by the user's decision of 2026-11-06 rather than deleted at the end of a repair
    // pass.
    //
    // ITS LIMIT IS THE TOP LEVEL, said here because it is a known one and not a guess: a dead field
    // NESTED in a live block is invisible to it, which is what `resilience.redis.quota`, `.cache`
    // and `.metrics` were. Those three were found by hand in the same commit. Going deeper means
    // resolving the type of every block across nineteen entries, which is a different instrument.
    why: "every top-level block of the published `MultitenancyConfig` is READ somewhere in packages/sol, or carries a row in packages/sol/config-readers.ledger.json with a `why` and a `removedWhen`, held in both directions so a block that acquires a reader loses its row and the list only shrinks. Both halves are the TypeScript AST and not text: the subject is the interface's property signatures, and a reader is a property access or an element access ON A CONFIG OBJECT, a destructuring binding from one, or a whole string literal equal to a block name, which is how the two `acknowledge*` blocks are reached, since the read for those is `config[finding.flag]`. It counted the name of EVERY property access and the first dotted segment of EVERY string until finding 12 of the round of 2026-11-06, which made it a name-collision oracle: a published block went unreported whenever its name appeared as a property of something unrelated, proved by a plant, and sharpening it found two more blocks of the class it exists for. `src/types/` is not a reader because a declaration is not a read, `config_defaults.ts` is not because resolving a default is a write, and the three config-bounds modules are not because checking that a host's values are well formed is not acting on them. SUBJECT_FLOOR holds the block count at 36 in both directions, so a reader that stopped matching is red rather than green over everything. 28 self-test cases, the real package judged last",
  },
  {
    file: 'check-sql-placeholders.mjs',
    state: ACTIVE,
    selfTest: true,
    // THE DEFECT THIS ROW EXISTS FOR MEANT A DOCUMENTED INSTALL DID NOT BOOT, and it is the reason
    // the rule is a scan over a spelling rather than four repaired values. Finding 1 of the round of
    // 2026-11-06: four statements on sol's boot path were written with PostgreSQL's `$1` to `$4`
    // placeholders, which knex substitutes none of. Knex handles `?` and `:name`, counts what it
    // substituted, and throws "Expected 4 bindings, saw 0" from `replaceRawArrBindings` before a
    // socket is opened, so ISO-15's layer-one read, ISO-17's whole read and two ISO-16 reads threw on
    // every boot of every host.
    //
    // NOTHING HERE COULD SEE IT, which is the argument for this gate and not for a test of those
    // four. A SQL statement is a string: it typechecks, it lints, the api-extractor goldens do not
    // look inside it, and the specs that cover these four assert their TEXT against measured evidence
    // while the doubles they use answer without formatting anything. The suite sat at its declared
    // floor of five throughout. What was missing was any mechanism that hands a statement to the
    // thing which rejects it.
    //
    // ITS SECOND RULE IS THE STRONGER ONE WHERE IT REACHES. Rule 1 refuses the spelling; rule 2 holds
    // a statement's `?` count against the bindings array its caller passes, wherever both are
    // literals in one file, which is knex's own runtime refusal moved to a red run. That is what
    // holds the five-binding call site this repair created, where the schema is bound twice because
    // the statement needs it in two CTEs.
    //
    // ITS LIMITS ARE STATED AND BOTH ARE REAL. A `$1` inside a dollar-quoted body is a PL/pgSQL
    // argument reference that the ENGINE parses and knex passes through, so those regions are
    // stripped; `create_platform_plane_functions.stub` is full of them. And rule 2 resolves a
    // statement only as an inline literal or a same-file `const`, so `RUNTIME_ROLE_SHAPE.axis1.sql`,
    // a property of an object literal in another module, is covered by rule 1 alone.
    // THE STAMP AND THE FLOOR ARE ROOT 17 OF THE ROUND OF 2026-11-07. This row carried neither, and
    // the gate printed a HARDCODED `36 case(s)` while its suite held 33, so a lens deleted three
    // cases and watched the line still read 36 at exit 0. The count is counted now and the stamp its
    // self-test writes is what makes it a floor rather than a number somebody reads.
    stamp: 'check-sql-placeholders.stamp.json',
    floor: 45,
    why: "every SQL literal in packages/sol, in src and in every stub, read from the TypeScript AST so a `$1` in a comment is prose rather than a violation, refused if it carries a `$n` placeholder outside a dollar-quoted body, because knex substitutes `?` and `:name` only and throws before opening a socket. Rule 1 reads a statement case-SENSITIVELY anywhere in the literal and case-INSENSITIVELY anchored at its first verb, which is root 9 of the round of 2026-11-07: PostgreSQL folds keywords and this reader did not, so four lowercase statements this package ships, `row_scope_guc.ts`'s ISO-13 GUC setter among them, were outside the subject entirely, and making it merely case-insensitive turned prose about a select into a statement, which its own self-test caught. The vocabulary gained the statements sol actually writes, `CREATE TRIGGER` first: a `$1` planted in one of the nine it ships survived with the literal count unchanged, so SQL_FLOOR was blind to it too. Rule 2 holds a statement's placeholder count against its caller's bindings array wherever both resolve to literals in one file, and since the same round it also judges a call handed NO bindings argument, which `arguments.length >= 2` had excluded over 38 one-argument call sites. SQL_FLOOR refuses a run whose subject collapsed, measured at 138 literals on 2026-11-06 and 171 on 2026-11-07 after the widening, floored at 150 so ordinary churn does not re-pin it. 45 self-test cases held against this row's floor through the stamp the self-test writes, the real package judged last, and the gate was watched going red against the exact statement that shipped and against a $1 in a real CREATE TRIGGER",
  },
  {
    file: 'check-model-declarations.mjs',
    state: ACTIVE,
    selfTest: true,
    // ISO-01's scan, and the reason it exists beside a compiler is the shape of the whole invariant:
    // a static cannot be forced on a subclass, because `abstract static` is not a spelling
    // TypeScript has. So the compiler only checks a model where the class is passed as a VALUE, and
    // two classes of model get past it: one that is never registered and never listed, and one that
    // re-declares a static the shim set, written `static plane: 'tenant'`, which compiles at exit 0
    // and reads `undefined` while its type says otherwise. This scan owns the first and its emit
    // rule owns the second.
    //
    // ITS SHIM TABLE IS DERIVED FROM `src/models/` RATHER THAN LISTED, so the day a fifth mixin
    // lands the scan covers the models that compose it without an edit. And a planted violation is
    // declared ON THE CLASS with `@sol-model-scan expected`, not in a ledger, because a marker can
    // be held in both directions: a witness that stopped being a violation is red, which is the one
    // thing an exception list cannot see.
    //
    // ITS SUBJECT IS EVERY WORKSPACE PACKAGE SINCE 2026-12-07, and the measurement that forced the
    // second half of that change is the one to carry: no row here passes an argument to any guard,
    // so a single-package default was this scan's whole reach, and widening it ALONE would have left
    // the rule inert on the four models wave 10 landed. A satellite model extends a base class sol
    // publishes, so it reaches no heritage name a satellite's own `src/models/` can answer for; a
    // scratch package was planted with one and the run printed `0 model(s)` and "declarations hold".
    // The shim table is the kernel's now, and NOT a union with the judged package's, because
    // `src/models/` means the opposite thing in the two kinds of package: shims in sol, MODELS in a
    // satellite by rule 2 of the layout, so a union made a satellite model declaring a plane into a
    // shim and skipped it. A self-test case for rule 5 is what found that, going red.
    why: "ISO-01's rules over every workspace package, two roots each, src/ and tests/fixtures/models/, read from the TypeScript AST: the plane declared as a value directly or through the kernel's derived shim table, the scope axis on the shared plane, the model reaching registerModel or a satisfies list, and an emit scan over build/src/ for the valueless static that is the shadow mutant's only CI control. ISO-05 armed half of rule 6 and gave the scan its second derivation: rule 6a holds a shared-plane model's `tenantColumn` static against its axis in BOTH directions, since a platform-scoped relation naming a tenant column is left out of the protected set while carrying tenant data, and a per-tenant one with no column cannot be derived at all; and `deriveSourceRelations` walks the directory for the per-tenant models on each plane, which for sol is the set `isolation_protected_set.spec.ts` compares the BOOT-derived one against, so a per-tenant model in a file the application never imports is a CI failure rather than a relation the probe is never asked about. RULE 5 IS LIVE SINCE 2026-12-07, when wave 10's four backoffice models gave it a subject: a package whose package.json carries `lasagnaSatellite`, which is the key sol's own configure discovers a satellite by, never declares `plane = 'central'`, because the plane follows who owns the migration and the central plane is sol's own. The package list is expanded from the root package.json off the DISK and not from `git ls-files`, which is wave 10's mutant 3 finding, and an unexpandable workspace pattern is a refusal with exit 2 rather than a quieter run. 54 self-test cases, four of them the cross-package shim in both directions. Rule 6b still prints NOT RUN with the wave that brings its subject: no model in this repository names a relationship to another model until ISO-12's relation naming. The gap NAMED rather than left is that a satellite's per-tenant set has no boot-derived twin, since that spec runs in sol's process where none of those modules is imported",
  },
  {
    file: 'check-emitted-statics.mjs',
    state: ACTIVE,
    selfTest: true,
    // ISO-02's scan, and it is the control for the one mutant in this bundle that the COMPILER
    // cannot tell from the original. Drop `declare` from a `static query: never` line and `tsc`
    // exits 0 with the same diagnostics at the same places; what changes is the emit, because a
    // class field is a defined property under sol's flags, so the own static reads `undefined` and
    // shadows the inherited method. Every query through the model then throws, the sanctioned
    // `forTenant` route included, which is why this is not merely a stricter version of the type.
    //
    // ITS RULE 4 TAKES ONE NAME AND NOT THREE, which is the boundary against the row above. ISO-02's
    // Mechanism asks it to cover `static (plane|scope);` as well, and `check-model-declarations.mjs`
    // already does, so repeating it would be the second spelling of one fact discipline rule 3
    // forbids. This scan takes the declaration static neither covered, `tenantColumn`, whose shadow
    // builds a filter with no column, which is the whole shared relation handed to one tenant. A
    // self-test case asserts `static plane;` is NOT its subject, so the boundary is testable rather
    // than asserted.
    //
    // AND THAT PARTITION IS WHY ITS EMIT ROOT WAS A SHIPPED HOLE, measured by a plant on 2026-12-07.
    // The root was `build/src/models` and the one model in this repository that declares
    // `tenantColumn` compiles to `build/src/audit/`, because a subsystem owns the relation it reads.
    // So `static tenantColumn;` was planted into the compiled audit model and BOTH gates exited 0:
    // this one was not looking there, and the sibling excludes that name BY NAME precisely because
    // this file owns it. Rule 4's whole subject was unreachable on the only model that has it. The
    // root is `build/src` now, the same subject the sibling reads, and the emit half runs over every
    // workspace package, since wave 10's four backoffice models are the first outside sol to
    // declare the static.
    why: "ISO-02's four rules over two trees: the `declare` on every narrowed line in the source, the twenty-two names held against `src/models/narrowed_statics.ts` in BOTH directions and on BOTH authoring forms, the emitted own static over build/src/, and `tenantColumn`'s shadow. Rules 1 and 3 read sol's sources, because the lines and the array are sol's; rules 2 and 4 read the ARTEFACT and since 2026-12-07 they read every workspace package's, with the kernel's names passed in so the two halves cannot hold different lists, and the workspace expansion is IMPORTED from check-model-declarations.mjs rather than written twice. 29 self-test cases, among them the shadow emitted outside build/src/models that was green until that date, the emit half alone over a package with no narrowed lines of its own, and the real package last. The two emit rules print NOT RUN without a build, since `npm run check` runs before `build:all` in the cadence",
  },
  {
    file: 'check-rls-catalog-projection.mjs',
    state: ACTIVE,
    selfTest: true,
    // ISO-08's scan, and it exists beside a compiler for the reason that invariant's own mechanism
    // gives: a mapped type over `keyof typeof RLS_CATALOG_COLUMNS` DERIVES where a `Record` over a
    // closed array FORCES, so the forcing is one-directional. The row type cannot gain a member the
    // declaration lacks, and nothing in the type system stops the three directions that put the
    // split back: an intersection written elsewhere, a second module writing its own catalog read,
    // and the probe module hand-writing the projection next to the declaration. That third one is
    // not hypothetical. It is the state the carried module was in, with five hand-written members on
    // an interface, a hand-written SELECT list beside them, and `polroles` in neither.
    why: 'ISO-08\'s four rules over src/, read from the TypeScript AST: no intersection with or interface extending `RlsCatalogRow`, the catalog vocabulary named in a literal only inside src/isolation/rls_boot_probe.ts, the catalog query interpolating `buildCatalogProjection()` with no hand-written `AS "<field>"` alias for a declared field, and `RlsCatalogRow` declared as a mapped type over keyof typeof the declaration. The field names come from the declaration\'s own object literal rather than from a list in the scan. 33 self-test cases, the last two the real package. What it cannot see is SQL: a declared expression that is syntactically fine and semantically wrong needs a real PostgreSQL, and this repository has no integration tier yet',
  },
  {
    file: 'check-rls-probe-choke.mjs',
    state: ACTIVE,
    selfTest: true,
    // ISO-06's scan, and the defect it watches for is one this repository can name a line for. In the
    // package sol replaces, the catalog probe ran behind `choice === 'rowscope-pg' &&
    // config.isolation.rowScopeRls === true` at `isolation_wiring.ts:87-100`: a driver NAME compared
    // at a call site and an operator's claim. For a `schema-pg` host, this package's headline
    // topology, the probe never ran at all. ISO-05 replaced the subject with a derivation and left
    // the call unconditional on purpose so this scan could land without unwinding a condition.
    //
    // THE ARGUMENT IS IN THE SUBJECT AND THAT IS THE HALF TO READ. Two bypasses leave the call
    // unconditional, singular and top-level while restoring the old behaviour exactly:
    // `assertIsolationPreconditions(driver === 'rowscope-pg' ? derived : [])` and
    // `assertIsolationPreconditions(derived.filter(() => rowScopeRls))`. A scan reading only the
    // position passes both. Rule 5 closes the same door one level out, on the test seam the choke's
    // single argument made necessary.
    //
    // AND THE SUBJECT WAS STILL ONE TOKEN TOO NARROW UNTIL 2026-11-05, which is finding 5 of the
    // round of 2026-11-04 and the reason rules 7 and 8 exist. Rule 3 required the choke's argument to
    // be an identifier bound to a call of the derivation, and `derivedBindingsOf` recorded that name
    // and threw the call's own arguments away. So two lenses planted two bypasses INSIDE
    // `deriveScopedRelations`'s argument list, `deriveScopedRelations([], ...)` and a `protection`
    // record walling no plane, and this gate, its own self-test, all 22 guards, the typecheck and the
    // suite at its floor were green for both. Reproduced before the rule was written. Rule 8 is the
    // same shape for ISO-12: the relation-hook registration in the same module had no witness
    // anywhere, and reducing it to a reference that invokes nothing was green too.
    why: "ISO-06's choke scan, seven rules over src/ read from the TypeScript AST plus ISO-12's registration as an eighth: exactly one caller of `assertIsolationPreconditions` with the entry barrels derived from the package's own exports map rather than from a path substring, the call at the top level of `boot` and inside no if, ternary, &&, loop, try or inner function, its sole argument the identifier the module bound to `deriveScopedRelations`, the call present at all, no production module but the seam's own home calling `__setIsolationPreconditionDepsForTests`, the DERIVATION's own three arguments each one of the shapes that position admits so a narrowing has to be written as a literal, an `as`, a ternary or a call carrying arguments and every one of those is red, exactly one unconditional zero-argument call of `registerRelationScopeHooksFromRegistry`, and (rule 9, from 2026-11-06) exactly one unconditional call of `installStatementGate` taking the driver registry as its single argument. Rule 9 is finding 8 of the round of 2026-11-05: that call carries SCP-04's statement-time compare and SCP-05's authority check, patched onto `ModelQueryBuilder.prototype` and `InsertQueryBuilder.prototype`, which are the only things in this package that ever watched a relation read, a mass write or a pivot insert, and deleting the two lines left the suite at its exact floor, 24 guards green, `--guard-self-tests` green, and the typecheck, build, lint, knip and `gate -- sol` green, because the control appeared in no gate, no register row and no design document while `__statementGateInstalled` was exported for a spec that did not exist. It is the same class as finding 1 of the round of 2026-11-04, reopened one commit after `3ab445e` closed it for ISO-12. Rules 8 and 9 also hold their call to the `boot` phase since root 10 of the round of 2026-11-07: rule 2 was the only rule reading the host, which was harmless while all three subjects sat in one method and stopped being so when the choke moved to `ready` and the two installs stayed in `boot`, so a lens moved both installs into `ready`, after the HTTP server is listening, and got gate exit 0 with the suite at its exact declared floor. The same check refuses the helper-extraction route, where `skippable` reads only the innermost function and an early return above an extracted call was invisible, and `nesting` gained `a labelled statement`, which a `break label` can leave. And rules 10 to 12, from 2026-11-07, are the verification GATE that closes the residual `ready` window section F of that round's record declared open: every `connect` declared under src/isolation/unpublished/ waits for `assertIsolationVerified` unconditionally and with nothing above it that can leave the function, with the subject count held against CONNECT_FLOOR because a directory rename would otherwise turn the rule off in silence; the choke's own module arms the gate exactly once in `start`, the last phase before the listen, and opens it exactly once in the choke's phase; and boot_refusal.ts closes it inside stopServingAfterBootRefusal, once, unconditionally and BEFORE it calls terminate, because `terminate()` closes the listening socket and `server.close()` waits for what is in flight, so a request blocked on a gate nothing has settled is in flight for ever and closing second hangs the teardown. The campaign at _evidence/round-2026-11-07/kill-section-f-mutants.mjs is what measured that those rules are worth their lines: of its sixteen mutants, the one that deletes the wait from the sqlite driver is killed by this gate and by NOTHING else, because no spec in the package covers that driver and a fourth driver somebody adds tomorrow is in exactly that position. 113 self-test cases, including the five fixtures ISO-06's guard field names, the four argument bypasses a lens measured, the four ways the hook registration can be lost, the four ways the per-statement install can be lost, the two phases the installs can be moved to, the ten ways the verification gate can be lost, and the real package judged last",
  },
  {
    file: 'check-backoffice-sweeps.mjs',
    state: ACTIVE,
    selfTest: true,
    // ISO-03's ONLY mechanism, which is why this row exists at all: the compiler holds that a sweep
    // cannot be written without a platform session to mint its transaction, and nothing but this gate
    // holds that the COUNT cannot rise without a reviewed row. The two are different questions, and
    // the second is the one a reviewer six months later needs answered, because a principal holding
    // `shared-plane:read` can sweep any relation whose model opened itself to that grant and that is
    // the session's whole purpose.
    //
    // THE ROW CARRIES A PULL-REQUEST REFERENCE BESIDE ITS REASON, which is section 7's decision 3 as
    // the user answered it on 2026-11-03: a reason is written once by the author at the moment they
    // are most convinced, and a reference is checkable later by somebody else. What the gate cannot
    // do is verify the reference names a real pull request, which its own docblock says out loud, on
    // the same footing `check-isthmus-pillar.mjs` stands on about copied rows.
    //
    // THE LEDGER CARRIES ITS FIRST ROW SINCE 2026-11-05, and this comment said it was empty for as
    // long as that was true. Sol's own first sweep is `AuditLogService.exportStreamAcrossTenants`,
    // the fleet-wide half of `node ace tenant:audit:export`, which arrived with the repair of
    // finding 3 of the round of 2026-11-04. Until that day the same read was reached by OMITTING
    // `--tenant`, so the most privileged read sol offers was its default, taken with no platform
    // session in existence and nothing in this ledger.
    //
    // THE REFERENCE FORMS GAINED A FOURTH THAT THIS GATE CAN RESOLVE, on the same date and for a
    // reason the first row measured: the three forge forms left exactly one way to clear rule 3 in a
    // repository with no pushed branch and no pull request, which was to type a plausible number for
    // one that does not exist. A `design/sol-build/<RECORD>.md` path now passes AND is held against
    // disk, so it is the only one of the four a run can falsify.
    why: "ISO-03's ratchet, five rules over src/ with the call sites read from the TypeScript AST rather than matched as text: every `acrossTenants(` call site has a row in `backoffice-sweeps.ledger.json`, every row has its call site so the list only shrinks, every row carries a non-empty reason and a reference shaped like `owner/repo#123`, a bare `#123` or a URL, a commented-out call and the spelling inside a docblock are not hits, and the declaring module is excluded by path while a second module declaring the same name is a call site. A record of this bundle is a fourth reference form and the only one the gate resolves, held against disk in both directions. 35 self-test cases, including the real package judged last",
  },
  {
    file: 'check-stubs-render.mjs',
    state: ACTIVE,
    selfTest: true,
    // FINDING 4 OF THE ROUND OF 2026-11-04, and the sentence a file in this package already said
    // about itself before any gate did: "nothing in this repository compiles, lints, renders or
    // tests a `.stub`". A stub is the only artefact here that reaches a host's database and is
    // executed by nobody in this repository first, and on the day this gate was written FIVE of the
    // twelve could not be rendered at all by the engine that publishes them. Two were wave 4's own
    // and three had been broken since the carry, with every guard in the register green over all
    // five.
    //
    // THE CAUSE WAS NOT THE ONE THE ROUND RECORDED, which is worth keeping because the record is
    // what the next reader opens. The round diagnosed bare `${` interpolated at publish time, which
    // is a true description of tempura's mechanism and is one of the two defects present. The
    // TRIGGER in all five was a bare BACKTICK in the body: tempura wraps a stub in a template
    // literal, so one unescaped backtick closes it and the render dies before any interpolation is
    // reached. The correlation was exact, five stubs with bare backticks and five failures, three
    // with none and three that rendered.
    //
    // RULE 2 IS THE HALF A RENDER TEST ALONE WOULD MISS, and it found eleven more sites the moment
    // the first five rendered. `'... \${schema}.t'` prepares cleanly and emits `'... ${schema}.t'`
    // into the host's migration inside SINGLE quotes, where JavaScript interpolates nothing, so the
    // generated DDL names a schema literally called `${schema}`. The same text in backticks is
    // correct, so the question is not whether `${` survives but whether it survives inside a quoted
    // literal, which only a parse can answer. Rule 3 then found a third class in one stub: escaping
    // a backtick ONCE renders a bare one, which closes the template literal the generated SQL sits
    // in, so the output rendered and did not parse.
    why: "Every `.stub` under `stubs/` is prepared through the real `@adonisjs/application` stubs manager with the empty state `configure.ts` passes, and FOUR rules judge what comes out: it renders at all, no interpolation survives inside a single-quoted, double-quoted or substitution-free template literal where JavaScript performs none, the rendered text parses as TypeScript, and (rule 4, from 2026-11-06) the rendered files COMPILE as one program at the strictness an AdonisJS host sets. Rule 4 is a compiler and not a scan because the three defects it was written for are three different diagnostics: an import asking the root entry for six names only `/isolation` exports, which is a link-time failure that aborted `migration:run` part-way through sol's own default plan on every clean install (TS2305), a config path the published types do not declare, which made the flag that stops this migration refusing a single-credential host unreachable (TS2339), and three unparameterised `new Set()` whose readers were implicitly `any` and one of whose spreads reached a `readonly string[]` as `unknown[]` (TS7006, TS2345). Nothing in this repository compiled a stub or anything rendered from one before it, so the host was the first thing that did. The scratch host is created inside the repository so bare specifiers resolve through the workspace's own `node_modules`, which makes the build a precondition the rule states rather than passes over; a module-not-found on a host's own `#` subpath import is the one declared limit, since fabricating those files would make a typo in one resolve too. A per-package subject floor makes a walk that stopped matching red rather than clean. IT JUDGED ONE PACKAGE UNTIL 2026-11-19 AND THE REGISTER SPAWNS IT WITH NO ARGUMENTS, so `--package` existed and nothing ever passed it: the AI satellite's eight migration stubs, the ones that create the audit chain and both of its checkpoint tables, were rendered and compiled by nothing, which is this gate's own subject turned on itself. D6-I4 found that while looking for somewhere to put a migration-ordinal rule, and the widening found a REAL defect on its first run: `0002_create_ai_action_ledger_table.stub` had not rendered since `34a78cb` on 2026-11-15, because T7 wrote thirteen lines of prose carrying bare backticks into its comments and one bare backtick closes the template literal tempura wraps a stub in, so `node ace configure @adonisjs-lasagna/ai` died before publishing any AI migration at all. It now walks every workspace package with a `stubs/` directory, with rule 0 holding that map against the disk in BOTH directions, and reads each package's built types entry off its own `exports` map rather than assuming sol's layout, since the AI satellite's root entry is `./build/src/boot/index.js` and a hardcoded path would have reported rule 4's precondition missing on a built package. RULE 5 IS D6-I4's ORDINAL ASSERTION and it is scoped to the directory a package's own `lasagnaSatellite.migrations` names, because that is the one publish path whose order is a property of the file NAMES (`publishSatellite` reads `readdir().sort()`); `09-audit-chain.md` specifies it on `scripts/check-migration-order.mjs`, 'which already reads that directory', and that script exists only in the frozen monorepo. A package-wide prefix rule reported nine of sol's thirteen on its first run, since sol is not a satellite and publishes its stubs by explicit name, which is a rule pinning a convention one package happens to have rather than the property that makes it matter. A GAP is admitted deliberately: it changes no relative order, and refusing one would turn deleting a stub into a renumbering of every later file. 35 self-test cases over the three readers plus rules 0 and 5, each with a positive control so an empty result is not read as a pass, plus BOTH real packages, which `--self-test` now actually judges: it used to be an `existsSync` while the function returned before any judge call, so the line printed that the real package was the last case and nothing judged it",
  },
  {
    file: 'check-rls-scope-choke.mjs',
    state: ACTIVE,
    selfTest: true,
    // ISO-13's scan, carrying ISO-09's charge as its first rule. Both invariants named this file
    // before it existed: ISO-09's mechanism gives it "one mint site for each plane's brand" and
    // ISO-13's scan field gives it four subjects, and `row_scope_bound.ts`'s docblock says out loud
    // that it holds the mint count by a spec "until then".
    //
    // THE CLAIM IS A SETTING AND A SETTING HAS NO OWNER, which is the whole argument for rule 2.
    // `app.platform_session` is what the engine's policies read, and the engine cannot tell one
    // caller from another: any code that can issue SQL can issue `set_config`. So what makes the two
    // mints the one door is not a privilege, it is the measured fact that nothing else in this
    // package spells the name in a position that sets it, and the day something does, the mode and
    // the assert that mint performs are both skipped. A row policy is not evaluated over a relation
    // that yields no row [N18], so the sweep that skipped the assert reads zero rows and raises
    // nothing, which is R6 with a security consequence.
    //
    // IT FOUND THREE THINGS ON ITS FIRST RUN OVER THE REAL PACKAGE, and two of them were already in
    // the tree. ISO-09's own setter in `unpublished/row_scope_guc.ts` carried
    // `set_config(?, ?, ?)` with the flag bound as a parameter, which is the frozen monorepo's
    // spelling at `services/isolation/rls.ts:91` and the one ISO-13's second subject names when it
    // says that spelling "is not carried across": correct at every caller, and nothing could hold it
    // so. The renderer's resolver spelled the secret's digest `encode(digest(...))`, and `digest` is
    // pgcrypto, while SCP-05's ledger stub writes and compares that digest with `sha256` precisely so
    // that no extension is needed, so on a host without pgcrypto every platform read failed at the
    // mint's own assert. And `split_part` was unqualified in a definer body.
    //
    // ITS OWN SELF-TEST FOUND THE FOURTH, in this gate's reader rather than in the package: the
    // unqualified-call pattern captured its prefix, which CONSUMES the delimiter, so in
    // `encode(digest(` the inner call had no character left to match against and every nested pair
    // reported only its outer name. That is how `digest` passed the first run of rule 5, and it is
    // now a lookbehind with two cases naming the defect it hid.
    //
    // RULES 4 AND 5 PRINT NOT RUN WITHOUT A BUILD. They judge what the renderer EMITS, which is the
    // only subject that can hold a property about SQL: a scan over the template literals that
    // assemble these statements reads the same text one indirection earlier and passes a renderer
    // whose branches build a policy no single literal spells. `npm run check` runs before
    // `build:all` in the cadence, so a bare run reports them as NOT RUN and still exits 0, which is
    // what `check-carried-diff.mjs` does for its corpus rules and `check-model-declarations.mjs` for
    // its emit rules.
    why: "ISO-13's four scan subjects plus ISO-09's mint count, five rules over ISO-10's derived subject read from the TypeScript AST with one level of string-constant folding so the real set site, which names a module constant rather than the literal, is found at all: exactly one `mintRowScopeBound` call site outside its declaring module, no spelling that SETS `app.platform_session` outside `src/isolation/unpublished/platform_transaction.ts` across `set_config(`, `SET`, `SET LOCAL`, `RESET`, a connection options string and `ALTER ROLE`/`ALTER DATABASE` with a `current_setting` read admitted everywhere, one set site and exactly two exported functions reaching it inside that module, no exported binding whose value is the claim, and `set_config(` with anything but the literal `true` as its third argument anywhere. Rules 4 and 5 import the built renderer and judge its OUTPUT: every platform policy FOR SELECT, INSERT or DELETE with each plane function called inside a scalar subquery with literal arguments only, and every plane function carrying SECURITY DEFINER, the pinned `search_path` and qualified names in its body. 67 self-test cases, the real package judged last. Rules 2 and 3 also judge the twelve shipped `.stub` templates in that subject AS TEXT, which the closing round of 2026-11-03 added: a migration template runs as the OWNER on the provisioning connection and a first version of the loop skipped everything that was not `.ts`, so the most privileged files in the package were outside every rule. What it cannot do is tell a published RECORD reaching the claim through a property from a private one, and `PLANE_ROW_SCOPE.backoffice.platformReadClause.claim` is one by ISO-09's design; the docblock measures what that costs, which is nothing against a forged claim, since the value the engine admits carries a secret no caller can read",
  },
  {
    file: 'check-no-hardcoded-backoffice.mjs',
    state: ACTIVE,
    selfTest: true,
    // ISO-10's scan, and the defect is in the GUARD rather than in the template, which is the only
    // reason this row reads differently from its neighbours. The carried version of this file
    // exempted four whole directories by substring tests on a path, `/tests/`, `/stubs/`,
    // `examples/` and the test kit, and the file that exemption let through is the one the invariant
    // names by line: `enable_rls_backoffice_isolation.stub:33`, `const SCHEMA = 'backoffice'`,
    // beside a helper and a probe argument that both honour the configuration. So the subject is
    // now arithmetic over the package's own manifest, what `tsconfig.json` compiles plus what
    // `package.json` ships minus the build config's `outDir`, and a template written tomorrow is
    // covered on the day it is written.
    //
    // WHAT IT FOUND ON ITS FIRST RUN OVER THE REAL PACKAGE is what that exemption had been hiding
    // for the life of the frozen tree: the append-only triggers in
    // `create_tenant_audit_logs_table.stub` and `create_worm_ledger_table.stub` create their
    // function and their three triggers each against a hardcoded `backoffice.<relation>`, so a host
    // that renamed its shared schema either fails those statements or installs the WORM guard
    // somewhere nothing reads. Fourteen references per stub, in the two templates whose whole
    // purpose is that evidence cannot be rewritten.
    why: "ISO-10's derived-subject scan, six rules over one package: the subject is `tsconfig.json`'s `include` plus `package.json`'s `files` minus the `outDir` the build config declares, with a refusal rather than an empty term when any of the three cannot be read; FIVE patterns over the USES the configuration owns, a qualified `backoffice.<relation>` in raw SQL, the connection wired by name, the schema named as a literal, the schema written as a QUOTED identifier, which is the form sol's own qualifier emits and which the other three were measured blind to on 2026-12-01, and the schema handed to that qualifier as a literal ARGUMENT, which the other five were measured blind to on 2026-12-03 in every file carrying a declared `raw-qualify` row, since one pattern covering two defects means one excuse covers both; coverage of BOTH halves of the subject rather than non-emptiness, since a subject that resolves to the stubs alone is non-empty and blind; the outDir subtraction watched rather than assumed; and a TEN-entry exclusion table, each entry naming the PATTERN it excuses rather than the file, held in both directions over its eleven (file, pattern) pairs so it only shrinks. 75 self-test cases, 33 of them the discrimination that admits `backofficeSchemaName: 'backoffice'` by a word boundary rather than by a list and the qualifier's own `\"${schema}\".\"${table}\"` render by its interpolation, five of them an ATTRIBUTION list added 2026-12-03 that asserts the exact id set a line produces, because every spelling of the qualifier fires `raw-qualify` and a case asking only whether a line is flagged would pass whether the seventh pattern existed or not, and the last eight the real package. The counts in this row read 47 and 18 until 2026-12-01, seven and eight behind, and four and two behind again on 2026-12-03, which is the argument for measuring them off a run rather than incrementing them by hand and is why they now are. What it reads is spellings and not types, so a schema name assembled by concatenation matches nothing, and it reaches sol's own package and no further",
  },
  { file: 'check-publish-coverage.mjs', state: ACTIVE, selfTest: true },
  {
    file: 'check-japa-thunk-contract.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: 2,
    why: 'it IS a canary against the installed @japa/runner, so its subject is a third-party contract rather than a rule of ours; wave 2 decides whether a canary can have a meaningful self-test at all',
  },
  {
    file: 'check-typecheck-covers-tests.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: 2,
    why: 'carried from the frozen root with no self-test; wave 2 writes one',
  },
  {
    file: 'check-abi-foreign-types.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 4,
    // ABI-03's scan, which its own mechanism field named and section G of
    // `WAVE-2-2026-10-31-the-carry.md` measured as having no name in ANY document: a scan nobody can
    // name cannot have a register row, an anchor or a wave. Its subject is the nineteen goldens
    // rather than the source, because api-extractor emits one import line per foreign type a
    // published signature reaches, so the goldens already are the answer computed by the tool that
    // defines the surface.
    //
    // THE RATCHET STARTS FROM WHAT IS. The ledger holds 23 pairs over 15 modules, which is what the
    // surface held when the gate landed and three commits more than the 20 over 14 the decision of
    // 2026-11-01 measured. Sixteen of those rows are declared debt with a wave, because they have no
    // invariant whose mechanism hands the type over; landing with an empty array would have been red
    // over twenty-three pairs with no path to green, which is the state a gate gets silenced in.
    //
    // Two of its own rows were refuted by its first two runs, which is why rule 5 matches a word and
    // not a substring: `@adonisjs/queue::Job` was admitted by a block that names `TenantJob`, sol's
    // OWN wrapper, and `BaseModel` was filed under ISO-01, whose block names only the constructor
    // side. The first moved to debt and the second to ISO-02.
    why: "ABI-03's scan over the nineteen goldens, holding every foreign (module, type) pair against the partitioned allowlist in packages/sol/abi-foreign-types.json in both directions. A class-two row must name an invariant that EXISTS and whose block names the type as a word; what it cannot check is whether that invariant's mechanism is the one doing the handing, and it says so. 25 self-test cases",
  },
  {
    file: 'check-deprecation-dates.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 4,
    // ABI-05 NAMED THIS FILE IN ITS OWN MECHANISM FIELD AND THE FILE DID NOT EXIST, which is the R4
    // shape with the fuse lit: a control written down, reviewed, cited by a generated table and read
    // by nothing. Its subject was violated at the same time, which is how the absence was found
    // rather than reasoned about: `src/audit/audit_log_service.ts` carried `@deprecated` with no
    // removal date from the day of the carry and the `/audit` golden printed it.
    //
    // The horizon is a decision this gate makes and says so, because ABI-05's block requires a date
    // and is silent about how to choose one. The gate SUGGESTS six months in its failure message and
    // enforces no horizon, since a host-facing symbol and an internal alias do not deserve the same
    // one and a rule forcing them equal would be obeyed by writing the minimum. That ABI-05 should
    // carry the horizon is owed rather than done quietly: editing an invariant body owes a
    // behaviour-only closing round.
    why: "ABI-05's gate, which its mechanism field named and nobody had written, closing the AWAITED row that said its own subject was already here and that what it needed was the date or the scanner that refuses the absence. Both, on 2026-11-04. Fails on a @deprecated with no removal date or a date that is not a real day, and WARNS rather than failing when a floor has passed, which is the invariant's own fail posture. 19 self-test cases, and it was watched going red on the one real violation before it was fixed",
  },
  {
    file: 'check-tenant-keys.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 4,
    // ISO-17's scan half. The invariant's own guard field asks for the fourteen planted shapes of
    // `g6_mutants.mjs` RUN against the same query, each asserting its finding kind by name, and that
    // needs a PostgreSQL this tree does not have: the fault-injection tier is where that lands and
    // ISO-17's `spec` anchor stays declared debt for it. What this gate does instead is hold the
    // carried body against the evidence that measured it, in both directions, plus the vocabulary
    // against the statement's own emitted kinds and the refusing pair against the evidence's.
    //
    // It reads the SOURCE and not the build, which is a deliberate difference from
    // `check-rls-scope-choke.mjs`: that gate judges a rendering, this one judges a literal, and
    // `npm run check` runs before `build:all` in the cadence of `20-execution.md` section 5, so a
    // carry check importing the build would be judging whatever was compiled last.
    why: "ISO-17's scan: holds the 197-line catalog derivation against design/sol-build/_evidence/decision-17-2026-09-18 in both directions, so a carried body that was measured against a live cluster cannot be edited here with every gate green. 19 self-test cases",
  },
  {
    file: 'check-mutant-campaigns.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 4,
    // Item 2 of `WAVE-4-2026-11-03-the-engine-backstop.md`'s owed list, which named its own absence as
    // the finding. Thirteen campaigns and 190-odd mutants are the only measurement in this repository
    // of whether a guard's cases are worth anything, and nothing ran them: ISO-07 broke five of their
    // anchors on 2026-11-02, ISO-10 one on 2026-11-03, and the setter repair inside `036983a` broke
    // ISO-02's M16 in the commit that wrote it. All seven were found by a person who happened to run
    // the dry runs by hand.
    //
    // It is the CHEAP half on purpose. A campaign takes over twenty minutes, so running thirteen is
    // not a per-item obligation; what rots is the target rather than the oracle, and a dry run asks
    // only whether every planted edit still names code that is there. The expensive half is named as
    // debt rather than implied: no gate runs a campaign to completion, and none is scheduled to.
    why: "runs every mutant campaign's --dry-run and holds the thirteen against a floor, so a campaign that has stopped measuring what it names is a red run rather than a line somebody reads. 32 self-test cases, and the three campaigns of 2026-10-31 gained the flag in the same commit",
  },
  {
    file: 'check-no-audit-forks.mjs',
    state: ACTIVE,
    selfTest: true,
    // ADDED RATHER THAN FLIPPED, AND THE COMMENT TWO SECTIONS DOWN SAID WHY IN ADVANCE. No document
    // of the bundle writes a filename for this scan: WRM-01's mechanism says "a source scan" and
    // WRM-06's says "a second clause on the scan WRM-01's wave introduces". So `65bcadb` deliberately
    // left it with no AWAITED row, on ABI-03's precedent that a register inventing a name the design
    // never wrote is holding nothing against it, and recorded that the row would arrive ACTIVE in the
    // commit that chose the name. This is that commit.
    //
    // ITS LEDGER HAS A ROW ON THE DAY IT LANDS AND THAT IS THE DESIGN. WRM-01's deletion half went to
    // wave 10 by the user's decision of 2026-12-01, on a measurement that reversed the altitude
    // argument: the AI satellite's chain is the STRONGER of the two implementations, with eight
    // invariants closed over it that sol's primitive does not carry, so deleting it here would delete
    // the better one. The row makes that deferral visible instead of making the gate quiet, and the
    // ledger is held in both directions so it only shrinks.
    why: "WRM-06's and WRM-01's anti-fork scan, two clauses over `packages/` with sol excluded. Clause 1: no COLLECTION of audit destinations, meaning a Map, Set, array or Record of a member shape whose `write` takes an audit entry. The collection half is the whole distinction and it is the fix order's: a satellite is entitled to IMPLEMENT sol's published destination contract, and what WRM-06 forbids is a second REGISTRY of them, so a lone `write(entry: AuditLogEntry)` passes and a collection of that shape does not. Clause 2 is WRM-01's: no function computing a checksum over a previous-checksum parameter, in camelCase or snake_case, long or short. 21 self-test cases including both ledger directions. MEASURED ON ITS FIRST RUN over 664 files: clause 1 finds NOTHING, which is checkable rather than hypothetical now that four satellites exist, because the AI satellite's sinks are six per-domain `append(event)` writers into its own chain rather than a registry of off-box destinations; clause 2 finds exactly one, `packages/ai/src/audit/ai_audit_writer.ts`, which is the declared row. What it cannot do is what both invariants say: the clauses are name-shaped, so a chain calling its fields `digest` and `ancestor` is invisible, and neither clause is what stops a fork. Removing the reason to fork is, and these make the cheap version of it visible",
  },
  {
    file: 'check-audit-append-single-route.mjs',
    state: ACTIVE,
    selfTest: true,
    // WRM-03's scan, and its two rules are worth different amounts, which is the only reason this
    // comment is longer than the row.
    //
    // RULE 1 IS THE ONE WITH A SUBJECT THE COMPILER CANNOT SEE. The invariant's "why the pattern
    // becomes inexpressible" is that the service holds a writer rather than a model, which is true
    // of the service and says nothing about the next module: `auditAppendFunction` is published
    // machinery, so any module in sol could build its own thirteen-argument call and choose the
    // `seq`, the `checksum` and the `prev_checksum` itself. That writes a chained-LOOKING row which
    // `verify` reports `broken` at for ever, with every gate green and nothing for the compiler to
    // object to. The route is therefore three modules wide: the one that declares the name, the one
    // that installs it, and the writer.
    //
    // RULE 2 IS THE INVARIANT'S OWN MUTANT AND THE COMPILER ALREADY REFUSES IT. `TenantAuditLog.create`
    // is `never` on a per-tenant shared-plane model since ISO-02, so the mutant WRM-03 names does
    // not compile in this tree at all. The rule costs one regex and is kept for the day that
    // narrowing is loosened; it must not be read as the mechanism, which is what this paragraph is
    // for.
    why: "WRM-03's scan, three rules over `packages/sol/src`. Rule 1: the audit append function is reachable only from the three modules that play a role in its route, the one that DECLARES its name, the one that INSTALLS it and WRM-03's chain writer, so no fourth module can build its own thirteen-argument call and choose a position and a link the chain never agreed to, which is a row that verifies `broken` at that seq for ever with nothing for the compiler to say. It matches the qualifier, the exported constant AND the bare function name inside a string, because `rawQuery('SELECT * FROM sol_audit_append(...)')` is precisely the hand-rolled call the rule exists for. Rule 2 is the invariant's own mutant, a write through the MODEL, which ISO-02's narrowing already makes a type error: it is kept for the day that narrowing is loosened and is not the mechanism. Rule 3 holds the admitted set in the OTHER direction, so an admitted module that stops reaching the function is an exemption standing over nothing rather than a list that only grows, which is the ratchet every ledger here has. 16 self-test cases, the real package last. What it cannot do: a name assembled by concatenation is invisible, which the engine answers rather than this file, since the runtime role holds EXECUTE on the function and no privilege on the table; it reaches sol's own package and no further, so a satellite calling the function is WRM-01's subject; and it says nothing about a CORRECT caller passing a wrong `seq`, which the function's own re-read refuses with 40001",
  },
  {
    file: 'check-worm-writer-scope-seam.mjs',
    state: ACTIVE,
    selfTest: true,
    // FLIPPED FROM THE AWAITED ROW `65bcadb` WROTE ONE COMMIT AGO, and the decision that row
    // recorded in advance survived contact with the guard: the subject is `packages/sol/src` and not
    // the tests, because the invariant's own mutants need eleven constructions with a seam that is
    // deliberately not `solActiveScope` and a rule over the test tree would redden the witnesses it
    // exists to protect.
    //
    // RULE 1 IS THE INVARIANT'S OWN AND ITS CONSTRUCTION SUBJECT IS STILL EMPTY, which is declared
    // rather than left for the next reader. `packages/sol/src` holds no `new WormLedgerWriter`: the
    // writer is published and a host constructs it. So rule 1 cannot go red on a construction here
    // until WRM-03's second half makes `AuditLogService` hold one.
    //
    // WHAT CHANGED ON 2026-12-03 IS THAT IT NOW READS THE WRITER'S OWN FILE. The rule used to skip
    // that path entirely, because `WormLedgerWriterDeps` declares the field there and a
    // declaration's value matches the same pattern a construction's does, so the one file that
    // could hold a construction beside the declaration was the one file the rule did not read: an
    // exclusion keyed on a path rather than on the thing being excused, which is ISO-10's altitude
    // argument in miniature. WRM-03's first half found it, because the chain's mechanics are one
    // module with two subjects now and a SECOND declaration of the seam was reported as a
    // construction. The rule admits the type ANNOTATION by its own text instead, which cannot
    // appear in a value position since an arrow returning a type does not compile.
    //
    // RULE 4 IS THE ONE THE COMPILER CANNOT DO, and it is why this is not a placeholder. The
    // mechanism is that the seam is REQUIRED, which the compiler enforces at every construction and
    // never at the declaration: one `?` added to `activeScope` restores the carried hole in every
    // host at once, every construction still compiles, every test still passes, and the only thing
    // that moves is one character in a golden nobody must read as a security change.
    why: "WRM-07's scan, four rules over `packages/sol/src` and `packages/sol/tests`. Rule 1: a construction of `WormLedgerWriterDeps` inside sol passes the identifier `solActiveScope` and nothing else, so sol's own call sites cannot answer the question with a value they already hold; a local alias and a closure calling through are both reported, which is stronger than the invariant asks and is correct, since a wrapper may return anything. Rule 2 is about the MECHANISM rather than a spelling: `isCanonicalWormSeam` must compare with `===` against the single declaration of `solActiveScope`, because a check reading a function's name or a property a host could set reports canonical for a seam that answers anything, which is inert-guard form two one layer up from the echo this invariant is about. Rule 3 forbids the carried spelling `activeScopeTenantId` anywhere in sol including the tests, since it is dead in both directions and a spec reaching for it would be a spec of the hole. Rule 4 holds both deps fields REQUIRED, and reads the writer's file alone, which is why a second module declaring the seam optional is not rule 4's business. 23 self-test cases, each with its opposite beside it, three of them added on 2026-12-03 when rule 1 stopped excluding the writer's path and started admitting the type annotation by its shape: a second declaration passes, a construction in the writer's own file is judged, and a declaration whose return type is something else is not admitted. What it cannot do: a deps object assembled across statements is invisible to a property-position scan, which leaves which VALUE the field gets rather than whether it is there, and nothing here reaches a host's own package, which is the residue WRM-07 names and the doctor's identity line reports",
  },
  {
    file: 'check-worktree-eol.mjs',
    state: ACTIVE,
    selfTest: true,
    // IT SITS BESIDE THE CAMPAIGN GATE BECAUSE IT IS THAT GATE'S PRECONDITION, and the pairing is a
    // measurement rather than a tidy arrangement. The row above reads the WORKING TREE and anchors
    // mutants on multi-line text; on 2026-12-02 a Python text-mode write turned one of its targets
    // CRLF in its entirety, and it reported four LIVE mutants MISSING over code that was present and
    // unchanged, in a file whose own `git diff` was clean because `.gitattributes` normalises on
    // commit. Re-planted on 2026-12-02 with this guard in place, the pair behaves the way it should:
    // `check-mutant-campaigns` still says "4 target(s) absent" and this one names the cause in one
    // line, so the twenty minutes of diagnosis the first occurrence cost is now a sentence.
    //
    // THE SIBLING RULE IN CLAUDE.md SAYS NOTHING ENFORCES THIS AND THAT WAS TRUE OF THE PRACTICE AND
    // NOT OF THE PROPERTY. `git ls-files --eol` reports both sides of the comparison for one process,
    // so the rule is checkable even though the habit that violates it is not. Run over this tree the
    // first time it reported FIFTY files disagreeing with their own blobs, not the two the commit
    // before had repaired by hand: the class was forty-eight files wider than the repair, and among
    // them were this register, `wave-edits.json`, `raw-transaction.debt.json`, `platform_audit.ts`,
    // `package.json`, `package-lock.json` and `knip.json`. All fifty were re-materialised from the
    // index, which is a checkout rather than an edit and produces no diff at all.
    why: "every tracked file's working-tree line endings agree with the blob git holds for it, over `git ls-files --eol`. The subject is the tree and not the index, because the index is always right here: `* text=auto eol=lf` normalises on the way in, so a text-mode write that rewrites every line of a file is invisible to `git diff` and visible only to a scanner that reads the tree. A `-text` declaration is admitted BY NAME and not by a path allowlist, so WRM-08's byte golden is exempt because `.gitattributes` says so where a reader of that file sees it, and a second golden joins the exemption by declaring itself. The rule is symmetric, since an LF tree over a CRLF blob is the same hidden rewrite from the other side. A git that does not answer is exit 2 and never a pass, because \"I could not ask\" and \"the tree agrees\" are different answers. 16 self-test cases, two of them git's own output for this register verbatim, before and after the repair. What it cannot do: it compares endings and says nothing about content, so another kind of lossy rewrite passes here, and it reports the disagreement without naming its cause, since a text-mode write, an editor setting and a tool that rewrites a config are one row",
  },
  {
    file: 'check-plugin-capability-mint.mjs',
    state: ACTIVE,
    selfTest: true,
    // PLT-01'S GUARD FIELD IS UNSATISFIABLE AS WRITTEN IN THE WAVE THAT LANDS IT, which is why this
    // row exists rather than a scan with a shorter docblock. The field asks that the mint be called
    // from exactly the set of invocation sites derived from the builder surface, and its own
    // correction of 2026-09-15 then says the scan "cannot go green before" middleware and the
    // data-change subscriber are routed through the invoker too. `20-execution.md`'s wave 5 leaves
    // both "named as residue". A scan written to pass over that is the inert guard this bundle is
    // named after; a ledger is the third answer and it is the shape `raw-transaction.debt.json`
    // already has.
    //
    // THE SEAM SET IS DERIVED FROM THE DISPATCHER AND NOT LISTED HERE, which is the half that makes
    // the invariant's real property enforceable from today: a new callback type added to
    // `definePlugin` is neither routed nor declared, so it is red on its first run. A table in the
    // gate would be a second declaration of the builder surface, and the day the two disagreed the
    // gate would be measuring itself.
    //
    // ITS OWN SELF-TEST CAUGHT TWO DEFECTS IN IT AND THE SECOND IS THE ONE TO READ. The arm reader
    // matched `(case|default)` as TEXT, and every arm of the real dispatcher opens with
    // `const { default: Registry } = await import(...)`, so the destructuring was read as an arm,
    // the first seam lost its module to it and the seam kinds came back as one label and two nulls.
    // A switch arm is a statement at depth one; a binding pattern is not. The reader tracks brace
    // depth now and a case pins that. The first version also parsed `process.version` for a minor
    // number and refused Node 24.15.0 as too old, where every other guard here tests the PROPERTY
    // that makes the floor matter, `import.meta.main === undefined`.
    why: "PLT-01's scan, SEVEN rules over `packages/sol/src` with comments and string literals blanked, because every docblock in wave 5 names `pluginScope` in order to explain why it is gone and a text scan would report its own explanation. Rule 1 derives the seam set AND each seam's invoking module from `define_plugin.ts`'s `switch (entry.kind)`, by reading the stripped copy for structure and the raw copy for the string literals, which works because the blanker preserves offsets one for one; an unreadable dispatcher or an empty seam set is a violation rather than a quiet pass, which is `check-isthmus-pillar.mjs`'s failure mode and one this repository has paid for. Rule 2 holds every seam against `plugin-capability-mint.debt.json` in BOTH directions: routed-and-declared is red, unrouted-and-undeclared is red, and a row for a seam the dispatcher does not have is red. Rule 3 holds `enterPluginInvocation` to MINT_CALLERS both ways, because the mint and the entry are one act so a second caller is a second way to install a capability and a stale entry widens the allowed set for free. Rule 4 is `10-platform.md` section 5's acceptance by absence: `pluginScope` names nothing in code. Rule 5 is its other bullet, held literally: every `new AsyncLocalStorage<T>` has its `T` resolved to the interface it names and a `trusted` member on that interface is a violation. Rule 6 is the one failure the arrangement can still have: a routed module whose SECOND invoker call passes no `plugin` runs unattributed and installs no pin, which rule 2's once-per-module question cannot see. WHAT IT CANNOT DO: rule 5 cannot judge whether a differently spelled member is a trust flag in disguise, and PLT-01's block says in those words that the tenant-plane posture is one bit however it is spelled; what the rule holds is that the bit is derived from a declaration rather than decided once at scope entry. 53 self-test cases, and the rules were watched going red against the REAL package eight ways, each restored by the inverse edit. RULE 5 SURVIVED THE FIRST OF THOSE SIX and the repair is in the gate: its member reader read ONE interface body and stopped, so a `trusted` member planted on `PluginGrants` was invisible, `PluginCapabilities` being `extends PluginGrants` plus the brand. The split PLT-01 introduced to make the mint's annotation load bearing is exactly what hid the flag one `extends` away from the only place the rule looked, which is a gate reporting green over its whole subject. The reader walks the base list now, cycle-safe, and five cases pin it. RULE 7 EXISTS BECAUSE A PLANT SURVIVED THE WHOLE SUITE: dropping `name` from `registerTenantRequestMacro(entry, name)` in `define_plugin.ts` left every spec and every other rule green, because the macro attribution witness calls the installer directly and never the facade, and rules 2 and 6 read the seam's module and never the dispatcher that feeds it. So the identity could be lost at the one place every plugin's registration passes through. Rule 7 holds that a ROUTED seam's case body passes the name, one-directionally, because `capability` is declared unrouted and still threads its name for the boot-time trust gate. ITS FIRST VERSION DID NOT FIRE EITHER, and that is the fourth time in this wave a text matcher read this repository's own explanations as its subject: it read the RAW case body, and every arm of the real dispatcher carries a comment saying that it threads the plugin's name, so the word was there while the argument was not. The body is stripped now",
  },

  {
    file: 'check-coverage-denominator.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 10,
    why:
      "the coverage DENOMINATOR is the compiler's own answer and never a glob. The user's decision " +
      'of 2026-12-11 is that the floor in `packages/sol/.c8rc.json` does not move and the coverage ' +
      'rises to meet it, and pointing the lcov at that decision on 2026-12-12 found that part of it ' +
      'was unreachable by construction: 2596 of the 14687 uncovered lines, 17.7 per cent of the ' +
      'whole gap, sat in 18 modules TypeScript compiles to no runtime statement, `src/types/config.ts` ' +
      'being 978 source lines and 45 bytes of output. A floor of 100 over a ceiling of 95.81 is a ' +
      'gate nobody can satisfy. So those modules leave the denominator and this holds the list in ' +
      'BOTH directions, over every package carrying a `.c8rc.json`, which is DERIVED rather than ' +
      'named because the first satellite to acquire one has to be judged the same day. THE SUBJECT ' +
      'IS DERIVED FOR A MEASURED REASON: `src/types/**` was the obvious glob and it is wrong in both ' +
      'directions, since seven files in that directory DO emit code and six of the modules that emit ' +
      'nothing live outside it. Rule 3 is what makes the other two worth anything, because a later ' +
      '`src/health/**` would take 2484 lines out of the denominator and no derivation can judge a ' +
      'pattern, so a glob is one of four structural rows or it is red. THE DERIVATION READS A ' +
      'PROGRAM, not `build/` and not a per-file transpile: the transpile answered ZERO, because one ' +
      'file at a time has no type information and cannot elide an import used only as a type, so ' +
      'every type-only module kept an import line and read as live. The two readings that did work ' +
      'disagreed on two rows, which is how the set came out right, and both disagreements were the ' +
      'reader counting a comment as code. Since 2026-12-23 a published entry whose every statement ' +
      "is a re-export leaves too, derived from the package's own `exports` map, by the user's " +
      'decision that a spec importing seventeen barrels would buy the number and assert nothing. 28 ' +
      'self-test cases, the last of them the real tree, and ' +
      'three plants against the real config, the one that matters being a type-only module that ' +
      'GAINS a `const` while staying excluded, which would leave real code outside the measurement ' +
      'for ever with every gate green. ITS FIRST RUN FOUND TWO DEFECTS IN THE AI SATELLITE, which is ' +
      'the argument for deriving the package set: `packages/ai/.c8rc.json` excluded ' +
      '`src/config/define_config.ts`, which emits code, so a live module was outside that package\'s ' +
      'own 80 floor, and it excluded the pattern `src/types/**` over a directory the AI rebuild\'s ' +
      'wave 1 DELETED, a row that reads as a control and does nothing. WHAT IT CANNOT DO: it says ' +
      'nothing about whether the coverage that remains asserts anything, it does not read the lcov, ' +
      'so it cannot tell what the exclusions buy, and it cannot see a c8 pragma inside a source ' +
      'file, which is a second door into the denominator that nothing here holds',
  },

  // Runs here and in the per-wave line. It is NOT a lighter obligation: it passes or the run fails,
  // which is what closes the demotion route a closing round found, where moving a row out of
  // `active` with a sentence made the guard stop mattering.
  {
    file: 'check-api-report.mjs',
    state: CADENCE,
    selfTest: true,
    // ABI-08's stamp: the gate refuses to judge on a stamp its own self-test did not write over its
    // current module closure, and this row holds the stamp's case count against a floor that only rises,
    // since the gate alone would accept a smaller stamp written by a self-test that lost cases.
    stamp: 'check-api-report.stamp.json',
    floor: 198,
    wave: 'per wave',
    why: 'regenerates every golden through api-extractor and judges ABI-08 and ABI-09 with its canary first, so it needs a build and takes tens of seconds; its self-test takes ten minutes. `20-execution.md` section 5 also runs it per wave, and the api-extractor golden per item when the public surface moved',
  },

  // The second CADENCE row, and it is here for the same reason as the first: it runs the sol suite,
  // so it costs tens of seconds and `20-execution.md` section 5 runs it per wave anyway.
  {
    file: 'check-sol-test-floor.mjs',
    state: CADENCE,
    selfTest: true,
    wave: 10,
    why: "reads the kernel suite's declared floor BY NAME against `packages/sol/test-floor.json`, in both directions, because the suite exits 1 on every healthy run over five deliberate failures and this repository has twice paid for reading that code as a verdict: a probe of 2026-11-06 took it as a kill signal, and `ci.yml` took it as a verdict, so its `code` job died at the suite step and `npm run check`, the guard self-tests and `knip:deps` below it never ran at all, which left the whole guard register unreachable in CI on a healthy tree. A sixth failure is red, a declared failure that stopped failing is red, a hook failure is red, c8's own coverage refusal is red, and an exit code it cannot explain is reported rather than folded into the floor. The documented flake is declared separately, because a flake MAY fail and a floor MUST. **AND IT ONLY EVER WORKED BECAUSE THE SUITE ALWAYS FAILS, repaired 2026-12-12**: its reader returned `execFileSync`'s value on the success path and merged `stdout` with `stderr` only in the catch, while `runner_entries.ts` prints the entire summary through `console.error`, so a zero exit captured no tally at all and this gate would have answered \"the run printed no `sol test harness:` line, so it did not reach a clean end\" the day the floor emptied, which is a refusal naming the wrong cause. It reads both streams on every exit code now, through an injected `spawnSync` so the merge has a predicate, and a signal is reported as a signal rather than as a status of `null`. The defect was found by a scratchpad harness of mine hitting it, and measured on a real child: `execFileSync` hands back `OUT ` alone where `spawnSync` carries the tally. 16 self-test cases, and three plants against the real tree, since a self-test proves the predicate and only a plant proves the subject",
  },

  // The THIRD CADENCE row, and the reason it is cadence rather than active is the same one twice
  // over: it spawns twenty four suites, so it costs minutes, and what it judges is the cadence's own
  // completeness rather than a property of the packages.
  {
    file: 'check-design-self-tests.mjs',
    state: CADENCE,
    selfTest: true,
    wave: 10,
    why: "runs every `--self-test` the `design/` bundles ship and requires each one's suite to have RUN, which closes the half of the wave 8 finding that `check.mjs --guard-self-tests` cannot reach: that flag walks `guards.register.mjs`, whose rows are files in `scripts/`, so until 2026-12-11 no command in this repository spawned a design bundle's suite at all. Measuring it found `build-carry-manifest.mjs --self-test` red at 2 of 139, both failures the wave 8 shape of a case reading real committed data and asserting a number a later wave moved, and it found that EIGHT of the twenty five modules reading the flag had never been spawned by anything, seven of which passed, which is the good outcome and not the point: nothing could have said so. The subject is DERIVED by scanning for a module that BRANCHES on the flag, never listed from the documents, because twenty three files mention it in prose and spawning one of those exits 0 having run nothing. Rule 1 holds the census in both directions, rule 2 takes a non-zero exit, and rule 3 reads each run's OUTPUT against a measured floor, because rules 11 and 13 of check-evidence-corpus.mjs once read a child exit as proof a suite had run and a closing round deleted a whole `if (import.meta.main)` block with every gate green. A module under `_evidence/` is reported and NOT spawned, derived from its path: those are planting campaigns, and spawning `mutate-provenance.mjs` cost a damaged tree the hour this landed, leaving rule 12's own comparison replaced by `if (false)` in a tracked file. Twenty four self-test cases, two of them over the real tree",
  },

  // Here, and RED today, for a reason this row names and the run re-checks on every pass. When it
  // starts passing the run goes red and demands promotion, so this state only shrinks.
  {
    file: 'check-docs-code.mjs',
    state: AWAITING_SUBJECT,
    wave: 2,
    why: 'compiles every documentation fence against the built types and REFUSES when no fence imports @adonisjs-lasagna/*, in its own words "a broken extractor, not a clean docs tree". At 0.0.0 sol published one provider subpath and nothing a fence could import, so it exits 1 and `20-execution.md` section 5\'s "green over one row" is corrected in the wave-1 record. THAT REASON EXPIRED AND THE ROW DID NOT, measured 2026-12-10: sol publishes nineteen entries at 0.1.0, so the surface this row waited for has existed since the carry and what is still missing is a FENCE, in `docs/`, that imports one. The row stays red for the right reason now, and what closes it is documentation somebody writes, not a wave',
  },
  // Promoted from `awaiting-subject` by the commit that lands the carry, which is what that state is
  // for: it was RED by design over 522 census files and nothing landed, because the kernel's own gate
  // landed two commits AFTER its carry and finding 3 of `WAVE-2-2026-10-31-the-carry.md` is what that
  // cost, a carried security guard altered with every gate in this repository green.
  //
  // THREE DEFECTS IN ITS OWN INSTRUMENT WERE FOUND BY WATCHING IT, and they are the reason this row
  // does not say the gate was written and passed. A deletion was recorded as a pair replacing text with
  // the EMPTY STRING, and reversing that splits the body into its characters and inserts the deleted
  // line between every one of them, so rule 1 printed a hash nobody could read; the pair now carries
  // enough context that the new text is not empty, and both the gate and the writer refuse an empty
  // one. A single-destination statement took a shortcut that kept the frozen clause, which left a
  // renamed symbol naming a class no entry publishes while its specifier pointed at the entry that
  // does. And a rule 6 that forbade a new text occurring twice reported two real files on its first
  // run and was wrong about both, since a file with a `declare module` and an `import` of one entry
  // carries the re-pointed specifier twice and reversing both is exactly right. That one was withdrawn
  // rather than weakened: rule 1 is the control, and a diagnostic that invents failures is worse than
  // none.
  //
  // WATCHED FAILING AGAINST THE REAL TREE, three ways, each restored by the inverse edit rather than by
  // `git checkout --`, because the carry it sits on was uncommitted: a line appended to a carried body
  // turned rule 1 red naming the file and both hashes, deleting a carried file turned rules 1 and 4
  // red, and relabelling the provider's `rewritten` row as `carried` turned rule 5 red saying the
  // rewrite reaches past a specifier.
  {
    file: 'check-ai-carried-diff.mjs',
    state: ACTIVE,
    selfTest: true,
    why: "the AI satellite's carry, held rather than merely reversible: it reverses every ledger row's recorded rewrites on the landed body and demands the frozen blob id back, judges the verdict word against the rewrites it describes rather than accepting it, and holds the census against the ledger in both directions. 522 rows, 477 carried, 38 rewritten and 7 regenerated, which is what the carry measured and what this row said was 516 and 6 from the day it was written. Rule 5's unearned arm EXEMPTS a reason whose whole subject is the specifier, `entry-split`, `package-identity` and `test-kit-home`, because which published entry an import names lives inside the specifier string, so such a row is specifier-only by construction; two rows were passing that arm only because Prettier re-wrapped their clause, which wave 1's move made visible. Rule 6 is walked ALONG the reversal rather than against the raw landed body, since `reverse` runs the pairs last-first precisely because one pair's new text can sit inside another's. Rule 6 also SKIPS a row a later node declared, which D1-I1 measured the need for: the document pins `70cd53a` and wave 1 APPENDED move pairs to 175 rows afterwards, so for a declared row there is no body where every pair holds, and reading the landed one reported two true pairs per file as inventions while reading the tree reported 24 across ten of node B1's rows. What that leaves unchecked is wave 1's own pairs on declared rows, which `check-rename-only.mjs` proves over its closed range. Rule 7 widens when it is given `--corpus <dir of the repository at e861abd>`, or SOL_FROZEN_CORPUS, and prints NOT RUN without it; rule 8 refuses with exit 2 rather than a NOT RUN when a declared later edit names a commit this repository does not hold. A ROW MAY PIN ITS OWN `landedCommit`, validated as strictly as the document's so a short sha is a refusal and not a silent fallback, because one name cannot serve declarations made at different times: node B1's 37 rows ran before the move and their edit started from `70cd53a`, while D1-I1's eleven started from wave 1's end, and `src/index.ts` is the row that proves it, reversing its 72 pairs to `6e691e01` from the carry's body and to the frozen `3961d96e` from `c680201`",
  },

  // Not guards. A `tool` row may not be named like a guard, so the state cannot be used to park one.
  { file: 'check.mjs', state: TOOL, why: "this register's runner" },
  { file: 'guards.register.mjs', state: TOOL, why: 'this register' },
  {
    file: 'gate.mjs',
    state: TOOL,
    why: 'the narrow per-item build and typecheck, run as `npm run gate -- sol`',
  },
  {
    file: 'read-jsonc.mjs',
    state: TOOL,
    why: 'a JSON-with-comments reader shared by the guards that read tsconfig files',
  },
  {
    file: 'lib/tracked-files.mjs',
    state: TOOL,
    why: "the tracked-file reader twelve of the AI's guards take their corpus from, carried with them from the frozen monorepo's scripts/lib/. It is the one module in scripts/ that is neither a guard nor named like one, and it is worth a reader's time for one reason: it REFUSES an empty corpus rather than returning one, in its own words because a scan with an empty corpus reports success having read nothing. That refusal is what made the twelve say so out loud on their first run here, when packages/ai was not yet tracked",
  },
  {
    file: 'abi-judgement.mjs',
    state: TOOL,
    why: "ABI-08's judgement by declaration and ABI-09's scan, which check-api-report.mjs runs and its stamp digests",
  },
  {
    file: 'abi-fixtures.mjs',
    state: TOOL,
    why: "the hand-written packages check-api-report.mjs's self-test plants its defects in and its canary judges before every run",
  },

  // Awaited: the subject arrives with the wave named.
  //
  // THREE OF THE FOUR ABI RULES WITH A NAMED SCANNER HAVE NO FILE, and until 2026-10-31 this register
  // said nothing about any of them, which is what the carry's section G owed. ABI-01 and ABI-02 are
  // `check-api-entry-coverage.mjs` and `check-api-report.mjs` above. ABI-04 and ABI-05 are the two rows
  // below, by the names `03-abi.md` writes.
  //
  // ABI-03 HAS NO ROW ON PURPOSE, and the absence is the honest shape rather than a gap in this list.
  // Its Mechanism names "a scan over every golden for identifiers resolving outside sol's own module
  // graph" and names no file, in any document of the bundle, so a row here would be this register
  // inventing a filename the design never wrote and then holding nothing against it. What ABI-03 owes
  // first is its own name, which is an edit to an invariant body and therefore a record with a
  // behaviour-only closing round; its missing Guard field is already declared debt in
  // `invariant-debt.json`. Worth knowing meanwhile: the leakage of a type from a package sol does NOT
  // declare is refused today, by ABI-01's rule over the import lines of the shipped declarations in
  // `abi-judgement.mjs`. What has no scan is the other half, a type from one of the five packages sol
  // DOES declare, `@opentelemetry/api`, `bentocache`, `bullmq`, `opossum` and `luxon`, which is
  // precisely ABI-03's allowlist and precisely its subject.
  {
    file: 'check-abi-demand.mjs',
    state: AWAITED,
    wave: 11,
    why: "ABI-04's scan: it runs abi-demand.mjs across the workspace and fails when a published symbol has no importer and no @publishedFor tag. RE-MEASURED 2026-11-11: the first consumer HAS arrived, which is what this row said it was waiting for, and one consumer is not the workspace it needs. The AI satellite imports 81 distinct names over 241 statements against a published surface of more than six hundred symbols across nineteen entries, so a run today would report the hundreds this one consumer happens not to reach and would say nothing about whether any of them is unused. The row's wave stands: what it wants is the consumers, plural, and the next arrive with wave 10's satellites",
  },
  {
    file: 'check-stub-render.mjs',
    state: AWAITED,
    wave: 2,
    why: "renders every stub through AdonisJS's Stub class; sol's `configure` and its stubs are carried in wave 2",
  },
  {
    file: 'check-migration-order.mjs',
    state: AWAITED,
    wave: 3,
    why: "guards a migration that runs before the table it needs; sol's first migration is wave 3's, under ordering 11",
  },
  {
    file: 'check-doc-paths.mjs',
    state: AWAITED,
    wave: 2,
    why: 'reads the docs/{start,guides,reference}/ tree; wave 1 creates one reference page and wave 2 is where the surface worth documenting arrives',
  },
  {
    file: 'check-docs-tables.mjs',
    state: AWAITED,
    wave: 2,
    why: 'every markdown table row in docs/ must match its header; same tree, same wave',
  },
  {
    file: 'check-positioning.mjs',
    state: AWAITED,
    wave: 2,
    why: 'pins the PostgreSQL-only and AdonisJS-only decisions against the prose that states them, and that prose arrives with the documentation tree',
  },
  {
    file: 'check-stability-versions.mjs',
    state: AWAITED,
    wave: 2,
    why: 'carried and run on 2026-09-20 against wave 1: green on the matrix row itself, red for want of .github/SECURITY.md and four docs/reference pages it requires, plus a README stability badge. Those pages are wave 2 work and writing five empty ones to make a gate green is the habit this repository exists to remove',
  },
  {
    file: 'check-readme-links.mjs',
    state: AWAITED,
    wave: 2,
    why: 'checks package README links in the two contexts the docs build never sees; the README grows a surface to link to in wave 2',
  },
  {
    file: 'check-readme-counts.mjs',
    state: AWAITED,
    wave: 2,
    why: "pins the structural counts a package README advertises; sol's README advertises one entry point today and the counts start in wave 2",
  },
  {
    file: 'check-contributing-gates.mjs',
    state: AWAITED,
    wave: 2,
    why: 'asserts CONTRIBUTING.md documents the blocking CI gates honestly; this repository has no CONTRIBUTING.md and its content is this register, which wave 1 is what created',
  },
  {
    file: 'check-community-health.mjs',
    state: AWAITED,
    wave: 2,
    why: 'the GitHub community-health files, which arrive with the documentation tree',
  },
  {
    file: 'check-corpus-pathspecs.mjs',
    state: AWAITED,
    wave: 2,
    why: 'no source scan may ask git for its corpus with a `**` pathspec; the scans it polices are carried in wave 2',
  },
  {
    file: 'check-isthmus.mjs',
    state: AWAITED,
    wave: 2,
    why: "reads the Isthmus registry's two single-source modules; `09-isthmus.md`'s registry is carried in wave 2",
  },
  {
    file: 'check-tenant-statuses.mjs',
    state: AWAITED,
    wave: 2,
    why: 'pins the tenant lifecycle status space across the places that re-declare it; the vocabulary is carried in wave 2',
  },
  {
    file: 'check-backoffice-isolation.mjs',
    state: AWAITED,
    wave: 4,
    why: "the cross-tenant guard over backoffice models, which is wave 4's subject",
  },
  {
    file: 'check-plugin-permissions.mjs',
    state: ACTIVE,
    selfTest: true,
    // PLT-02's scan, and the AWAITED row it replaces understated its own subject. That row said "a
    // satellite's declared plugin permissions stay coherent between the two places they live", which
    // is rule 1 of five: once declaring a permission is what GRANTS it, coherence between two files
    // is the cheapest thing to hold. The row also pointed at a file the carry manifest placed at
    // `src/sdk/plugin_permissions.ts`, while three committed documents and
    // `plugin_doctor_service.ts` named this guard in the present tense and deferred two whole rules
    // to it; the guard itself was never carried.
    why: "PLT-02's scan. 51 self-test cases, and the two that found something on the real tree: rule 2 is RED on the AI satellite before this wave fixes it, because it declares a `schedules` section and declared no permissions in either place, and rule 4 reds a grant written as a literal where the mint's annotation cannot. Rules 3, 4 and 5 were each watched red against a plant on the real tree, and the two ratchets are held in BOTH directions so mediating egress has to lower a ceiling in the same diff",
  },
  {
    file: 'check-plugin-keys.mjs',
    state: ACTIVE,
    selfTest: true,
    // THE MODULE IT POLICES NAMED IT IN THE PRESENT TENSE, which is why this row was worth closing
    // rather than re-measuring. `jobs/unpublished/plugin_keys.ts` opens with "Both are
    // `lasagna.`-namespaced, so the `check-plugin-keys` guard fails the build if either literal is
    // constructed anywhere else", and no such guard existed: a load-bearing docblock claim naming a
    // control by filename with nothing behind it. No document in this bundle names the guard at all,
    // so what it holds was decided by measuring the tree rather than by reading a block.
    why: "the plugin platform's scheduler identifiers, in five rules. 34 self-test cases. Rule 1 holds each namespaced literal to one home with COMMENTS stripped and STRINGS kept, which is the opposite of every other scan here and is forced by the subject: the home module's own docblock names both literals in prose, so a raw read finds two of each at home and a strip that blanked strings would find none anywhere. Rule 2 is the half rule 1 cannot see, since a tick job named `lasagna.TenantSchedulerTick2` passes rule 1 cleanly and leaves the schedule pointing at a job no worker registered. Rule 3 holds the brand on each builder's parameter, which is the whole of the module's claim that a raw string cannot reach an id. Rule 5 partitions the module's exports into policed and declared-unpoliced, so a NEW builder is red until somebody decides",
  },
  {
    file: 'check-no-silent-catch.mjs',
    state: ACTIVE,
    selfTest: true,
    // THE AWAITED ROW ASKED FOR A BAN AND A BAN WOULD HAVE BEEN REVERTED IN A WEEK. Measured over the
    // derived subject: seven of the catches on these seams do not answer and all seven are the
    // correct posture, three of them load bearing. So the rule is not "no empty catch": it is that a
    // catch either answers or is a row with its reason, which is the shape
    // `isthmus/no_silent_guard_allowlist.ts` already has one directory over.
    why: "a catch on the plugin-platform seams answers or declares why it does not. 33 self-test cases. THE SUBJECT IS DERIVED FROM THE DISPATCHER by importing `seamTable` and `resolveSpecifier` from check-plugin-capability-mint.mjs rather than parsing the same switch twice, so a NEW seam's module joins the subject with no edit. An answer is a throw, a named reporter, or a RETURNED value carrying its reason, which is the third shape a callee vocabulary cannot see: `capability_requirement.ts` returns `{ kind: 'absent', because: ... }`, an absence that carries its reason, which is the opposite of the R6 habit and would have been punished by a cruder rule. Four of the seven admitted rows are not plugin code at all, because the subject is the MODULE the dispatcher imports and `request_macros.ts` brings its tenant-resolution helpers with it",
  },
  {
    file: 'check-extension-contracts.mjs',
    state: AWAITED,
    wave: 6,
    // THIS NAME IS IN NO DOCUMENT, measured on 2026-11-11 while wave 6 closed. CTR-06 names
    // `check-extension-registries.mjs`, which landed, and no CTR block mentions this filename at
    // all. The contract-version check it describes is not missing either: it is the fourth of the
    // four uniform checks inside `ExtensionRegistry.assertRegistrable`, through
    // `assertContractCompat`, and the gate that landed holds every first-party surface against that
    // method in both directions with a floor. So this row is kept AWAITED rather than flipped or
    // deleted, because deleting it would lose the question and flipping it would point a document's
    // name at a file that answers a different one. What it is still owed is the half CTR-06's own
    // altitude field asks for and this wave did not take: a declared contract VERSION per surface
    // rather than an optional override, which is a decision about the published surface.
    why: "every surface hosting third-party extensions declares a contract version; `12-contracts.md` is wave 6. The filename appears in no numbered document: CTR-06's gate is `check-extension-registries.mjs`, which is ACTIVE below",
  },
  {
    file: 'check-peer-ranges.mjs',
    state: ACTIVE,
    selfTest: true,
    // CTR-01's scan. This row was AWAITED with `wave: 6` from the day the register was written,
    // which is the register working as designed: a guard a document names before it exists carries
    // a row saying which wave brings it, and the wave has arrived.
    //
    // ITS SIXTH RULE CLOSED A GAP WAVE 6 LEFT OPEN FOR EXACTLY ONE COMMIT. The breaker landed its
    // adapter on 2026-11-10 behind a lazy `import('opossum')` with a `.catch(() => null)`, and
    // turning that into a static top-level import left the typecheck clean, the suite at its exact
    // declared floor and all nineteen goldens byte-identical, because the package is installed here
    // and the type position does not move. Rule 4 cannot see it either, since the package IS
    // declared. So the lazy half of CTR-02's statement rested on review until this rule existed.
    //
    // ITS FIRST REAL RUN FOUND A FACT NO DOCUMENT HERE HAD WRITTEN DOWN. Four job modules do
    // `class X extends Job<...>` from `@adonisjs/queue`, and a base class cannot arrive through a
    // lazy import, so that package is optional for the PACKAGE and required for the `/jobs` ENTRY.
    // Nothing in `peerDependenciesMeta` can express that, so it is declared in LAZY_EXCEPTIONS with
    // the consequence spelt out: a host without it loses one entry and keeps every other one.
    why: "CTR-01's scan, six rules: `dependencies` is {}, every declared peer is a devDependency so both postures of a contract can actually be run, the optional set is coherent and luxon is not in it per CTR-03, no undeclared specifier under sol's source, the `@opentelemetry/api` literal is a violation declared or not, and an optional peer is reached only by a lazy `import()` carrying a `.catch` and only from `src/adapters/`. Specifiers come off the TypeScript parse tree and never off a grep, because four files in this package name a third-party package in PROSE on purpose in order to explain why it is absent. Five declared exceptions, held both ways. 59 self-test cases",
  },
  {
    file: 'check-tenant-cache-reads.mjs',
    state: ACTIVE,
    selfTest: true,
    // CTR-09's door, which its own mechanism field named and no register row anticipated. That
    // block is explicit that this residue cannot be closed with types and that a contract is a door
    // rather than a wall, so the scan IS the mechanism, and the module states the honest bound: a
    // namespace assembled at runtime is reached by nothing here.
    //
    // THE OBVIOUS SUBJECT DOES NOT SURVIVE THIS TREE, which is why the rules are aimed elsewhere.
    // CTR-09 says "any tenant-prefixed namespace", and measured on 2026-11-10 `'tenant:'` opens the
    // name of every ace command sol ships and `'tenant_'` opens `tenant_audit_logs`, `tenant_id`,
    // the breaker's circuit label and the configured queue prefix. A rule over either literal would
    // report dozens of lines with nothing to do with a cache, and the cheap repair would be
    // renaming a command.
    //
    // THREE OF ITS OWN DEFECTS CAME OUT OF ITS FIRST REAL RUN and each has a case now. `name in
    // WITHDRAWN` walks the prototype chain, so `constructor` read as a withdrawn cache spelling
    // with `function Object() { [native code] }` printed as its reason. The walk reached `build/`
    // and a leftover `.tmp-provider-wiring-<pid>/app/node_modules/` holding a VENDORED COPY of
    // pre-change sol, so it judged its own emitted output and a snapshot of its own past as
    // unmigrated source. And the message printed the receiver including the member, reading
    // `getCache().namespace.namespace(`.
    why: "CTR-09's workspace scan, three rules off the parse tree: no `.namespace(` call outside the cache adapter, the five spellings wave 6 withdrew stay withdrawn as a ratchet that only tightens, and `TENANT_CACHE_PREFIX` has exactly two production readers, the contract that declares it and the adapter that applies it, held in BOTH directions so the adapter dropping its own read is a violation too. Tests are out of subject on purpose, because a case asserting the prefix is what makes rule 3 worth anything. 36 self-test cases",
  },
  {
    file: 'check-extension-registries.mjs',
    state: ACTIVE,
    selfTest: true,
    // CTR-06's scan, and the only part of CTR-06 this wave takes. The reason is a PREMISE of that
    // block that is false against this tree, measured on 2026-11-11: it opens with "Today
    // `assertRegistrable` appears in no barrel and no golden, so a satellite ... cannot name the
    // check", and `assertRegistrable` IS in the golden at `etc/sol.sdk.api.md:123`, as a protected
    // member of the published `ExtensionRegistry`. That sentence was true of the package sol
    // replaces; wave 2's carry published the base class from `/sdk` and demand 47's "nameable" half
    // came with it. So `defineExtensionRegistry` and the `RegisteredExtension` brand are NOT here:
    // their reachability argument is that sol's seven registries become the factory's first
    // consumers on the landing commit, which is a conversion of seven carried bodies resting on a
    // premise this run falsified, and that is the user's decision rather than a scan's.
    //
    // WHAT IS LEFT IS THE HALF THAT STILL BITES, in CTR-06's own words: "It also replaces
    // `protected` as the boundary, which is the weaker half of today's shape: a subclass can
    // override `register` and never call the check, and nothing observes that." This gate is that
    // observation.
    //
    // IT WAS GREEN OVER NOTHING ON ITS FIRST RUN and the floor is why it cannot be again. The
    // predicate looked for a class declaring its own `Map` and writing into it; sol's seven
    // registries declare no map at all, because `entries` is `protected readonly` on the base. So
    // zero subjects were examined over 399 files and the run printed that every surface routes
    // through the check, which is the R6 shape produced by the gate written to refuse it. A class
    // extending the base is now a surface whatever its body looks like, and `SURFACE_FLOOR` is held
    // at seven.
    why: "CTR-06's workspace scan. Its predicate is narrow because CTR-06 says the obvious one is unusable: \"a class with a `register` method\" is red from birth against every AdonisJS service provider, three of them named by anchor in `00-foundation.md` section 3. So a subject is an exported class that either extends `ExtensionRegistry` or keeps its own name-keyed map and writes into it, and a subject that does neither extend the base nor call `assertRegistrable` is a violation. The false-positive class is declared in the module's own header rather than discovered later, in ABI-04's way: a cache or an index keyed by a name looks identical from outside, and the escape is a one-line `@sol-not-an-extension-surface` marker that must carry a reason, held in both directions so an escape answering for nothing is red. `SURFACE_FLOOR` is 7, because the subject is DERIVED and a predicate that stops matching turns the rule off in silence. 34 self-test cases",
  },
  {
    file: 'check-seam-redeclaration.mjs',
    state: ACTIVE,
    selfTest: true,
    // CTR-05's scan, held by this row because CTR-05 declares no `Anchors` field either.
    //
    // WHAT THE COMPILER DOES AND THIS DOES NOT. After CTR-05 the invoker takes
    // `(run: ExtensionRun) => Promise<ExtensionResult<T>>`, so a seam field whose body returns
    // `Promise<T>` cannot be filled with it. Compiled against the real package on 2026-11-11:
    // TS2328 for the ledger's own narrow spelling, TS2322 for the one that drops the parameter
    // outright, and the same fill COMPILES when the field is spelt `RunExtension`, which is the
    // null arm. This gate is only for what that cannot reach.
    //
    // PREDICATE 2'S SUBJECT IS NARROWED FROM CTR-05'S WORDING, with the reason in the module. The
    // block says "outside sol's own source", which in a one-package repository is an empty subject
    // and therefore the shape this bundle is named after. Here it is every `src/` module except the
    // one that mints, which means the same thing once satellites arrive and additionally refuses a
    // second mint growing inside sol. The mint's absence is itself a violation, so moving it is a
    // declaration rather than a silent switch-off.
    //
    // ITS FIRST REAL RUN FOUND NOTHING, which is worth recording as a measurement rather than as a
    // success: sol declares no hand-written callback seam today, so predicate 1's live subject is
    // the satellite that has not been carried, and predicate 2's is sol's own future.
    why: "CTR-05's workspace scan, the two predicates that block names and no more, both off the parse tree. Predicate 1 is structural and NOT keyed on a member name, which CTR-05 asks for in those words because a member called `runner` or `withDeadline` is the same defect: an object-type member whose annotation is a function type whose first parameter is itself a function type, rather than a reference to `RunExtension`. A method signature is out of subject, being nothing a satellite fills. Predicate 2 refuses any assertion whose target names `ExtensionResult`, single or double, since the brands are type-level `unique symbol`s and step 0c of the audit observed that one `as` over an object literal compiles; only the minting module may assert, and its absence from the judged set is a violation. Neither predicate reaches a body that completes with a run captured from an enclosing invocation, which CTR-05 states first and leaves without a control. 27 self-test cases",
  },
  {
    file: 'check-error-codes.mjs',
    state: ACTIVE,
    selfTest: true,
    // CTR-07's scan. Like CTR-04's and CTR-09's, this row holds it rather than an anchor, because
    // CTR-07 declares no `Anchors` field.
    //
    // IT IS A BOUNDARY AND NOT THE COUNT RATCHET CTR-07 PREDICTED, which is a divergence in the
    // invariant's favour. That block calls the scan "honestly weak on its own, in the way ISO-03 is
    // weak: a ratchet on a count rather than a boundary". Measured on 2026-11-11 the tree admits
    // better: 39 code declarations and exactly four stray literals, three of them Lucid's and one a
    // second mention inside the module that declares it. So the floor is zero rather than 39 and a
    // stray names its file.
    //
    // ITS SECOND RULE IS THE ONE THE COMPILER COULD NEVER HAVE HELD. CTR-07's mechanism is
    // `static readonly code: SolErrorCode` on each class, which catches a code the array lacks. It
    // cannot catch the reverse, an array member no class raises, which is a published promise about
    // a failure sol cannot produce and is exactly what deleting a class leaves behind.
    //
    // WHAT THIS WAVE DID NOT TAKE, and the reason is a measured cost. The per-class annotation is
    // not applied: 29 of the 37 declaring modules are carry landing rows, so a one-token edit would
    // owe 28 new `wave-edits.json` declarations carrying the same sentence 28 times. It stays worth
    // adding and costs nothing to add later, because `satisfies` preserves the literal type and
    // moves no golden, and until then rule 1 holds that direction.
    why: "CTR-07's workspace scan, four rules off the parse tree. Rule 1: every `code` property initialised with a code-shaped literal, static or instance, names a member of `SOL_ERROR_CODES`. Rule 2, the direction no annotation reaches: every member is declared by at least one class, so the array cannot promise a failure nothing raises. Rule 3: no code-shaped literal outside the module that declares it, which is the residue the importable array exists to remove and which will name the AI's two retyped literals the day it carries in; a module may repeat its own code, which is the `super()` case. Rule 4: three Lucid codes sol only ever CATCHES are held OUT of the array in both directions, because publishing another package's code as sol's own is a promise about somebody else's failure that goes stale in silence. The vocabulary module is skipped on purpose, being where the codes are spelt. 37 self-test cases",
  },
  {
    file: 'check-sol-contract-consumers.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 7,
    // BND-02's gate, written with MTR-04 because MTR-04 names it as its own guard and the thing it
    // guards against is already in this repository to look at. `LasagnaCapabilities` is declared
    // empty, has no first-party provider, and no gate anywhere notices; `14-metering.md`'s honesty
    // bound says plainly that a contract in the kernel with no implementation is that shape, and
    // names three things that distinguish the metering rail from it. Two were landed by the two
    // commits before this one: a runtime parser beside the type rather than only types, and named
    // consumers that exist. This row is the third.
    //
    // THE SUBJECT IS THE TAG AND THAT IS BND-02'S HOLE, NOT THE GATE'S. Its mechanism is "each
    // contract module carries a `@consumers` tag", so a contract that never got one is invisible
    // here. T2 is a judgement in a table of `02-boundary.md` section 4, and nothing in the source
    // derives it: a gate that tried would be inventing the classification it then checked. What
    // rule 5's floor buys is that deleting the tag from the only contract carrying it is red,
    // which is otherwise the quietest way to pass.
    //
    // WATCHED FAILING AGAINST THE REAL TREE AND NOT ONLY AGAINST FIXTURES, three ways, each
    // restored by the inverse edit: a consumer re-pointed at a file that does not import the
    // entry, a consumer named at a path that is not on disk, and the tag itself deleted.
    why: "BND-02's gate, five rules, subject set driven by the `@consumers` line comment rather than by a TSDoc tag because `@published-for` already measured what an illegal one costs. Rule 1 refuses a line that is not exactly `<package> <path>`, so a typo cannot retire a consumer quietly. Rule 2 holds the named package against the real workspaces and the named file against that package's directory. Rule 3 is the one that fires when a consumer is deleted. Rule 4 resolves the import off the TypeScript token stream against an entry specifier DERIVED from `entry-directories.json` and `package.json`, so the specifier in a comment or a string is not an import and there is no second list of entries to drift. Rule 5 holds the contract count against CONTRACT_FLOOR in both directions, because a gate green over zero subjects is exactly the absence this one exists to report. RULE 6 WAS ADDED BY A MUTANT THAT SURVIVED, and it is the rule BND-02's own mutant asks for: the first five counted contract MODULES, so deleting the row naming the only IMPLEMENTOR of two left the module tagged, the other row resolving and every rule green. It now holds each contract's consumer count against CONSUMER_FLOORS in both directions, which is the shape anchor-debt.json and contract-debt.json already have. What it cannot tell is written in its docblock: it holds the EDGE between two packages and not a use of the contract's NAME, because a consumer may name it in a `Pick`, in an `implements` or only in a type position. 33 self-test cases, the last three over the real package",
  },
  {
    file: 'check-bounded-reads.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    // EGR-01's scan, and the row says what the scan IS rather than what the invariant first called
    // it, because the two differ. EGR-01 originally put the ceiling in a caller-side helper and
    // described this scan as "what makes the parameter unavoidable, since the response object is a
    // standard `Response` and its methods cannot be removed". The audit of 2026-09-14's finding 27
    // moved the ceiling into the transport's data loop and made `maxBytes` REQUIRED, so the
    // COMPILER is what makes it unavoidable now and this scan protects the second layer. A guard
    // described as the primary control while acting as a backstop is how a weak mechanism comes to
    // be read as a strong one, so the docblock says which is which.
    //
    // WHAT IT BUYS, narrowly: a reader that buffers has a ceiling of its own and `.json()` takes no
    // number at all, so a site reading that way has silently adopted whatever the dial passed; and
    // `readBounded` would otherwise be a helper nobody calls, which is the R4 shape. It found
    // exactly ONE violation on its first run over the real workspace, the OpenAI-compatible
    // embedding provider's `await res.json()`, which is the site `FIXORDER.md` names when it says
    // the buffered path "leaves OpenAICompatibleEmbeddingProvider.embed OOMing on a 2 GB 200". It
    // was converted rather than declared, because a ledger whose first row is the defect the gate
    // was built for is a gate that has conceded before it started.
    why: "EGR-01's scan over `packages/*/{src,providers}`, off the parse tree and never a grep, because this gate's own docblock and `safe_fetch.ts`'s both name all three buffering methods in prose and a text match reports its own explanation. It refuses `.arrayBuffer()`, `.text()` and `.json()` with no arguments on a receiver spelled like a response, outside the helper module that IS the second layer, and holds DECLARED_BUFFERED_READS in both directions so a declaration whose call has gone is red too. The exception list is EMPTY and the emptiness is the measurement. What it cannot tell is written in the docblock: it judges the CALL and not the data flow, so a response that never came from `safeFetch` is refused too and an alias it cannot follow is admitted, which is the same bargain `check-no-raw-transaction.mjs` struck on its own seam. 17 self-test cases, the last over the real workspace",
  },
  {
    file: 'check-egress-predicates.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    // EGR-03's scan. The row exists to say what the SUBJECT is, because that is the whole mechanism
    // and it is the half a reader would otherwise assume: the list of names is read off
    // `safe_fetch.ts`'s own import declaration, so a predicate added to the guard tomorrow is in the
    // subject tomorrow with no edit to this gate. A hand-written list of names here would be a second
    // copy of the import list, which is `01-diagnosis.md`'s condition four and exactly the shape wave
    // 8 found in `check-ai-invariant-7.mjs`: a rule pinning a spelling goes red on a refactor and
    // green on the defect.
    //
    // RULE 3 IS THE ONE WORTH READING AND IT IS NOT ABOUT NAMES. The barrel publishes `url.ts` with
    // `export * from './url.js'`, which is why a new predicate arrives already covered, the same
    // property EGR-06's gate gets from reading the `exports` map rather than a copy of it. Replace
    // that star with a named list and every other rule still passes while the property they rest on
    // is gone, so the star is held directly. RULE 4 is here because an empty subject reads green: if
    // the import declaration is renamed or split the derivation yields nothing, and a gate judging
    // nothing exits 0 with a cheerful line, which is `check-no-audit-forks.mjs`'s wave-8 defect.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, restored by the inverse edit: `isQuarantinedUrl`
    // declared unexported in `url.ts` and added to the guard's import list turned rules 1 and 2 red
    // together, which is EGR-03's own mutant field, and the restore went green over 3 predicates and
    // 1 type.
    why: "EGR-03's scan, whose subject is DERIVED from `safe_fetch.ts`'s import of `./url.js` off the parse tree and never from a list of names. Rule 1 holds every value binding against the `/egress` golden and rule 1's type half holds the type bindings apart, because a published signature naming an unpublished type is ABI-08's class and `resolvePinnedHttpsTarget` returns one on this seam. Rule 2 holds that `url.ts` itself exports the name, so the barrel's star can reach it. Rule 3 holds the star line, which is what makes the other rules self-maintaining. Rule 4 refuses an EMPTY derivation rather than passing over it. There is no allowlist and no ledger, because a row could only ever say 'this predicate the guard branches on is not published', which is the violation. What it cannot tell is in the docblock: it judges the golden rather than what node resolves, leaning on `check-api-report.mjs` for that, and it says nothing about the eight predicates `url.ts` publishes that the guard does not import. 15 self-test cases, the last two over the real package",
  },
  {
    file: 'check-policy-matrix.mjs',
    state: ACTIVE,
    selfTest: true,
    // CTR-04's gate, named by four committed documents before it existed and, like CTR-09's two
    // scans, held by this row rather than by an anchor: CTR-04 declares no `Anchors` field at all.
    //
    // IT IS NOT THE ONE RULE IT WAS SPECIFIED AS, and the measurement is why. CTR-08 says this
    // script "gains one narrow rule, that a matrix row's posture cell is a member of the array,
    // which is all a derivation over that column can honestly buy", which is true OF THAT COLUMN.
    // But the script did not exist, so CTR-04 writes all of it, and the other three artefacts
    // CTR-04's own statement names are on disk and machine-readable: the contracts, the adapters and
    // `peerDependenciesMeta`. Holding the matrix against those is what catches CTR-04's actual risk,
    // a FIFTH optional peer arriving with no posture written anywhere, which one rule over four
    // cells cannot see.
    //
    // TWO THINGS CTR-04 AND BND-03 NAME ARE NOT IN THIS TREE and the module declares both rather
    // than reinterpreting them. `docs/architecture.md`, where both blocks put the matrix, does not
    // exist, so the gate reads section 4 of `12-contracts.md` and names it in every message. And
    // BND-03's `whenAbsent` field exists nowhere under `src/`, because no capability declarations
    // have been carried, so the capability half waits for `02-boundary.md`'s wave and the contract
    // half, which has four subjects today, is what lands.
    //
    // THERE IS NO PER-CONTRACT POSTURE CONSTANT, which was the obvious shape and is wrong here.
    // Measured: nothing would read it. Each adapter's degraded behaviour is a different code PATH
    // and not a branch on a value, so a constant's only reader would be this gate, which is the R4
    // shape and which `check-config-has-reader.mjs` already has doctrine about.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, not only against fixtures: a fifth contract module
    // turns rule 3 red and a fifth optional peer turns rule 5 red, each restored by the inverse
    // edit.
    why: "CTR-04's gate, five rules off the parse tree and the parsed manifest. Rule 1 is CTR-08's: every posture cell is a bare member of `FAILURE_POLICIES`, read out of the array so a fourth posture needs no edit here and enlarging the array can never turn it red. Rules 2 and 3 hold the rows against the contract modules in both directions, the vocabulary module excluded on purpose, so a contract with no row is red and that is CTR-04's own mutant. Rule 4 holds one adapter per contract and one contract per adapter, off the IMPORTS rather than the filenames, because `breaker_opossum.ts` is named for its library and a renamed file would lie. Rule 5 requires every optional peer to be some adapter's library or a declared exception with a reason, both directions, so an exception that acquires an adapter is red too and the list only shrinks. One exception today, `@adonisjs/queue`, optional for the package and required for the `/jobs` entry. RULES 6 TO 8 ARE THE CAPABILITY HALF THIS GATE'S OWN DOCBLOCK SAID WAS OWED, landed with MTR-05 on 2026-11-11: its paragraph read that BND-03's `whenAbsent` field existed nowhere under `src/` and that the half waited for `02-boundary.md`'s wave, and MTR-05 landed the field, the declaration and a consumer that resolves through it. Rule 6 is BND-03's own mutant, a declared capability with no matrix row; rule 7 is the reverse and catches the row describing a posture no code can take, which section 4 of `12-contracts.md` already refused once for `shared-only`; rule 8 holds the posture in the code and the posture in the row EQUAL, which is stronger than the existence BND-03 asks for and costs nothing because both are machine-readable. The rows live in a SECOND table, 4a, read by its own first column, because rule 2 correctly requires the first table's rows to name a module under `src/contracts/` and a capability has no adapter and no library. `main()` refuses with exit 2 on an unreadable table or a requirement count under REQUIREMENT_FLOOR, because the three rules default their inputs to empty for the suite and that default is how a gate reports success over zero subjects. 74 self-test cases, four of them over the real document and the real sources, and the three rules were also watched going red against the real tree four ways, each restored by the inverse edit",
  },
  {
    file: 'check-closed-record-keys.mjs',
    state: ACTIVE,
    selfTest: true,
    // CTR-08's scan, and the only guard in wave 6 that `anchor-debt.json` named by filename before
    // it existed. It is ADDED here rather than flipped: no AWAITED row ever carried this name, so
    // the register could not have told anybody it was owed, which `check-peer-ranges.mjs` could.
    //
    // ITS NAME IS WRONG AND IT KEEPS IT. The clause it was specified for, a ban on
    // `Record<FailurePolicy, ...>`, was DROPPED by the audit of 2026-09-14 after compiling the
    // hazard it guarded: a `Record` over a union opened with `(string & {})` still refuses a map
    // with a literal member missing, so the clause was two re-keyings and no safety. The retargeted
    // first clause is the bare `| string` opening, which really does collapse a union to `string`
    // and which no compiler reports. The name stays because VRF-03's table and two sections of
    // `12-contracts.md` cite it.
    //
    // ITS FIRST REAL RUN FOUND THREE LIVE DEFECTS, and they are the three CTR-08 observed in the
    // old core at `e861abd` and wrote into its own mechanism field: `services/isolation/registry.ts`
    // widening `IsolationDriverName` in two parameters, and `types/config.ts` widening
    // `TenantResolverStrategy` inside `Array<...>`. All three were carried into sol unchanged and
    // sat behind a green cadence, because no compiler objects to any of them. The driver alias
    // already carried `(string & {})`, so the two registry unions admitted nothing extra and cost
    // only the four built-in names as suggestions.
    //
    // ITS FOURTH RULE IS BEYOND CTR-08 and the row says so. The invariant's derived validator needs
    // to know WHICH config fields are postures, and that list is a second vocabulary, of paths; a
    // posture field added to `MultitenancyConfig` and forgotten in `POSTURE_FIELDS` would
    // typecheck, boot, and accept any string. Nothing else here would hold it.
    why: "CTR-08's workspace scan, four rules off the parse tree. The vocabulary set is DERIVED, never listed: an exported alias counts when it carries a string literal member or a `(typeof ARRAY)[number]` access, which is the second half that keeps it from going blind to the very alias CTR-08 ships. Rule 1 refuses a bare `string` member on such an alias, rule 2 refuses any union naming one beside a bare `string`, rule 3 refuses an equality test against a posture read out of `FAILURE_POLICIES` itself, and rule 4 holds `POSTURE_FIELDS` against the real dotted paths of every `FailurePolicy` field of `MultitenancyConfig`, both directions. The branded `(string & {})` opening is deliberately NOT a hit, because what it costs is `switch` exhaustiveness and the compiler reports that itself. 78 self-test cases",
  },
  {
    file: 'check-quota-key-tenant-scoped.mjs',
    state: AWAITED,
    wave: 7,
    why: "the quota reservation cost model; metering is wave 7. MEASURED 2026-11-11 and still AWAITED, with half its subject now here: the quotas satellite landed the key builders and the five methods, and the tenant-scoped property this row is named for is witnessed today by `quota_handle_tamper.spec.ts`, which asserts that every settle and release key is derived from the handle's own tenant id, day and quota, so a forged handle addresses a namespace where its hold does not exist. What is NOT here is the COST MODEL the row names: `14-metering.md`'s MTR-01 to MTR-07 are wave 7's and sol's `/metering` publishes one exception, so a scan over the reservation's cost would have no contract to read. The satellite's own declaration of `QuotaReservation` is held meanwhile by `check-satellite-contract-debt.mjs`",
  },
  // WAVE 8 HAD NO AWAITED ROW AT ALL UNTIL 2026-12-02, OVER TWO GUARDS `13-audit-worm.md` NAMES BY
  // FILENAME, and the absence is worth more than the rows. This register's whole job is that a guard
  // cannot leave without a row naming its wave, and a wave with no row reads exactly like a wave that
  // owes nothing: an absence conflated with a value, which is R6 inside the instrument built to keep
  // R6 out. Section 6 of that document names `check-no-trigger-catalog-query-outside-reader.mjs` and
  // `check-worm-writer-scope-seam.mjs` in its acceptance lines, and neither had a row of any kind
  // while five of the document's eleven invariants had no mechanism in the tree. The cheapest repair
  // available in the wave is these two rows, and the lesson is the one the AI rebuild's anchor census
  // records from the other side: a count of what is declared says nothing about what is owed.
  //
  // WRM-01's AND WRM-06's SCAN HAS NO ROW HERE ON PURPOSE, which is ABI-03's precedent applied
  // rather than an omission repeated. That scan is one file with two clauses, no package outside sol
  // declaring a registry of audit destinations and none declaring a chain implementation, and NO
  // document of this bundle writes a filename for it: `13-audit-worm.md` says "a source scan" in
  // WRM-01's mechanism and "a second clause on the scan WRM-01's wave introduces" in WRM-06's. A row
  // here would be this register inventing a name the design never wrote and then holding nothing
  // against it, which is the reason ABI-03 has no row either and which that comment states at the
  // head of this section. Both clauses land inside wave 8, so what the scan gets is an ACTIVE row in
  // the commit that writes it, under whatever name that commit chooses.
  {
    file: 'check-no-trigger-catalog-query-outside-reader.mjs',
    state: ACTIVE,
    selfTest: true,
    // ACTIVE AS OF 2026-12-03, one day after the row above declared it awaited, and the awaited row
    // was right about why: the choke did not exist, so there was no module for rule 1 to point at.
    // It exists now, `audit/immutability_triggers.ts`, and rule 2 is what holds that the exemption
    // has a subject rather than being a path nobody checks.
    //
    // ITS RULE 4 IS NOT THE RULE IT FIRST HAD AND THE FIRST ONE WAS RED ON CORRECT CODE. Written as
    // a ban on any chain-table trigger NAME outside the reader, which is WRM-05's "no trigger name
    // in the output" read as a source rule, its first run reported four violations in
    // `isolation/plane_migration.ts` over `sol_platform_designated_no_delete`: SCP-05's append-only
    // guard on the designated-roles relation, which is not a chain table and is correct where it
    // stands. The property it was reaching for is the published TYPE's and the compiler holds it
    // totally, since `TriggerObservation` has no name field. What rule 4 holds instead is a claim of
    // WRM-05's that was measured FALSE: the Mechanism field credits publishing the array with making
    // a consumer's `Record` a compile error "where `Record<TriggerEnablement, Verdict>` over an open
    // exported union would accept a missing `'R'` in silence", and compiled both ways with an arm
    // removed both give `TS2741`, because the type is derived from the array and IS that union. The
    // claim is true only of a hand-written union that can drift, so rule 4 forbids that spelling.
    //
    // RULE 5 EXISTS BECAUSE A MUTANT SURVIVED, AND THEN THE RULE ITSELF SHIPPED THE DEFECT IT IS
    // ABOUT. Deleting the call to `checkImmutabilityTriggerShape` from `boot/audit_wiring.ts` left
    // every test in this package green: the verdict and its report arms are pure functions with
    // witnesses of their own, so a host would boot with a mutable audit chain and nothing would say
    // so. A spec cannot close it, because `auditWiring.ready` resolves `Database` from the container
    // and reads `getConfig()`, so driving it needs the integration tier this wave does not have. The
    // rule's first version was `source.includes('checkImmutabilityTriggerShape')` and it PASSED over
    // the mutant, because the import at the top of the file still carried the identifier: a grep that
    // finds a symbol proves it exists and not that anything uses it. It looks for the name followed
    // by `(` with imports stripped now, and `callsBootCheck` is a function so four self-test cases
    // hold the distinction rather than the fix sitting in one line nobody drives.
    why: "WRM-05's choke scan: a query reading `pg_trigger`, `tgenabled`, `tgtype` or `tgqual` is written in the reader's own module, `packages/sol/src/audit/immutability_triggers.ts`, and nowhere else in sol, so no consumer can assemble its own projection and report satisfied from a trigger's presence. Rule 2 is the other direction, that the reader still names all four, so a choke that has stopped being one is red rather than vacuously green. RULE 3 IS THE ACCEPTANCE LINE MADE INTO A RULE: that line reads that this gate stays green WITH WRM-09's boot check present, which is the assertion that the two scans of `13-audit-worm.md` do not fight, and a property true only because nobody has widened the subject is held by nothing. So rule 3 asserts that `audit/unpublished/chain_constraint_read.ts` reads at least one of `pg_class`, `pg_constraint`, `pg_namespace`, `pg_policies` or `information_schema.` AND that this gate reports nothing against it: widening the subject to any of them turns rule 3 red in the same run, and so does deleting WRM-09's catalog read, which would leave the assertion standing over nothing. Rule 4 forbids the enablement vocabulary written as a literal union anywhere in sol, the reader included, which is the one spelling that would make WRM-05's own discipline-rule-12 argument true. RULE 5 HOLDS THAT THE BOOT REFUSAL HAS A PRODUCTION CALLER, which is the one rule here added because a mutant survived rather than because a document asked: deleting the call from `boot/audit_wiring.ts` left the whole suite green, since every verdict arm is a pure function with a witness of its own, so a host would boot with a mutable audit chain in silence. It is a text rule because `auditWiring.ready` resolves `Database` from the container and reads `getConfig()`, so a spec needs the integration tier this wave does not have, and it looks for the name followed by `(` with imports stripped, because its own first version passed over that mutant on the strength of the import line. COMMENTS ARE STRIPPED AND STRINGS ARE KEPT, which is load-bearing on the first run rather than in theory: the subject is SQL inside a template literal, and `audit/worm_canonical.ts` names `tgenabled` in a docblock comparing its own parser's boundary to this one's, so a gate that read comments would have opened with one declared row on a correct file. Its subject is `src` and NOT the tests, because the reader's specs hand it fake catalog rows whose keys ARE those column aliases, so a rule over the test tree would redden the witnesses the invariant exists to have, which is the same decision `check-worm-writer-scope-seam.mjs` records and the opposite of `check-ai-no-count-cast.mjs`, where a fixture can launder the value. 35 self-test cases, three of them structural because rules 2 and 3 are about a file existing rather than about a file's text. What it cannot do is WRM-05's own residue: the subject is sol's tree, so a satellite's own catalog query is outside it and the compliance bundle must adopt the equivalent scan in wave 10, and the rules are name-shaped, so a query assembled from fragments passes every one",
  },
  {
    file: 'check-safe-fetch-classification.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: 9,
    // Flipped from AWAITED on 2026-12-04 with F38, F97 and the required `kind`. The row said "a
    // SafeFetchError is never classified by its class alone", which is the frozen monorepo's guard
    // of this name and only HALF of what landed, because the audit measured that half inert on the
    // finding it mattered most for.
    why: "F38's, F97's and the `kind` repair's scan, and its subject is the SEAM first and the callers second. The frozen monorepo shipped a guard of this name whose rule is a COUNT over callers, a file may not contain more `instanceof SafeFetchError` than decisions, and `FINDINGS.md`'s F38 row records that guard as INERT for F38 in its own words: it \"counts `instanceof SafeFetchError` against decisions in callers and cannot see that the seam never throws that class here\". Two of the four modes called the global `fetch` with no `try`, so every caller of a trusted-host dial held a raw `TypeError` and the count was green over all of them, correctly, because there was no class to count. A rule about callers cannot see a seam that does not throw. So rule 1 holds, off the parse tree, that every `reject(...)` and every `controller.error(...)` in `safe_fetch.ts` is handed a `SafeFetchError` or an `asSafeFetchError(...)`, and RULE 1b holds the spelling F97 actually shipped, `res.on('error', reject)`, which is a bare IDENTIFIER and not a call: my own fixture is what found rule 1 blind to it, since a rule reading call arguments never looks at a callback passed by name. Its subject is a handout wired to a source of foreign errors, an event registration or a promise continuation, and NOT a bare `reject` handed to a local function, because `classifiedDial` does exactly that on purpose and a rule that punished it would have gone red on the repair. Rule 2 holds that every call to the global `fetch` sits inside the one classified helper, which is EGR-03's rule-3 argument on a different subject: hold the property and not the spelling of the two places that have it today, because the third mode added would be written by whoever adds it. RULE 3 IS THE CARRIED COUNT WITH ITS DECISION SET DERIVED, which a first run paid for: written with the frozen guard's two forms it reported three files of the AI satellite's D1 rail, every one of them the shape this rule asks for, narrowing with the class and handing the error to a total `Record` over the five kinds. So a decision is `isPinRefusal(`, a kind-literal branch, a read of the NARROWED value's own `.kind` (the identifier comes off the `instanceof` expression, so no list of names like `error` or `err` is written down, which is the frozen guard's stated reason for refusing a loose `.kind` match), or a mention of `SAFE_FETCH_FAILURE_KINDS`, which acquits the file because something in it is total over the vocabulary. The count stays a FLOOR and says so. Rule 4 is anti-inert in two halves, an empty caller corpus and a seam walk that found no handouts or no dials, because `check-no-audit-forks.mjs` reported nothing over 664 files in wave 8 and read as \"no forks\". Rule 5 holds this gate's kind vocabulary against the array the seam declares, in both directions, so a sixth kind is red here rather than silently unmatched by rule 3. MUST_REACH is ONE package and not two: sol's only mention of the class in `src` is the seam itself, which the corpus excludes by construction, so requiring `packages/sol` would require a file that does not exist. RULE 6 LANDED WITH EGR-04 and its subject is the CANCELLATION module beside the seam: an abort's reason is derived from which signal fired and a disconnect is recognised by `instanceof RequestDisconnected`, so the rule refuses a `.message` comparison in either module and holds that the tag is a class, that `signals.ts` aborts with it and that the seam READS it. It exists because the alternative is what was already there, `controller.abort(new Error('client_disconnect'))`, and attributing on that string is a control a reworded message deletes, which is `00-foundation.md`'s rule about prose applied to a tag. Rule 6 is silent when the cancellation module is absent, so a partial tree is not red over it. 39 self-test cases, the last two over the real workspace, and twelve mutants over two campaigns in `_evidence/round-2026-12-04/`, `kill-f38-f97-kind-mutants.mjs` (eight, of which rule 1b catches the third independently of its spec) and `kill-egr04-mutants.mjs` (three planted, of which rule 6 catches the first beside the suite)",
  },
  {
    file: 'check-satellite-graduation.mjs',
    state: AWAITED,
    wave: 10,
    why: "the label a satellite may carry and the merged coverage floor it must declare. RE-MEASURED 2026-11-11 WITH THE AI CARRIED, and still AWAITED, with the half that changed named rather than left: the AI satellite DOES declare `minMergedCoverage` at 60/60/60, where the other three declare none, so the field this row is about is in the tree now. What has not changed is the half that matters. Nothing merges coverage across packages: the root `test:coverage` runs sol alone, and the AI's own `test:coverage` writes into `coverage/.v8/ai-unit` with no second step that reads it. So the declaration the carry brought is an R4 INSTANCE rather than a subject, a floor resolved and documented and read by nobody, and this guard is what would close it. Writing it today would hold three satellites against a field they do not declare and a fourth against a number no run computes",
  },
  {
    file: 'check-satellite-config-wiring.mjs',
    state: AWAITED,
    wave: 10,
    why: "every config-bearing satellite exposes the same config-authoring surface. RE-MEASURED 2026-11-11 AND THEN CORRECTED THE SAME DAY, because the first re-measurement got it backwards and a row that reads as a measurement and is a memory is worse than no row. It said the two config-bearing satellites DISAGREE about how a host authors config, on the evidence that the AI publishes `defineAiConfig` and quotas publishes no helper. They agree. sol publishes `defineConfig(config: MultitenancyConfig)`, `MultitenancyConfig extends SatelliteConfigRegistry`, and BOTH satellites augment that registry, `ai?: AiConfig` and `plans?: PlansConfig`, so a host writes ONE object through ONE entry point and each block is typed there. `defineAiConfig` is not a second door: it applies a preset and, in its own docblock's words, without one returns the very object it was handed. So the subject is two packages that already agree and a rule over them would hold a shape nobody disputes. WHAT IS ASYMMETRIC IS SOMETHING ELSE, and it is the half worth a guard: the AI boot-validates its block in `validate_config.ts` and quotas does not validate `plans` at all, so a plan name missing from `definitions` surfaces as a throw at the first resolution rather than at the boot. That is a rule about VALIDATION and not about an authoring surface, which is this file's name, so it is named here rather than smuggled in under it",
  },
  {
    file: 'check-satellite-migrations.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    // FLIPPED by the AI carry, which gave it the subject its awaited row said it lacked: the AI
    // satellite declares `perTenantMigrations` and ships two runnable per-tenant migrations, where
    // the other three satellites declare none.
    //
    // WAVE 10 GAVE IT A SECOND SUBJECT on 2026-12-06, over every package carrying a
    // `lasagnaSatellite` manifest rather than only the one declaring `perTenantMigrations`: the two
    // manifest keys a host reaches a satellite's artefacts through, `migrations` and `commands`,
    // held in both directions along with the `files` array that decides whether the stubs are in
    // the published tarball at all. It landed with a measured subject rather than an empty one:
    // `65f7d94` published the compliance satellite's `./commands` entry and declared no `commands`
    // key, so nothing told a host to register it, and four plants reddened the gate with their own
    // message before the keys were written.
    //
    // ITS FIRST RUN HERE DIED, and the defect was its own corpus. It asked git for
    // `packages/*/package.json` with no pathspec magic, and git's wildcard CROSSES a slash, so it
    // matched `packages/sol/tests/fixtures/satellite_exports/exports_default/package.json`, a
    // FIXTURE whose manifest carries a `lasagnaSatellite` block on purpose, and then died reading a
    // tsconfig that is not beside it. It is `:(glob)` now. This is the class
    // `check-corpus-pathspecs.mjs` has been awaited for since wave 2, and it was found by one guard
    // breaking rather than by the scan that will police all of them.
    why: "guards a silent per-tenant-migration compilation drift in a satellite: the manifest's declared output, the tsconfig that governs emission and the modules on disk have to agree. 1 satellite with per-tenant migrations today, the AI",
  },
  {
    file: 'check-routes-options-naming.mjs',
    state: AWAITED,
    wave: 10,
    why: 'the naming of every public routes-options type a satellite exports. RE-MEASURED 2026-11-11 WITH THE AI CARRIED: the subject is no longer empty. `/routes` publishes `MultitenancyAiRoutesOptions` and `AiCompanionRouteOptions`, and the root entry republishes both, so there are two such types where there were none. It stays awaited because a naming convention held over the only satellite that registers a route is a rule over that one file, and what makes a convention worth a scan is a second package able to disagree with it. What the row buys meanwhile is that the two names are written down here, so the day a second satellite registers routes the shape to hold it to is not invented from whichever landed first',
  },
  {
    file: 'check-abi-boot-assertion.mjs',
    state: ACTIVE,
    selfTest: true,
    // FLIPPED on 2026-11-11, not added: this row carried the name from the day the register was
    // written, and its subject arrived with the three minimal satellites. Its wave said 10 and the
    // satellites came early, which is what the state field is for.
    //
    // THE MIRROR IS THE SUBJECT AND NOT THE ASSERTION, which is a narrowing against the row's own
    // first sentence and is written in the guard's docblock too. `definePlugin` runs both backstops
    // at the head of its own `boot()`, so a satellite using the facade cannot forget them and all
    // three of ours do. What a satellite CAN do is declare one integer in code and another in
    // `package.json#lasagnaSatellite`, and then `configure` gates the install from the manifest
    // while the provider gates the boot from the literal: the same satellite is refused by one
    // reader and admitted by the other. `src/sdk/api_version.ts` names this guard for exactly that
    // and nothing compared the two before.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and not only against fixtures: `satelliteApi` was
    // moved to 2 in the quotas manifest, the run went red naming both numbers and both readers,
    // and the inverse edit restored it.
    //
    // Its subject is satellites and not the kernel, so it still does NOT cover sol's own provider:
    // it discovers packages through the `lasagnaSatellite` manifest block, and wave 1's refusal is
    // watched by sol's own specs. The count is held against `SATELLITE_FLOOR`, because a subject
    // derived from a package.json key would otherwise let a renamed key leave this guard judging
    // nothing and printing that all was well, which is what `check-extension-registries.mjs` did
    // on its own first run in wave 6.
    wave: 10,
    why: "ABI-10's gate over the Satellite ABI, flipped when the three minimal satellites landed. It discovers its subject through the `lasagnaSatellite` manifest block, resolves each provider's SOURCE through the package's own exports map so it reads what a reviewer edits rather than a build that may be stale, and requires each provider either to be built with `definePlugin` from `/plugin` or to call `assertSatelliteApiCompatAtBoot` from `/sdk`. Then it holds the four mirrors: `satelliteApi` and `pluginApiVersion` must agree between the code literal and the manifest in both directions, a literal that is not an integer is reported as unmirrorable rather than guessed at, and `packageName` must be this package's name so an ABI message cannot blame another. The satellite count is held against SATELLITE_FLOOR. 29 self-test cases, the last three over the real tree",
  },
  {
    file: 'check-provider-lifecycle.mjs',
    state: AWAITED,
    wave: 10,
    why: "every provider class defines only the public methods AdonisJS calls. Carried and run on 2026-09-20: it discovers its subject through the satellite manifests, so it reaches no kernel provider. MEASURED AGAIN 2026-11-11 with three manifests now present, and still AWAITED for a reason that changed: there is no satellite provider CLASS to judge. All three are `export default definePlugin({...})`, so the class is the kernel's, generated inside the facade and already holding exactly the five lifecycle methods AdonisJS calls. The facade is what makes this rule unnecessary for a satellite that uses it, and the rule becomes worth flipping for the first satellite that writes a provider class by hand, which `check-abi-boot-assertion.mjs` now reports by counting how many go through the facade",
  },
  {
    file: 'check-optional-tiers-in-ci.mjs',
    state: AWAITED,
    wave: 10,
    why: 'the optional tiers CI runs must be the optional tiers the repository has. RE-MEASURED 2026-11-11 WITH THE AI CARRIED, and the subject is HALF present, which is a worse state than the empty one the old row described and is why it is named here. The repository now has forty-two integration, fault-injection and evaluation specs, carried and typechecking, under `tests/@guarantees/*/integration/` and `tests/@integration/`. What it does not have is a runner for any of them: the three `bin/test.*.ts` entry points refuse with exit 2, for the three reasons their own bodies name, and `.github/workflows/` defines no job that would call them. So CI runs no optional tier and the repository holds three, which is the asymmetry this guard exists to report and cannot yet: with no runner there is no tier for it to compare a workflow against. It flips with the integration harness, not before',
  },
  {
    file: 'check-satellite-contract-debt.mjs',
    state: ACTIVE,
    selfTest: true,
    // ADDED rather than flipped: no AWAITED row ever carried this name, and no numbered document
    // names it either, so the register could not have told anybody it was owed. It exists because
    // of ONE decision rather than a class of defect, and the decision is the user's of 2026-11-11.
    //
    // `03-abi.md` section 3 gives sol's `/metering` the quota contract with no engine, and
    // `02-boundary.md` refuses in writing the arrangement where the engine's package owns the type:
    // it "makes `ai`, `billing` and `conto` peer-depend on `@lasagna/quotas` in order to name
    // `QuotaReservation`. A package three satellites must install to interoperate is a second
    // kernel, and it would be one nobody designed." That contract is wave 7's and `/metering`
    // publishes one exception today. The user chose to land the three satellites now with that
    // measurement in front of them, so the quotas satellite declares `QuotaReservation` against
    // the design.
    //
    // WHAT THIS BUYS IS THE RETIREMENT. A row is admitted only while the OWNING entry's golden does
    // not declare the name, so the day wave 7 publishes it the run goes red naming the file to
    // delete and the readers to re-point. A row whose declaration has already gone is red too, so
    // the list can only shrink, which is the shape `anchor-debt.json` has and the reason is the
    // same.
    //
    // WATCHED FAILING AGAINST THE REAL TREE: `QuotaReservation` was planted into
    // `packages/sol/etc/sol.metering.api.md`, the run went red with the retirement instruction,
    // and the golden was restored byte-identical.
    //
    // WHAT IT CANNOT TELL, and it is the weaker half: it compares NAMES against a golden, so it
    // holds the ARRIVAL of the real contract and never the FIDELITY of the stand-in. The declared
    // `QuotaReservation` is a flat record where MTR-01 specifies a discriminated union, and no rule
    // here can see that. Its own docblock says so.
    wave: 10,
    why: 'the ledger of contracts a satellite declares that another package owns. Rule 1 requires every row to carry owner, entry, golden, declaredIn, wave and a `why` over a floor of 120 characters, because the row is the only place the decision is argued. Rule 2 requires the declaration the row excuses to still be in the named file, so a row cannot outlive it. Rule 3 is the retirement: the owning golden must NOT declare the name, so the arrival of the real contract is what turns the run red. Rule 4 is the other direction and catches what nobody decided, a name a satellite declares that a golden elsewhere already publishes with no row for it. One row today, `QuotaReservation` in the quotas satellite, owed to wave 7. 35 self-test cases, the last four over the real tree',
  },
  {
    file: 'check-satellite-carried-diff.mjs',
    state: ACTIVE,
    selfTest: true,
    // ADDED rather than flipped, on the same footing as `check-satellite-contract-debt.mjs` two rows
    // above: no AWAITED row ever carried this name and no numbered document names it, so the
    // register could not have told anybody it was owed. It exists because of a MEASUREMENT taken on
    // 2026-12-06, before wave 10's first row moved. The three minimal satellites of 2026-11-11
    // already answer SEVEN of the 62 `departs` rows of `CARRY-MANIFEST.md`, and nothing anywhere
    // recorded that they do. That manifest reads `departs` for all 62 and its verdicts never move
    // again by design, so a row that had moved read exactly like a row that had not, which is the
    // pattern section A of `WAVE-9-2026-12-05-the-egress-floor.md` found six times in sixteen
    // invariants: the statement already satisfied and no mechanism holding it there.
    //
    // THE ORDERING IS THE WHOLE POINT AND THIS REPOSITORY HAS PAID FOR THE OTHER ONE TWICE. The
    // kernel's carry landed 279 files and its gate landed two commits later, and in between a
    // closing round rewrote a carried security guard so that `isSafeIdentifier` accepted any string
    // with every gate green. `check-ai-carried-diff.mjs` took the opposite ordering on purpose and
    // says so in its first paragraph. This gate lands before wave 10's first row.
    //
    // A FOURTH VERDICT, `reimplemented`, WHICH NEITHER OTHER CARRY NEEDED. `carried` and `rewritten`
    // describe what an APPLY TOOL did to a frozen body it had just written, and both reverse to
    // `frozenBlob`. All seven landed rows here are `reimplemented` instead, INCLUDING the four that
    // keep most of the frozen text, and the argument is `ai-carry-apply.mjs`'s own about the three
    // rows it refused to put in its ledger: hand-written pairs would make rule 1 "prove only that a
    // hand had been consistent with itself". The word is priced by a NAME CENSUS held against the
    // tree in both directions, because a cautious word that is always safe counts nothing, which is
    // rule 5 of the AI gate reaching this one.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, and the campaign found a defect rather than confirming
    // one. Mutant 3 of `_evidence/round-2026-12-06/kill-satellite-carry-mutants.mjs` adds a dropped
    // name back in a file the ledger has never heard of, and it SURVIVED the first version: rule 5
    // built its corpus from `git ls-files`, so an UNTRACKED declaration was invisible while the run
    // printed that seven censuses had been held. The corpus walks the disk now. The mutant was
    // written to tell a tree walk from a hard-coded list, which is wave 9's finding about
    // `check-tick-fanout-derived.mjs`, and it found a third reading underneath both.
    //
    // RULE 1 GAINED A SUBJECT ON 2026-12-06 AND RULE 6 DID NOT, AND THE GATE NOW COUNTS RATHER THAN
    // DECLARING IT. This comment said both rules had no subject and that the commit applying the
    // first row would make them live. Half of that is what happened. `satellite-carry-apply.mjs`
    // landed `src/rollup.ts`, so rule 1 holds one applied body against its frozen blob and a hand's
    // edit to `packages/metrics/src/rollup.ts` is red. Rule 6 is still fixtures only, because that
    // row lands BYTE-IDENTICAL: the frozen file has no relative specifier and imports only luxon,
    // so it records ZERO pairs. A byte-identical row is the strongest subject rule 1 can have and
    // none at all for rule 6, which is the opposite of what it was expected to buy. The gate's
    // closing line is DERIVED from the run now, `reversed` and the pairs it held, so that sentence
    // cannot outlive the tree again; it did so within one commit. Rule 6 becomes live on the first
    // row whose specifier actually moves, and the campaign carries two new mutants, 12 over rule 1
    // and 13 over rule 6, of which only 12 has a real landed body underneath it.
    //
    // RULE 9 ARRIVED ON 2026-12-06 WITH THE LAYOUT, and it is the opposite case: it had a real
    // subject the hour it was written and it went RED on two of the seven rows. The layout of
    // `DECISION-2026-12-06-satellite-layout.md` would otherwise have been prose, since rule 3 asks
    // only that a destination exist inside the right package, so a compliance control could have
    // landed at any path in `packages/compliance/src/` and read correctly. The two reds were the
    // decision's own price, an event that had to move into `src/events/`, and the one divergence no
    // derivation over a path can produce, a module ABSORBED into another. The second is declared on
    // its row with a reason over a floor, and an exception on a row that lands where the layout
    // already puts it is red for rule 6's reason: it sends a reader looking for a divergence that is
    // not there.
    //
    // AND ON 2026-12-06 IT WAS FOUND REPORTING GREEN OVER A SHIPPED DEFECT, which is the one thing
    // this row had not yet recorded about itself. Rule 7's completeness half filtered the name
    // `default` out of the frozen declarations before comparing them with a census. One clause, and
    // the measurement is that FOUR censuses in this tree read `dropped: []` while three of their
    // modules had dropped their default binding: the name every frozen consumer of those services
    // imports, and therefore the reason the four pending rows importing them could not have carried.
    // The filter was not careless, because `default` is genuinely ambiguous in rule 5's package-wide
    // name set, where one module carrying a default answers yes for every module in the package.
    // What was wrong was the remedy, silencing the name in the rule that reads the FROZEN file
    // rather than paying for it in the rule that reads the TREE. Rule 5 now judges that one name
    // against the row's own `to`, mutant 14 is the locator that tells the two readings apart, and
    // mutant 15 puts the census back in the state this tree was actually in. Null mutant 16 keeps
    // the pair of rules about the frozen declaration rather than about any default anywhere.
    //
    // RULE 6 GAINED ITS SUBJECT AND A FOURTH FORM IN THE SAME COMMIT, and the form came from the
    // subject rather than from a review. `src/commands/tenant_compliance_report.ts` landed with the
    // `./commands` entry on 2026-12-06, two specifiers that actually move and a house-voice repair
    // inside a string literal, so the paragraph above about rule 6 being fixtures only lasted one
    // commit. Writing mutant 17 for it found that a pair whose replacement is NOWHERE in the landed
    // body passed every rule: reversing an absent replacement is a no-op, the body is then closer
    // to the frozen bytes so rule 1 reaches the blob, and the em dash the pair claims to have
    // repaired is back in a tracked file with nothing in `scripts/` scanning `packages/` for one.
    // The kernel's `check-carried-diff.mjs` never had the hole, because it consumes pairs in site
    // order and reports the first it cannot find, so this was one carry gate shipping without a
    // control its sibling already had. The clause and the mutant landed together.
    wave: 10,
    why: "the satellites' carry, held rather than merely asserted. Its subject is DERIVED from the `departs` column of `CARRY-MANIFEST.md` and never listed, which is the posture `check-departed-relations.mjs` already takes over the same column, because a gate carrying its own copy of a generated list goes green when the list grows. Rule 1 reverses a row's recorded rewrites on the landed body and demands the frozen blob back; rule 2 holds the ledger's keys against the departs set in both directions, so an unrowed departs row and a row naming a file the manifest keeps are both red; rule 3 holds each destination against the PACKAGE the manifest names beside the row, which presence alone passes; rule 4 judges the verdict word rather than accepting it, including that a `rewritten` row changing nothing but a specifier is the cautious word taken for free; rule 5 holds every `reimplemented` row's name census against the destination package's whole tree, kept names present and dropped names absent, and needs NO corpus on purpose, which is a correction to the first version that left the one live rule inert under `npm run check`, with the DEFAULT BINDING the one name judged against the row's own landed module instead, because a package-wide set cannot tell which module carries one and three services had dropped theirs under a census reading `dropped: []`; rule 6 refuses an equal-sided pair, an empty replacement, a replacement that restates the whole body, which is the one way a hand-typed reversal could satisfy rule 1, and a replacement the landed body does not contain at all, which is the form this gate shipped without and which leaves rule 1 GREEN because an absent replacement reverses to nothing; rule 7 widens with `--corpus` into two halves, every `frozenBlob` against `git ls-tree e861abd` and every census against the frozen file's own declarations, no longer filtering `default` out of them, and prints NOT RUN in both without it; rule 8 is the pending ceiling, a ratchet in the gate's own source that a landing commit lowers; rule 9 DERIVES each row's destination from the five placement rules of `DECISION-2026-12-06-satellite-layout.md` rather than reading it off the row, and a row that lands elsewhere declares `layoutWhy` over a floor, where an exception on a row the layout already agrees with is red. 62 rows today, 2 carried, 7 reimplemented and 53 pending, 8 destinations derived, 3 pairs held, 1 divergence declared and 4 censuses claiming a default binding, 86 self-test cases, of which the seven corpus-walk cases and the six last run against the real tree",
  },
  {
    file: 'check-bench-paths.mjs',
    state: AWAITED,
    wave: 'J',
    why: 'guards the runtime file paths of the benchmarks workspace, and whether `benchmarks` comes here at all is the first open decision of `DECISION-2026-09-19-greenfield-execution.md` section J. It is the one row in this register whose wave is a decision rather than a reading',
  },
  // THE TWENTY GUARDS THE AI CARRY BROUGHT, flipped from `awaited` on 2026-11-11.
  //
  // They lived in the frozen monorepo's ROOT `scripts/` and not inside `packages/ai`, which is why
  // the carry census of 522 files did not see them and why nothing in this register said they were
  // coming beyond a `carried(11, ...)` row naming the wave. Twenty-two of the satellite's
  // architectural specs import them by path, so the package's own suite could not typecheck without
  // them: they are not optional paperwork, they are modules its tests read.
  //
  // EVERY ONE OF THEM REFUSES AN EMPTY CORPUS, which is the half worth knowing. Twelve go through
  // `lib/tracked-files.mjs`, whose own words are that "a scan with an empty corpus reports success
  // having read nothing, so it is refused here rather than passed on", and on their first run here
  // they all refused: `packages/ai` was not yet tracked, so `git ls-files` answered nothing. The two
  // that do NOT use it printed OK over zero files instead, which is the trap this repository names,
  // and the counts in the rows below are what each one reads now that the corpus is real.
  //
  // NINETEEN DECLARE NO SELF-TEST and that is measured debt rather than an oversight of this list:
  // only `check-ai-carried-diff.mjs`, which the carry wrote, ships one. The wave named is the AI
  // bundle's own verification wave, `18-verification.md`, which owns the mutant corpus these scans
  // are the subject of.
  {
    file: 'check-ai-invariant-1.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'I1: every embeddings statement carries the tenant binding, and the vector store is placed per tenant. 167 AI SQL file(s), 7 embeddings statement(s)',
  },
  {
    file: 'check-ai-invariant-2.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: "I2: conversation memory is encrypted, session-HMAC'd and reachable only by a data role. 2 AI memory file(s)",
  },
  {
    file: 'check-ai-invariant-4.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'I4: no satellite-authored system prompt, and no host prompt reaching the provider unfenced. 165 AI source file(s)',
  },
  {
    file: 'check-ai-invariant-5.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'I5: the audit chain is append-only in the DDL itself. 1 create and 2 alter stub(s), 4 trigger(s), 27 reviewed column(s). It is also the module `contracts_testkit_ddl_matches_stub.spec.ts` imports `columnOps` and `discoverAuditStubs` from, so a spec breaks when its parse does',
  },
  {
    file: 'check-ai-invariant-7.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'I7: a tool handler runs bound in `tenancy.run` with the scope re-asserted before the bind',
  },
  {
    file: 'check-ai-invariant-8.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'I8: every streaming path is output-bounded. 165 AI source file(s)',
  },
  {
    file: 'check-ai-invariant-9.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'I9: every LLM and embedding egress is admitted by the provider circuit and reports its outcome. 169 AI source file(s)',
  },
  {
    file: 'check-ai-invariant-10.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md, extended by 06-extraction.md's X8 (D3-I8)",
    // X8's RULE IS THE CAST AND NOTHING ELSE, which is a decision the design records against its
    // own first version. It wanted a syntactic rule over `worstCaseMicros` reads; that would have
    // gone red on three LEGITIMATE aggregate reads, the audit row's `estimatedCostMicros`, the
    // over-cap refusal and `hasCostToHold`, and a scan needing a carve-out for correct code is a
    // scan that gets silenced. The type does the work: `hold: plan.worstCaseMicros` stops
    // compiling. What a type cannot stop is `as CallHold`.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: writing
    // `hold: plan.cost.worstCaseMicros as CallHold` in the extract controller reddens it by name.
    why: 'I10: `cost_gate.ts` is the only module that resolves a price. 165 AI source file(s). Its `PRICE_NAME_EXEMPT` table gained the `/jobs` barrel, `src/async/index.ts` since wave 1, in the carry, because ABI-02 made `/jobs` publish the price TYPES and a barrel line is a mention rather than a lookup. X8 ADDS A THIRD AUDITOR, `auditScopeBrandCasts`, over the two scope brands it introduced: `as RequestWorstCase` and `as CallHold` are confined to `cost_gate.ts`, where the cast IS the mint, held in BOTH directions so a gate that stops asserting is red rather than quiet, with the laundered `as unknown as` form forbidden inside the mint too, which the other brand rules here do not need to say. The brands exist because a request aggregate and a per-call hold were one number: every repair attempt reserved everything all N calls can commit, so attempt one held the aggregate, settled what it spent, gave the rest back, and attempt two was refused a request the gate had already approved for N. Six cases in `ai_invariant_10_priced_egress.spec.ts` drive it, this guard being spec-driven rather than `--self-test`-driven',
  },
  {
    file: 'check-ai-invariant-11.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'I11: every span attribute and metric label comes from a closed vocabulary, so no prompt content reaches telemetry. 166 AI source file(s)',
  },
  {
    file: 'check-ai-invariant-12.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'I12: every capability advertised as enforced is enforced. 23 capabilities published, 7 advertised as enforce',
  },
  {
    file: 'check-ai-invariant-13.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 18-verification.md, extended by 06-extraction.md's X4 (D3-I4)",
    // IT WAS REGISTERED `selfTest: false` AND THAT IS HOW X4 FOUND IT. A rule added to a guard
    // with no suite is a rule nobody has watched fail, so the extension below arrived with the
    // eight cases this file had never had. The older half stays driven by
    // `ai_invariant_13_output_validated.spec.ts` in the package's own architectural tier, which
    // is why the suite here does not duplicate it.
    //
    // WHAT THE COMPILER ALREADY DOES, so the new rule does not claim it: `WalkDepth` is a
    // branded `number` over a non-exported `unique symbol`, so a numeric literal at a walk call
    // site is a compile error, and `value.map(deepSanitize)` is `TS2345` because `.map` would
    // pass the array INDEX as the depth. That second one is the whole defect and it was
    // VERIFIED rather than argued, both ways: the planted line is TS2345 in this tree, and the
    // identical function with a plain `depth: number` compiles clean under the same strict
    // settings in a scratch file. So the design's "no numeric literal at a call site" half needs
    // no scan at all.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: `deepSanitize(item,
    // i as WalkDepth, ...)` planted at the sanitizer's own array recursion typechecks CLEAN, turns
    // this rule red naming the module, and reddens `SINGLE-ELEMENT ARRAYS are refused too` with
    // `Maximum call stack size exceeded`, which is the shipped failure verbatim. Two oracles, one
    // of them the defect's own words.
    why: "I13: every gateway `JSON.parse` is schema-validated or refused, over `packages/ai/src`, plus X4's residue. The I13 half is a FILE-level rule on purpose, since a scan following a parsed value to its validator would be a type checker written in regular expressions, and its allowlist and out-of-scope list are both held in both directions so a row that stops describing a parse is an exemption nobody granted. Its anti-inert arm requires `validateAgainstSchema` to be reached from at least two modules, because it was generalised out of the tool seam so the output side could share it and one caller means that sharing was undone. X4's addition is the hole every brand in this repository has: `as WalkDepth` appears only in `packages/ai/src/extraction/walk_depth.ts` and appears there, with comments and all three string forms blanked, because the mutant corpus writes a defect out as TEXT and that is exactly how `check-ai-no-count-cast` went red over the row that proves it works. Held in both directions, since a mint that stops asserting means the brand is unreachable and every walk depth in the package is whatever the compiler inferred. 8 self-test cases over the new rule",
  },
  {
    file: 'check-ai-invariant-15.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 07-tools-hitl.md, T1",
    // THE TYPE CLOSES THE DECISION SITE AND NOTHING MORE, which is why this exists. T1's defect is
    // that the package answered an authorization question by COUNTING: a client echoing one spent
    // token was refused for presenting SOMETHING rather than the wrong thing, and every later
    // action in that conversation went with it. `decideActionConfirmation` takes a verifier
    // CALLBACK now, so `confirmations.length > 0` does not typecheck where it stood. But the array
    // still exists in the two callers and a count can be re-read anywhere else, so three things
    // are held by scan instead.
    //
    // THE SHAPE SHIPPED TWICE AND THE COPY NOBODY FILED WAS WORSE. On the extraction path the
    // count ROUTED the whole request, so a stale review token killed the READ path rather than
    // delaying a mutation. A `tool_gate.ts`-only spec, which the first draft of this invariant
    // asked for, could not have seen it; this scans all of `packages/ai/src`.
    //
    // WATCHED FAILING, both arms, each restored by the inverse edit: putting the
    // `if (presented.length > 0) throw` back into the extraction path turns rule 2 red at the
    // un-whitelisted throw, and adding a second `verifyToolConfirmation(` caller turns rule 1 red
    // naming the enclosing function it was written inside.
    why: "D4-I1's residue, three rules over `packages/ai/src` with comments stripped. Rule 1 is a SOLE-CONSTRUCTOR rule in both directions: `verifyToolConfirmation(` has exactly one call site, that site must sit inside `verifyPresentedConfirmation`, and a declaration with NO call site fails too, because a verifier nobody calls is a gate nothing enters and a rule forbidding extra callers passes happily over zero. It names the enclosing function of an offending call rather than only its line, since D4 measured that a counter is not a locator. Rule 2 is a written CENSUS of the two places `tool_confirmation_invalid` may be thrown, each with the reason it is not an unmatched token (T10's fatal replay arms, and the held answer being gone after a confirmation MATCHED), held in both directions so a stale anchor is red and the census cannot outlive its subject. Rule 3 reads `decideActionConfirmation`'s own body and refuses both `confirmations` and `.length` in it, scoped to that function because its parameter list IS the mechanism and a `.length` elsewhere is somebody counting something else. WHAT IT CANNOT DO, in those words: it cannot see a SEMANTIC re-introduction, a caller refusing on T9's drop counts or on its own header parse, and that residue is what T9's guard event is for. 17 self-test cases, one of which I had to correct: I expected the three-rules-together case to report four problems and it reports three, because rule 2 is not exercised by that fixture at all",
  },
  {
    file: 'check-ai-invariant-16.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 07-tools-hitl.md, T9",
    // THE SIZING IS AN HONEST WEAK MECHANISM AND THIS GUARD DOES NOT PRETEND OTHERWISE. No type
    // knows how many live confirmation tokens a conversation accumulates against a 300 second
    // TTL, and T9 says so in those words. What was a DEFECT is not the value: the budget read
    // `MAX_TOOL_CONFIRMATIONS_PER_REQUEST = MAX_TOOLS_PER_ROUND` and argued that "a round can
    // never need more confirmations than it is allowed tool calls", which is true of a round and
    // false of a header a client fills across a whole conversation. So a per-round tool cap was
    // spent as a per-conversation authorization budget, and lowering the tool cap for an
    // unrelated reason would have silently tightened it.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, restored by the inverse edit: putting
    // `= MAX_TOOLS_PER_ROUND` back turns rule 1 red naming the identifier. The edit was made by
    // BYTES, because `constants.ts` carries two NUL bytes and grep calls it binary, and the NUL
    // count was compared before and after so a byte-level repair could not quietly drop one.
    why: "D4-I9's one scannable half, three rules over `packages/ai/src` with comments stripped. Rule 1: the budget's initializer is a numeric LITERAL, not an identifier and not an expression over one, because a literal makes a change to it visible and an identifier makes it invisible. Rule 2 is anti-inert: the constant has a reader, since a budget nothing reads is a number nothing enforces and rule 1 would pass over it happily. Rule 3 is the same re-derivation with the arrow reversed, a constant in another domain defined AS the budget, which is the mistake the original made in the other direction. It reads `constants.ts` through `readFileSync` and says why in its own header: that file carries NUL bytes, so a shell grep calls it binary and `grep -c` answers while printing no lines, which is how a verification pass reads green over a file it never opened. One of its own rules exists for that trap, the owner file being absent from the scanned set reporting `examined nothing` rather than OK. 15 self-test cases, and the all-rules-together case asserts TWO rather than three, said out loud because its fixture does not exercise rule 3",
  },
  {
    file: 'check-ai-invariant-17.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 07-tools-hitl.md, T4",
    // NARROW ON PURPOSE, and the narrowness is the finding. The invariant is a TYPE: the two
    // renderers return a branded `WholeHumanText`, so shortening the value and returning it does
    // not compile, which was verified by planting three spellings (`.slice`, `.substring`, and a
    // template-literal re-wrap) and getting the same TS2322 from each. The first draft asked for
    // a scan over any `slice(` on a value flowing to a summary field, which is dataflow a regex
    // cannot compute and would have had to exclude seven unrelated `.slice(0, 64)` calls in the
    // same file. What is left is the hole every brand has, and only that.
    why: "D4-I4's residue: no cast to `WholeHumanText` outside `runtime/human_text.ts` in any of its three spellings (`as`, double-`as`, angle bracket), with `satisfies` deliberately admitted because it checks rather than asserts, plus the mint reached and the brand declared in BOTH directions, since a mint with no caller makes every return type naming it unreachable and a brand no return type declares means the verdict is read and thrown away. Watched catching the plant that matters: restoring the review gate's truncation behind a cast, which the type cannot refuse and this does. 17 self-test cases",
  },
  {
    file: 'check-ai-invariant-18.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 07-tools-hitl.md, T3",
    // IT HOLDS THE RESIDUE AND NOT THE INVARIANT, which is the posture `check-ai-wire-bound.mjs`
    // states for itself. The branded `ToolRegistry`, the `Record` over the closed refusal
    // vocabulary and `requiresConfirmation?: true` are all compile-forced, so a scan asserting
    // any of them would be the redundant device this bundle punishes. Four things are left that
    // a type cannot say, and rule 2 is the one to read: it began as a COUNT of
    // `slice(0, MAX_TOOL_DEFS)` sites and the plant reproducing the shipped defect, moving the
    // cap out of the mint into `advertisedTools`, kept the count at one and left this gate green
    // while the parity spec went red. A counter is not a locator, so it brace-matches the mint's
    // body and demands the one site sit inside it.
    why: "D4-I3's residue: one mint for the branded registry held to exactly one caller under `packages/ai/src` in both directions, one cap and INSIDE the mint, no literal `requiresConfirmation: false` in source or the package's markdown (the one rule that reads WITH comments, because the field's own tsdoc is a comment and a docblock explaining how to reach a refused value is how a host learns to cast past the type), and no `default` member or `??` fallback on ACTION_REFUSALS, which is how `kill_switch_off` had no message row of its own for the life of the file. The guides `07-tools-hitl.md` names are NOT in this repository and the gate says so rather than pointing at a directory `trackedFiles` would refuse. 28 self-test cases",
  },
  {
    file: 'check-ai-invariant-14.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'I14: every message with parts is minted by `aiMessage()`, so content projection has one door. 165 AI source file(s)',
  },
  {
    file: 'check-ai-no-baked-models.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: "no model table in source: a model list is the operator's config and never this package's. 165 AI source file(s)",
  },
  {
    file: 'check-ai-no-baked-pricing.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'no vendor price in source, for the same reason. 165 AI source file(s)',
  },
  {
    file: 'check-ai-no-baked-regulations.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: "no regulatory framework token minted in source: a compliance profile is the host's. 166 AI source file(s)",
  },
  {
    file: 'check-ai-no-prompt-logging-for-training.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'no console and no content in any log sink, so a prompt cannot become training data by accident. 166 AI file(s)',
  },
  {
    file: 'check-ai-no-provider-prompt-cache.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'no provider prompt-cache directive is wired, because a cache the host did not ask for crosses a tenant boundary at the vendor. 11 model-provider file(s)',
  },
  {
    file: 'check-ai-architecture-doc.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: "the package's ARCHITECTURE.md stays coherent with its modules. It reports OK over an ABSENT file today: that document is git-ignored and local, so this guard's green means `nothing to contradict` rather than `checked`, which is the one row here a reader should not take at face value",
  },
  {
    file: 'check-ai-purge-covers-stores.mjs',
    state: ACTIVE,
    selfTest: false,
    wave: "the AI bundle's 18-verification.md",
    why: 'every backoffice table a stub creates is purged by both erasure paths. 5 table(s) created, 2 purged in both paths, 3 declared exempt',
  },
  {
    file: 'check-ai-posture-reading-minted.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 10-compliance-erasure.md, G1",
    why: "G1's residue, and what it closes is FIVE spellings the brand cannot. The types carry the rest: `DestinationReading`, `ReplicationReading` and `KeyPrefixReading` brand their ASSERTING members with a non-exported `unique symbol`, so `offsiteReplication: false` and `{ kind: 'none' }` written into a report do not compile and `async () => false`, which is this repository's own house idiom with nine occurrences in one golden spec, has no spelling either; `{ kind: 'unlooked', detail }` stays FREE on purpose, because degrading truthfully has to be the cheap move and forging an absence has to be impossible. Rule 1: no cast to a reading type and no mention of the brand outside `compliance/readings.ts`, which is the one hole a brand cannot close, plus the anti-inert half that a mint asserting nothing is a failure rather than a pass. Rule 2: `options.keyPrefix` has ONE reader, the sweep's own resolver, held in both directions, and `AiRedisProbe` may not declare `options` again, because the doctor's two-state read folded \"no prefix is set\" into \"the prefix is set to something no SCAN MATCH can use\" and reported the second as an empty issue list, which in a doctor report is the shape of a clean bill of health over a right-to-erasure that erases nothing. Rule 3: the engagement predicate has one owner, `runtime/dlp_action.ts`, and BOTH declared callers reach it, because the gate composing an inspector and the posture reporting `kind: 'on'` were two spellings of one condition with a docblock asserting in prose that they agreed. Rule 4: `inspectBody` is a CENSUS of two readers rather than an allowlist, the controller that wires the gate with it and the posture that attests what it means, so a third answer to a question the report already makes is red and so is either of the two losing its read. Rule 5: neither report-only producer may be declared optional, which is the R6 shape one level up from the field: `replicationStanding?:` defaulting to `null` made a caller that passed nothing indistinguishable from a deployment with no sink. WHAT IT CANNOT DO: rules 3 and 4 are the honest weak mechanism G1 declares in those words, since a brand forces a value's shape and never its derivation, and the behavioural half is `behavior_extraction_dlp_posture_capability.spec.ts` asserting that the deployment the report calls inspecting is the one the gate inspects. ITS SUBJECT IS `src` AND NOT THE TESTS, unlike `check-ai-no-count-cast.mjs`, because every rule here is a property of production code and the mutant corpus writes defects out as text. 31 self-test cases, the comment stripper tested in both directions because `deciders.ts` names the flag inside an evidence sentence an operator reads, and rules 1 and 2 were each watched RED against the real tree with the inverse edit restoring them",
  },
  {
    file: 'check-ai-purge-intent-minted.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 10-compliance-erasure.md, G6",
    why: "G6's residue, and what it closes is two SPELLINGS rather than two shapes, which is why it is a scan and not a type. Rule 1: the `PurgeIntent` brand and the one cast that writes it live in `purge_intent.ts` and nowhere else, because a brand is a type-level claim the compiler accepts from anybody who asserts it. Rule 2: the purge command resolves its tenant in one place, `#resolveErasureTarget`, and that place passes `findByIdOrFail(id, true)`, because `includeDeleted` is OPTIONAL in core's own contract so nothing types this call site into passing it, and an erasure for an account already soft-deleted could not find its target. Rule 3: the compliance service's `purgeTenant`, `purgeUser` and `purgeSource` are gone, collapsed into `purge(tenant, intent)`, so no caller can reach a wider erasure by picking the wrong entry point. RULE 3 WAS SCOPED TO ONE FILE AFTER ITS FIRST RUN: written over every source file it reported `vector_store_service.ts`, whose `purgeTenant` is a STORE seam the plan calls rather than an entry point, and a rule that cannot tell those apart would have made a store rename itself to satisfy a guard about a command. Every rule asserts it had a subject, including the mint, which reports a failure when it asserts nothing at all. 19 self-test cases, and the comment stripper is tested in both directions because a parser of mine in D4 read the comment explaining a defect and reported OK over the defect",
  },
  {
    file: 'check-ai-guard-metadata-bound.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 07-tools-hitl.md, the guard-metadata bound",
    // WATCHED FAILING AGAINST THE REAL TREE, each arm restored by the inverse edit: putting
    // `slice(0, 64)` back at one metadata site turns rule 3 red naming the file and the numeral;
    // bounding one with `MAX_TOOL_DEFS`, which is in scope and is also 64, turns rule 4 red; and
    // declaring the value as `MAX_TOOL_DEFS` turns rule 1 red on the literal.
    //
    // WHAT THE RENAME MEASURED THAT THE DOCUMENT DID NOT. `07-tools-hitl.md` counts 27 sites of
    // one fact. There are 29 of that fact and THREE of another: two `async` payload-rejection
    // reasons and one catalog-name clip in `model_router.ts` bound a string that reaches a
    // MESSAGE, never a guard payload. Renaming those three would have asserted they are one
    // quantity, which is the defect this item undoes one level in, so the collision is between
    // three facts and not two.
    why: "the guard-metadata bound has ONE name, four rules over `packages/ai/src` with comments stripped. Rule 1: `AI_GUARD_METADATA_MAX_CHARS` is declared exactly once, in `guards/ai_guard_audit.ts` beside the emitter whose payload it bounds, as a plain numeric literal, because a value read off another name is the same collision wearing a name. Rule 2 is the reverse arrow: nothing defines a second quantity FROM it, which is the mistake `MAX_LIVE_TOOL_CONFIRMATIONS` shipped in the other direction until D4-I9 gave it its own literal. Rule 3 holds every bare `slice(0, <numeral>)` against a declared set in BOTH directions, so the two message-bound sites are visible with their reason and a row that stops being needed is as red as an undeclared site. Rule 4 reads inside each `emitAiGuardEvent(` call and refuses any name but this one, because `MAX_TOOL_DEFS` is in scope and is also 64. WHAT IT CANNOT DO, in those words: it cannot tell a bounded metadata value from a short one, so a site that passes an unbounded string is invisible to every rule here, and no scan can decide that. The bound ITSELF is held by behaviour in one place and one only, `security_ai_guard_emission_matrix.spec.ts`, which drives every id in the registry and asserts each string value is at most the bound: that assertion carried the numeral too, in the one file a sweep over `src/` would have missed, and it reads the constant now. The first draft of the gate's own docblock cited `check-ai-invariant-11.mjs` for that and was WRONG, since that guard's subject is telemetry, span attributes and metric labels, and it never opens a guard payload. 28 self-test cases, one of which was mine going red first: rule 2's regex flagged an ordinary `slice(0, NAME)` as a derivation, so reading the constant counted as deriving from it",
  },
  {
    file: 'check-ai-location-anchors.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 18-verification.md, section 7 item 1",
    // THE ROW EXISTS BECAUSE ITEM 1 WAS MARKED DONE AND WAS NOT, and the measurement is the reason
    // to read this before planning anything in the AI bundle. Three committed documents say
    // vendoring the 183 confirmed locations is done, and it is, in the only sense a vendored file
    // can be: the rows are here and `build-coverage.mjs` holds every one of them against an
    // invariant that claims it. What nothing held is whether a row still names the code it was
    // measured on. Measured 2026-11-11 against the frozen tree: 60 of the 183 did not, four of the
    // five criticals among them, because the carry rewrote 38 files, `ai-wave-edits.json` declares
    // 31 later edits, and the metering re-point of `c90ced5` touched 16 AI sites.
    //
    // WHY IT HAD TO LAND BEFORE THE MUTANT CORPUS AND NOT WITH IT. Rule 1 of that document's
    // section 4 is exactly-once anchoring, and it is what turns "the code moved" into a red run.
    // But rule 1 fires against an anchor somebody wrote, and an anchor taken from TODAY's line at a
    // drifted location is a unique match on the wrong construct: correct by construction and wrong
    // in fact, which rule 1 cannot see and never will. So the anchors were derived once from the
    // tree the 183 were measured on and this gate holds them afterwards, with no `--corpus`, so it
    // can be paid for on every cadence rather than when somebody has the old monorepo on disk.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, both arms, each restored by the inverse edit rather
    // than by `git checkout --`: renaming `maxOutputTokens` turned two open rows red at once, which
    // is how the shared anchor of findings 128 and 150 was found; and planting EGR-01's unbounded
    // `await res.json()` back into the embedding provider turned the closed row red, which is the
    // ratchet refusing to call a reintroduced defect closed.
    why: "the AI rebuild's work list, 183 locations anchored by CODE TEXT rather than by line number and held against the tree on every run. Six rules. Rule 1 is the subject: an open row's anchor matches its file exactly once, a closed row's matches nothing, and both are judged with comments STRIPPED, because the retired `isCarriedReservation` still occurs twice in `ingestion_offload.ts` inside the two comments explaining what it was, so a raw text match would report three closed locations as open. Rule 2 holds the census against the vendored 183 in both directions. Rule 3 makes the total equality rather than a minimum, since a deleted row is the failure it exists for, and makes the closed count a RATCHET in this gate's own source, so re-opening a location is a diff a reviewer reads. Rule 4 resolves a closed row's `closedBy` with `git cat-file`, so a repair claim is checked rather than asserted. Rule 5 holds a hand row's reason at the 60-character floor the protocol puts on a mutant's `why`. Rule 6 recomputes the header from the rows, which is the half of reproduction available without the frozen tree. The work list read 179 open and 4 closed at birth, all four closed by Fase B rather than by a rail, and reads 159 open and 24 closed now, the ratchet having been raised by D1-I1, D7-I5, D4's T1 and T9, D7-I3, whose three rows closed together because one table replaced the two that disagreed, D7-I4, D7-I6, D7-I7 and D7-I2's dlp slice, whose row also records what its repair does NOT buy, because the pattern's second mutant measured it. TWO MORE ROWS ARE OPEN WITH THEIR DEFECT REPAIRED: D7-I7's `ai_compliance_service.ts:284`, whose anchor is `async autoPurge(`, a method declaration the repair deliberately leaves alone because the fix was removing the gate from BOTH paths rather than adding one to that method, which is the patch the panel refuted. And D7-I6 CLOSED TWO OF ITS THREE AND ITS THIRD CANNOT CLOSE AT ALL: `tenant_ai_purge.ts:186` was derived with the anchor `} catch {`, which is not a handle on anything, and it still matches once in the catch of the NEW `#resolveErasureTarget` while the empty `catch { return null }` it was filed against is deleted. Rule 2 refuses a closed row whose anchor still matches and the generator refuses a hand row for a clean derivation, so the row stays open against a construct the round never measured, recorded in the reasons of the two that did close. G4 ALSO MOVED A ROW IT DOES NOT OWN: `residency_gate.ts:134` is D1-I4's, its anchor carried the `judgeChatEgress` call G4 added an argument to, and it is RE-ANCHORED OPEN rather than closed because the defect it names, the posture resolved three times per request, is untouched. The hand count is 28 for that reason and not 27. A ROW MAY NOW SAY A THIRD THING, since `e420c68`: `repairedBy`, on a row that stays OPEN. Rules 1 and 2 between them mean a repair that leaves its anchored line alone can never close its row, and until that commit it could not say anything either, because `reason` is a hand-row field and the generator refused every hand row over a clean derivation. So nine such repairs across D4, D5 and D7 had been recorded only as prose in the two ratchets' own docblocks, which are read rather than counted, and A4 would have been the tenth: its anchor is the unconditional `ON CONFLICT ... DO UPDATE SET` line and the repair ADDS a `WHERE EXCLUDED` line beneath it. A repaired row names its commit, which rule 4 resolves with `git cat-file`, carries a reason at rule 5's floor because that field is the only thing claiming the defect is gone, keeps the DERIVED anchor, and is counted by a ratchet of its own. It is deliberately not a status and does not come out of `open`: the construct is still there and still held exactly once, so an edit deleting A4's clause would restore the defect with the row unchanged, which is `check-ai-checkpoint-monotonic.mjs` rule 1's job and not this gate's. 29 self-test cases, a number this row carried as 24 and then 25 while the suite grew",
  },
  {
    file: 'check-ai-module-collisions.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 02-module-map.md, section 4",
    // TWO RULES, AND THE SECOND IS HERE BECAUSE NO MODULE GRAPH CAN ANSWER IT. Rule 1 keeps one home
    // for the word `providers`, which section 2 measured as the collision that had the LLM egress
    // adapters in `src/providers/` and the 1,325-line AdonisJS service provider in
    // `packages/ai/providers/`, one directory apart. Wave 1 resolved it and this is what stops it
    // being re-overloaded.
    //
    // Rule 2 is the half of section 4's diagnostics rule that is not a layering rule at all. "Every
    // file in `diagnostics/` must be imported by `boot/` and by nothing else" has two directions:
    // nothing outside `boot/` may import one, which is an edge and which
    // `ai_module_layering.spec.ts` holds, and `boot/` must import every one, which is the ABSENCE of
    // an edge. A spec written over an edge list answers an absence only by accident, and section 4's
    // own reason is a measurement: the fourteen checks "have zero consumers in `src/` today and
    // nothing would notice a fifteenth that was written and never wired".
    why: 'the two name collisions of the AI module map, held from outside the suite. Rule 1: no directory named `providers` exists outside `src/egress/`, tested on the PARENT rather than on a prefix, so `egress/providers` is the one home and `egress/wire/providers` is not. Rule 2: `boot/` imports every doctor check of `src/diagnostics/` and nothing outside `boot/` imports any, which catches a doctor check written and never wired, a thing no module graph can see because it is the absence of an edge. It REFUSES rather than passing when `src/diagnostics/` is empty, since rule 2 would then hold over nothing. Static imports only, which is the same bound the layering spec declares. **ITS SUBJECT WAS THE DIRECTORY LISTING UNTIL 2026-12-05 AND THAT WAS A PROXY, not the rule**: wave 9 put a TYPE module in there, `ai_doctor_check.ts`, which declares the narrowing the nineteen factories return, and the gate reported it as "a check that was written and never wired" when nothing in `boot/` imports it because there is nothing to import at runtime. The subject is now every member with a RUNTIME export, derived through `hasRuntimeExport` rather than through an allowlist, because a module that exports no value cannot be a check nobody wired and the rule\'s own sentence is false of it; an allowlist would have admitted that one file and left the next type module to be found the same way. **AND ITS WALK READ GENERATED OUTPUT AS SOURCE UNTIL 2026-12-12, which is the same class one directory up**: it skipped a hand-written `node_modules`, `build` and `temp`, and nobody had ever run this package\'s own `test:coverage`, so the day somebody did, c8 wrote an html report that MIRRORS the source tree and rule 1 reported `coverage/lcov-report/src/egress/providers` as a second home for the word. The skip set is DERIVED from `git ls-files --others --ignored --exclude-standard --directory` now, which is the question `.gitignore` already answers, and it asks for IGNORED paths rather than tracked ones on purpose, because an untracked directory git does not ignore is a module somebody has not added yet and belongs in the subject. The three names stay as a floor so a caller passing no set never walks `node_modules`. 22 self-test cases, eight of them over the filter, including an `export` keyword inside a comment, four over the ignored set, and the real proof is that the generated tree was still on disk when the repair was watched going green over it',
  },
  {
    file: 'check-ai-wire-bound.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 05-egress.md, W1",
    // IT HOLDS THE RESIDUE AND DELIBERATELY NOT THE INVARIANT. W1 asks for a scan that bans
    // `.getReader()` outside the owner and requires every `deps.fetch(` to pass `maxBytes`. The
    // second half is not written and must not be: EGR-01 made `maxBytes` a REQUIRED field of
    // `SafeFetchOptions`, so a call with no ceiling does not compile, and a guard holding what the
    // compiler already holds is the redundant device this bundle punishes. The same goes for the
    // `+=` on an accumulator and for handing a dialect parser an unowned stream: both are compile
    // errors, both measured by planting. What is left is W1's own "what is not closed" paragraph,
    // and that is all this file is.
    //
    // RULE 1 CHANGED SHAPE ON ITS FIRST RUN OVER THE REAL PACKAGE, which is the row's best
    // argument. It was written as W1 words it, one owner for `getReader()`, and
    // `embedding_ingestion_service.ts` refuted it: that method takes a reader to drain a fetched
    // document, bounds the bytes DURING the transfer and cancels in its own `finally`, which is the
    // same discipline and a violation of nothing. A single-owner rule would have forbidden correct
    // code and the ledger row excusing it would have hidden the property worth holding, so the
    // subject is the OBLIGATION: whoever takes a reader cancels it on an enclosing `finally`.
    // Releasing the lock is not closing the socket, and that distinction is the whole of the leak
    // `streamBytes` carried from the day it was written.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, both rules, each restored by the inverse edit rather
    // than by `git checkout --`: putting `reader.releaseLock()` back in `ownedChunks` turns rule 1
    // red, and adding a `let x = ''` grown with `+=` beside the framer's buffer turns rule 2 red
    // while the `carry` one line below, declared empty and only ever assigned whole, stays clean.
    why: "W1's residue, which is the half of the wire bound no type reaches. Rule 1: every `getReader(` call has an enclosing `finally` that cancels, judged by brace matching outward four blocks rather than by a line range, admitting both `await reader.cancel()` and the `cancelQuietly` helper, and refusing a cancel that runs before the read. Rule 2: no local in `src/egress/wire/` is declared empty and then grown, which is the `let text = ''` W1 names as the residue the brand cannot constrain, with BOTH halves required so the framer's one-character `carry` is admitted and a counter is not; reported by name against a `JUDGED_BOUNDED` ledger that is empty today and only shrinks. Comments are stripped, so the word in prose is never a finding. Both rules have a floor that REFUSES rather than passing: rule 1 when the site it was written for no longer calls `getReader(`, rule 2 when the wire directory is empty. A scan is weaker than a type and this is the weaker half of W1 on purpose. 20 self-test cases",
  },
  {
    file: 'check-ai-money-mint.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 08-cost-quota.md, Q1",
    // WHAT THE INVARIANT IS, SO THIS ROW IS NOT READ AS MORE THAN IT IS. Q1 is a pair of brands,
    // and the brands are the mechanism: `estimateWorstCaseMicros`, `perThousand`,
    // `estimateInputTokens`, `estimateImageTokens`, `CostPlan.worstCaseMicros`, `.meter` and
    // `.meterInput` return `WholeMicros` or `WholeTokens`, so `return perCall * calls + ...` stops
    // compiling with TS2322, measured by planting it. This file is the residue every brand leaves.
    //
    // THE DEFECT IT CLOSES WAS TWO DOCUMENTED CONTRACTS WITH NO MECHANISM BETWEEN THEM. The
    // estimator's docblock promised it "rounds UP to whole micros" and gave the reason; the body
    // never rounded the total, because `priceFloor` hands back a price component exactly as the
    // host declared it, so a `requestMicros` of 0.4 left the function as 0.4 and reached the
    // reserve amount, `estimatedCostMicros` on an append-only audit row, and an integer column
    // whose checksum then reads a truncation of what the row stores. `isPriceComponent` admits the
    // fraction one screen below, and Q1 keeps admitting it on purpose: a host shipping
    // `requestMicros: 0.4` keeps working and is charged one micro, rather than meeting a new 402
    // on an upgrade.
    //
    // AND IT CLOSED AN R6 NOBODY HAD FILED, which is the thing worth carrying out of this rail.
    // `estimateImageTokens` answered `Number.POSITIVE_INFINITY` for "this image cannot be
    // measured", which is an absence wearing the representation of an answer, inside the function
    // that prices pictures. A whole-number brand cannot carry infinity, so the arm had to become
    // `null`, and typing it is what showed what the number did: a host that sets no
    // `maxRequestMicros` has a cap of `Infinity`, so `worstCaseMicros > cap` compares `Infinity >
    // Infinity`, finds it NOT greater, admits the request and places a hold of `Infinity` micros
    // that core's `Math.floor(worst) > 0` precondition accepts. The gate's own
    // `image_price_unknown` arm covers the no-divisor half and never covered the unreadable-
    // dimensions half, which its comment claimed was "refused upstream": `image_gate.ts:368` is
    // what refuses it, one layer out, and this was the backstop that did not back anything.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, all three rules, each restored by the inverse edit
    // rather than by `git checkout --` because the repair it sits on is uncommitted: a
    // `(requestMicros * 3) as WholeMicros` in `cost_gate.ts` turns rule 1 red naming the line, the
    // mint's `Math.ceil` changed to `Math.floor` turns rule 3 red, and renaming `wholeTokens`
    // turns rule 2 red naming the brand whose mint went away.
    why: "Q1's residue, the hole every brand has, which is that the compiler accepts the claim from anybody who asserts it. Rule 1: no cast to `WholeMicros` or `WholeTokens` outside `packages/ai/src/cost/money.ts`, in all three spellings TypeScript has, with `satisfies` deliberately admitted because it checks rather than asserts. Inside the mint module the two casts ARE the mints. Rule 2: both mints are reached and both brands are named in a type position, in both directions, plus the half the brand scan it was modelled on does not need, that the module still CONTAINS both mints, since a brand whose mint was deleted leaves every cast in that file reading as the mint it no longer is. The declaring floor is one module and not two, because `cost_gate.ts` is the whole arithmetic surface by I10 and a second one would be the drift I10 spends a scan preventing. Rule 3: no `Math.floor` or `Math.trunc` in the mint module, which is DECLARED as the weakest of the three and is defeated by `| 0` or `~~x`; what actually holds the direction is a unit spec asserting `wholeMicros(0.4) === 1`, and the rule is here only because the file is two functions long. WHAT IT CANNOT DO, in Q1's own words: the brand carries WHOLE, never UP, so `wholeMicros(Math.floor(x))` at a call site type-checks and passes all three rules, because `Math.floor` is legitimate in a request-path module that floors token counts at four other boundaries. What the rules buy is that the shaving has one two-function file left to hide in instead of five arithmetic expressions across 800 lines. Comments are stripped before every rule looks, which is the mistake a parser of mine shipped in D4: it read the comment explaining a defect and reported OK over the defect. 32 self-test cases, over a table that carries five brands now and whose name describes three of them",
  },
  {
    file: 'check-ai-reserve-choke.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 08-cost-quota.md, Q2 and Q9's enforcement half",
    // WHY A SCAN, WHEN THE REST OF THIS RAIL IS TYPES. The package spent an entire structural
    // scan, I10, proving who may RESOLVE a price, and had no rule about who may PLACE the hold.
    // Three implementations of the estimate-to-reserve step followed, with the engine's
    // precondition restated in two and absent from the third, and that absence is a confirmed
    // critical: the engine demands `Math.floor(worstCase) > 0` and refuses with an UNTYPED
    // `Error`, so a host pricing a model at nothing had every async ingest to it answer
    // `rate_limit_unavailable`, a retryable 503 for ever, naming the rate limiter while the cause
    // sat in the price book. No type says "there is no second place this could be missing from".
    //
    // RULE 6 IS NARROWER THAN THE INVARIANT THAT ASKED FOR IT, AND THAT IS THE ROW'S FINDING. Q9
    // words the settle rule as "`money.ts` and `cost_gate.ts`, the currency side keeping its own
    // settle inside `resumeCostHold`". Written that way it is RED the day it lands, on a site
    // neither Q2 nor Q9 names: the streaming spine settled the currency hold incrementally from a
    // third file. So Q2 moved the currency settle into `money.ts` as `settleCostMicros` and the
    // rule is one file. Two things came with the move: the clamp counter reads the engine's own
    // `clampedBy` instead of re-deriving `micros > held` one layer out, and the spine's `clamped`
    // flag is gone, which was documented as counting once per stream and actually HID every later
    // clamp of a long one.
    //
    // AND THE MOVE FOUND A FALSE WITNESS, which is worth more than the rule. Six quota fakes in
    // this package answered `clampedBy: 0` over every settle, including one titled "an
    // under-estimate is clamped by the rail and COUNTED" handing 5,000 micros to a hold of 12.
    // That case passed because the code under test did the clamping itself, so the spec asserted a
    // property of the rail that the rail did not have and the subject supplied. Reading the
    // engine's answer is what made it red. Every fake answers through one `settledLike` helper now.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, every rule, each restored by the inverse edit rather
    // than by `git checkout --`: a reserve in `ai_budget_controller.ts` turns rule 1 red; moving
    // the mint's single reserve into a private helper IN THE SAME FILE turns rule 2 red while
    // every count stays at one, which is the point; `plan!.quota` in the retrieval service turns
    // rule 3 red; and the spine settling by hand again turns rule 6 red.
    why: "Q2's choke and Q9's settle rule, six rules over `packages/ai/src` with comments stripped. Rule 1: a rail `.reserve(` lives only in a declared owner and each owner names its rail, held in BOTH directions, so an undeclared file that reserves is red and a declared owner that stopped reserving is red too. Rule 2: the currency owner reserves exactly once AND that one call sits inside `reserveCostPlan`'s own brace span, because a count is not a locator, which is the lesson `check-ai-invariant-18.mjs` paid for in D4 when it counted sites without locating them and a plant kept the count at one. Rule 3: a token owner's reserve names `AI_TOKENS_QUOTA` or the spine's narrowed `options.quota` as its SECOND argument, which closes the one escape the file rule leaves, a currency reserve written inside a token owner; a call whose arguments are reflowed off the line is REPORTED rather than skipped, since a silent skip is how an argument rule becomes decoration. Rule 4: no cast to `PlacedCostReservation` outside the mint module. Rule 5: every mint is reached from outside its own module, so a choke nothing goes through cannot forbid a shape nothing produces. Rule 6: a metering `.settle(` lives only in `cost/money.ts`, and the hard part is not the allowlist but that `.settle(` is not one subject: `AiActionLedger.settle` is a different method on a different rail with two production sites, a receiver-name pattern cannot tell them apart and is evaded by a rename, so those two are DECLARED by file and receiver and held in both directions. WHAT IT CANNOT DO, in those words: it cannot see a caller that obtained a rail some other way, which no source rule reaches; it says nothing about whether a token reserve's AMOUNT is right, which is Q3's subject in wave 10; and rule 3 reads one line, so a quota name computed into a local is invisible to it. `08-cost-quota.md`'s honesty bound says the choke scans leave the mint modules as their own blind spot, and rules 2 and 6 are stronger than that: a second bare reserve in the cost gate is caught by the count, and a second settle in `money.ts` is the only residue left. 30 self-test cases, one of which was mine written wrong first: it asserted zero findings over a file set that did not contain the declared rows, so it was measuring the both-directions half rather than the claim it named",
  },
  {
    file: 'check-ai-host-seams-raced.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 08-cost-quota.md, Q6",
    // THE DEFECT WAS A CONVENTION. Racing a host callback was opt-in by remembering to add a
    // `*TimeoutMs` field beside it, and three separate findings in the audit each claimed to be
    // "the only unraced host seam", which is what a per-claim panel looks like from the outside.
    // The invariant is not "wrap the price book": it is that the enumeration stops being something
    // somebody holds in their head. The compile-forced half is a required third argument on
    // `ModelPriceResolver`, which made both `.priceBook(` call sites stop compiling and threaded a
    // signal through `resolveModelPriceVerdict`, the router's seam and `reserveForOffload` across
    // eight gate call sites in five files.
    //
    // MY FIRST TABLE WAS WRITTEN FROM THE DOCUMENT AND THE DERIVATION REFUSED EIGHT OF ITS ROWS,
    // which is the best argument for the rule existing at all. Eight named fields that do not
    // exist under those names, and one real field, `audit.replication.sink`, had no row. A table
    // maintained by hand against prose is the thing this scan replaces, and it failed in exactly
    // that way before it shipped.
    //
    // AND THE DERIVATION HAD TO BE WIDENED BEFORE IT SAW ITS SUBJECT. Written as the invariant
    // words it, "every function-typed field", it found sixteen and silently dropped four raced
    // ones: `models.catalog`, `vision.preparer`, `documents.paginator` and `extract.parseOutput`
    // are INTERFACES carrying a method beside a `contractVersion`, this package's own shape for a
    // versioned seam, so the field is an object rather than a function. A rule blind to one of
    // those would have let the next object seam ship unclassified. With a call signature or a
    // method member reading as a callback, the corpus is TWENTY, which is the count
    // `11-host-seams.md`'s own table carries, arrived at independently.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, every rule, each restored by the inverse edit: an
    // `onSpend?: (micros: number) => void` added to `AICostConfig` turns rule 1 red naming the
    // field; awaiting the price book bare turns rule 3 red naming the line; and a row for a seam
    // that does not exist turns rule 1 red in the other direction.
    why: 'Q6\'s derived corpus, three rules over `define_config.ts` and the one file I10 proves is the only `.priceBook(` caller. Rule 1: every function-typed or method-bearing field of a host-config interface has a row in `HOST_CALLBACKS`, held in BOTH directions, so a callback the config grows tomorrow is a red build until somebody classifies it and a row whose field is gone is red too. The corpus is DERIVED, and the derivation declares its reach: a field whose type is a name imported from another module is resolved ONE hop through the relative import map, which covers every such field in the tree, and a name that resolves no further is reported UNDECIDABLE rather than assumed to be data, because "not a callback" is the answer that would make this scan decorative. Rule 2: a row declares its mechanism from a closed four, `raceDeadline`, `own-race`, `not-awaited` or `none`; a raced row says WHERE so a reader can check rather than believe, and an unbounded one carries a ticket naming the rail that closes it. SIX rows are unbounded today and that is the scan doing its job: three of them are this rail\'s by the fold decision of 2026-11-18 and three belong to the egress, config and companion rails. Rule 3 is DECLARED CRUDE: a proximity read that every `.priceBook(` sits inside a `raceDeadline(` and that the file composes a deadline at all. WHAT IT CANNOT DO, in those words: it cannot tell whether a host honours the signal, which nothing in this process can, since racing frees the request, the connection and the liveness handle but cannot stop code already running; it cannot see a callback a host passes other than through `config.ai`; and rule 3 is one file deep because I10 is what makes that file the only one worth reading. The measurement also corrected the invariant: the split is seven raced by deadline, two by their own race, five not awaited and six unbounded, where the document says nine and four. 31 self-test cases, six of which failed first because the reverse direction read a module-level constant, so a fixture could never be judged alone; the table is an argument with the shipped one as its default now, which is the arrangement `check-ai-wire-bound.mjs` already uses for its ledger',
  },
  {
    file: 'check-ai-host-seam.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 05-egress.md, W4",
    // THE DEFECT WAS THAT A HOOK WAS A FUNCTION. Nine seams in this package already raced a
    // host callback correctly by hand and one memoized correctly by hand, so the reason a tenth
    // was being written was that "wrap it yourself" was the contract. `HostSeam` is a union
    // whose arms are not all callable, which makes `await resolver(tenant)` a compile error and
    // is what enumerated all eleven call sites when the field changed. This scan holds only the
    // three things a compiler cannot say: where a seam is run, where a scope is minted, and
    // which abort controllers in this package are the real source of a signal.
    //
    // RULE 2 WAS WRONG TWICE ON ITS FIRST RUNS AND BOTH ARE RECORDED IN ITS DOCBLOCK. Written
    // as "every textual read of a seam field must reach the door" it reported NINETEEN
    // violations over the real tree, all of them presence tests: the mount gate asking whether
    // the hook exists, the compliance posture reporting whether residency is configured, boot
    // validating its type. A presence test is the opposite of the defect, since it is what makes
    // an absent hook a decision. Then, narrowed to applications, THE PLANT THAT MATTERS
    // SURVIVED: restoring the shipped defect as `await (resolver as (t: unknown) => unknown)
    // (tenant)` left the guard green, because every reader binds the hook to a local first and
    // the rule watched `ai.residency(` only. So a local bound to a seam field is tracked now,
    // within its own brace span rather than the file, which a short local name reused three
    // functions down had already made necessary.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, five plants and two null arms, each restored by the
    // inverse edit rather than by `git checkout --`: a second `invokeSeam` turns rule 1 red; the
    // cast-and-apply and the cast-at-the-binding-and-apply both turn rule 2 red, naming the
    // local; a spare controller turns rule 3 red; a scope minted in the gate turns rule 4 red.
    // Renaming the local throughout and adding a comment that says "do NOT new
    // AbortController() here" leaves every rule silent.
    why: "W4's scan, four rules over `packages/ai/src` with comments AND string literals stripped. It deliberately does NOT enumerate the host callbacks: `check-ai-host-seams-raced.mjs` derives that corpus for Q6, and a guard holding what another guard already holds is the redundant device this bundle punishes. Rule 1: `invokeSeam` is declared exactly once, in `runtime/host_seam.ts`, is not exported, and is called exactly once, so the one place a host hook is APPLIED is four lines inside the function that composes the deadline and races the wait. Rule 2 has two halves over a DERIVED subject, the fields of `define_config.ts` whose type resolves transitively to `HostSeam`: every such field must be read at least once in a brace span that reaches `callHostSeam(`, directly or through a function declared in the same file that does, which is the R4 half and is red both when nothing runs a hook and when everything that runs it bypasses the door; and a seam must never be applied or cast, since the type is a union whose arms are not all callable and a cast is the only route left open. Rule 3: every `new AbortController()` carries a row with a reason, held in both directions, which is a CENSUS and not the two-entry allowlist W4 predicted, because the tree has eighteen and most of them are correct; the one site the review accepted as a violation carries a ticket rather than being quietly allowed. Rule 4: the two scope mints are called only in declared producer files, both directions, which is the scan the invariant says stands in for a type it cannot have. WHAT IT CANNOT DO, in those words: it cannot tell whether a host honours the signal it is handed, which nothing in this process can; it cannot see a seam a host supplies by some route other than `config.ai`; rule 2 is one hop deep inside one file, so a reader that hands its seam to a helper in another module reads as not reaching the door, which is the safe direction; and rule 3 says only that somebody wrote down why a controller is there. 33 self-test cases",
  },
  {
    file: 'check-ai-catalog-bounds.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 05-egress.md, W5",
    // THE DEFECT WAS A BOUND ON THE CONTAINER AND NONE ON THE LEAVES. The catalog refused more
    // than 512 rows before walking one, and then admitted a row carrying a megabyte in its id,
    // or in the single element of a `capabilities` array whose LENGTH passed because it held one
    // item. Both axes reached the router, the guard metadata and a refusal detail.
    //
    // WHY A SCAN AND NOT A TYPE, since this bundle prefers the type: `ModelCatalogEntry` is
    // published with `readonly id: string`, so branding the leaves breaks every host that builds
    // a row, which W5 considered and rejected in those words. What a scan can do instead is make
    // the corpus derived.
    //
    // TWO OF ITS FIVE PLANTS SURVIVED THE FIRST RUN AND BOTH WERE HOLES IN THIS FILE. A string
    // blinder ate rule 4’s own subject, because the refusal messages are template literals
    // carrying `("${named}")` and a blinder that knows `'` and `"` but not a backtick blanks
    // everything from that quote to the next one, `${row.id}` included. And rule 3, which says a
    // judge is declared ONCE, was reading the two-file corpus the other rules need, so a second
    // `boundedString` planted in the router was invisible. Both are recorded where a reader
    // meets them.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, five plants and one null arm, each restored by the
    // inverse edit: the capabilities ELEMENT call removed turns rule 1 red naming the array; a
    // `vendorNote?: string` added to the published row type turns it red UNEDITED, which is the
    // mutant the invariant asks for; the acceptedFormats length bound removed turns rule 2 red;
    // a second `boundedString` in the router turns rule 3 red; and the raw id back in a provider
    // refusal turns rule 4 red. Renaming the element local throughout and adding a comment that
    // interpolates `${row.id}` inside it leaves every rule silent.
    why: "W5's derived corpus of string leaves, four rules. The subject is DERIVED from the `ModelCatalogEntry` declaration rather than listed, which is the whole reason it is worth having: a field added to a published row type next year is a red build until it is bounded. Rule 1: every string-shaped leaf reaches `boundedString(` inside the brace span of `admitEntry`, where an ARRAY leaf is satisfied by a call on a local the file binds from it with `for (const x of row.f)`, because the ELEMENT is the leaf and that is the distinction the invariant's own mutant tests; a leaf bounded by another mechanism carries a row in `BOUNDED_ELSEWHERE` with its reason, held in both directions, and two do: `status` is bounded by membership of a four-word vocabulary and `statusOn` by a real-calendar-date test, both tighter than a ceiling. A leaf whose type this scan cannot resolve is reported UNDECIDABLE rather than assumed to be a number, which is the posture `check-ai-host-seams-raced.mjs` had to be taught after it answered \"not a callback\" to everything it could not read. Rule 2: every array leaf is ALSO bounded in length, because bounding each element and leaving the array free moves the same megabyte into a list of short words. Rule 3: `boundedString` is declared exactly once, over the whole package and not over the two files this scan is about. Rule 4: no refusal interpolates the raw `row.id`, since `admitEntry` put it into seven messages and a megabyte in an id became a megabyte in an operator's log; the id length is admitted, because a count is not a value. WHAT IT CANNOT DO, in those words: it cannot say the ceiling is RIGHT, only that one is applied; it reads the declaration syntactically rather than through a checker; and it says nothing about the dedupe, because the pair key is data and W5 states that. 26 self-test cases",
  },
  {
    file: 'check-ai-catalog-bound-consumers.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 05-egress.md, W7",
    // THE DEFECT WAS A FIELD WITH NO READER, which is the R4 shape this rebuild is named after.
    // `ModelCatalogEntry.maxOutputTokens` was documented ("a request asking for more is bounded
    // to it"), validated at admission as a positive integer, carried on the admitted row, and
    // read by nobody on the way to the wire: `RouteChoice` carried the whole entry and the
    // re-route helper dropped it, so a tenant routed to a 4k model under a 32k ask reserved and
    // dialled for 32k. The second half is the same shape one layer over: `resolveModel` returned
    // the empty string and sent it, while the embedding provider had refused that state all
    // along.
    //
    // ONE OF ITS THREE PLANTS SURVIVED THE FIRST RUN AND THE HOLE WAS MY OWN DESIGN. The clamp
    // lives in `config/model_catalog.ts` because `AI_MODULE_GRAPH` admits no edge between the
    // chat rail and the extraction rail, which is the same file `BOUND_CONSUMERS` is declared
    // in, so a row renamed off its consumer still found the new name: in the row. The table is
    // removed from the searched text now, and the case that pins it drives the real shape.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, three plants: `maxImageBytes?: number` added to the
    // published row type turns rule 1 red UNEDITED, which is the mutant the invariant asks for;
    // the consumer row renamed turns rule 2 red; the refusal removed from the streaming base
    // turns rule 3 red. The two witnesses were watched too, the clamp term deleted and the
    // refusal removed, each reddening its own case by name.
    why: 'W7\'s generated corpus, three rules, and an HONEST WEAK MECHANISM in those words: nothing here can tell "applied" from "named in a file somebody pointed at". Rule 1: `CATALOG_DECLARED_BOUNDS` is the optional NUMERIC fields of `ModelCatalogEntry`, held in both directions, so a bound added to the published row type is a red build until somebody says where it is applied, and a tuple member the type lost is red too. Rule 2: every bound names a file that exists and a SYMBOL that file contains, which is the weak half, because a file is not an answer; the `BOUND_CONSUMERS` declaration is removed from the searched text first, since the clamp lives in the same file as the table and a row renamed off its consumer was otherwise satisfied by its own text. Rule 3: both provider bases that resolve a model refuse an empty one, scoped to `providers/**` and saying why, because `builtinDefaultModel` defaults to the empty string and the streaming base used to SEND it while the embedding provider had refused all along. WHAT IT CANNOT DO, in those words: it cannot say a bound is applied; it reads the declaration syntactically, so an optional numeric field hidden behind a type alias falls out of the corpus, which is why the tuple is `as const` rather than derived at runtime; and rule 3 is a text rule over two files, so a provider resolving its model somewhere other than a function called `resolveModel` is outside it. The population none of this reaches is the host subclass that overrides `resolveModel` or `requestBody`, which W7 states and which the conformance harness wave closes. 22 self-test cases',
  },
  {
    file: 'check-ai-doctor-nonempty-verdict.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 05-egress.md, W8",
    // THE SHAPE IT WATCHES: in a doctor report `[]` means "I looked and found nothing wrong",
    // and two checks answered it for "I looked at nothing". The endpoint probe iterated zero
    // registered providers, which is exactly what a host that allow-lists a provider name whose
    // registration never ran gets, and the sunset check reads a catalog per tenant, so a
    // `--tenant` filter matching nothing read nothing. Both are fixed and both have witnesses.
    //
    // ITS OWN SCAN FOUND A THIRD, `ai_embedding_binding_check.ts`, which walked `ctx.tenants`
    // with no length test and is repaired in the same commit. Four more loops are declared as
    // needing none, each with the reason: three are nested leaves of a population the outer loop
    // already covers, and the circuit snapshot reports its posture before the loop.
    //
    // THE CODE READER WAS WRONG TWICE AND BOTH ARE RECORDED IN IT. It matched `code:` followed
    // immediately by a quoted word, so `ai_provider_circuit_half_open`, which is chosen by a
    // ternary, was invisible to a rule whose whole subject is the set of codes. Widened to read
    // every literal in the expression, it then reported `code: string` on three POSTURE
    // INTERFACES as undeclared codes: a declaration says what type a field has and never what
    // value it receives, which is the fifth time a reader of mine has confused the two. And the
    // first DOCTOR_CODES list was written from what I expected the names to be: the rule
    // rejected more than half of it, so the list is derived through the guard’s own exported
    // reader now rather than a second copy of the pattern.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, four plants, each restored by the inverse edit:
    // either zero-population verdict removed turns rule 1 red naming the population; a new
    // issue code turns rule 2 red; the same code without its prefix turns rule 3 red.
    why: "W8's narrow scan, three rules, and the invariant calls it an HONEST WEAK MECHANISM in those words: it prevents nothing. A later check can return `[]` for an empty population in a shape this rule does not read. What it buys is that the two checks that did it no longer do, and that the codes exist for an operator to alert on. Rule 1: a `for (const x of p)` inside a `run(` must be preceded, inside the same brace span, by a length test on THAT population; four loops carry a row saying why they need none, each naming the file and the population, and the reverse direction is held too. Rule 2: every issue code the checks can produce is in `DOCTOR_CODES`, both directions, because a code is the only thing an operator can alert on. Rule 3: a code expression yields at least one `ai_`/`app_`-shaped literal, which is what stops the shape filter rule 2 needs from being a silent skip. WHAT IT CANNOT DO, in those words: it cannot tell whether the issue a check pushes for an empty population SAYS anything useful, only that one exists; it reads `for (const … of …)` and not `.map`, `.filter`, `.forEach` or a `while`; it says nothing about a check that returns `[]` before reaching a loop, which is correct for a check whose subject is not configured; and a code computed into a local before the push is invisible to rules 2 and 3 alike, which nothing in the tree does today. 18 self-test cases",
  },
  {
    file: 'check-ai-queue-dispatch-choke.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 08-cost-quota.md, Q7",
    // THE DEFECT WAS THE CEILING'S ADDRESS. `AI_BATCH_PAYLOAD_MAX_BYTES` was attached to one
    // payload SHAPE and applied from the controller, so `AiIngestionQueue.submit` beside it
    // dispatched whatever it was handed with no size check at all: `sourceUrl` carries no length
    // bound, the payload carries two reservations and the metadata, and Redis accepts a
    // multi-megabyte entry without complaining once. A field-level bound closes only the field
    // somebody thought of, and the next unbounded field arrives with the next payload version.
    //
    // TWO PLANTS SURVIVED THIS GUARD AND BOTH WERE REAL HOLES IN IT, which is the row's best
    // argument. Moving the dispatch into a private helper left the tree with no `dispatch(` at all
    // and every rule was TRUE of that: the mint still had callers, still named the ceiling, still
    // measured bytes. An empty subject is a finding now. And changing the comparison to
    // `bytes > Number.POSITIVE_INFINITY` left the rule green because the ceiling's NAME still
    // appeared two lines down in the refusal message, which is "a counter is not a locator" in a
    // rule of mine, so the name has to sit in a relational expression.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, each arm restored by the inverse edit: a
    // `q.dispatch(1)` in `ai_embed_controller.ts` turns rule 1 red naming the line, the moved
    // dispatch turns rule 2's floor red, and the infinity comparison turns rule 4 red.
    why: "Q7's single mint, held by FILE rather than by property name, which is the review's own correction: a pattern like `\\.queue\\.dispatch\\s*\\(` is evaded by `this.#queue` or `deps.rail` on the first attempt. Rule 1: a call to the queue rail's `dispatch` appears only in `async/ingestion_queue.ts`, so a second site is a payload shape reaching Redis unexamined. Rule 2: inside that file it appears only within `#dispatchBounded`, held by BRACE SPAN rather than by a count, because a count is not a locator and moving the call to another method keeps every count the same, which is the lesson `check-ai-invariant-18.mjs` paid for in D4; plus a floor, since a module that dispatches nowhere satisfied every other rule. Rule 3: the mint has callers from outside its own body, which is the anti-inert half, because a guard that only forbids can be satisfied by deleting the feature. Rule 4: the mint COMPARES something against `AI_QUEUE_PAYLOAD_MAX_BYTES` and measures the payload with `Buffer.byteLength`, because rules 1 to 3 are all true of a sole dispatch that bounds nothing. WHAT IT CANNOT DO, in Q7's own words: the file-level scan does not stop a third method inside that module being written around the mint. Rule 2 reduces the residue to a method that calls the MINT and then does something unbounded of its own, which no source rule sees, and it says nothing about a host's own queue implementation, which is the host's. The behavioural half is three cases in `behavior_ingestion_offload_lifecycle.spec.ts` driving the SINGLE-ingest path, which is the one that had nothing, and asserting the CLASS of the refusal too: an over-large payload is the caller's error, so it is a 400 naming the ceiling rather than the `ingestion_queue_unavailable` 503 the dispatch catch produces, which would invite a retry that cannot succeed. 20 self-test cases",
  },
  {
    file: 'check-ai-chain-verify.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 09-audit-chain.md, A2 and A3",
    // ONE GUARD FOR TWO INVARIANTS, because they are one refactor and one subject. A3 moves the
    // fold out of the writer and the signature it moves TO is A2's, so they land together: a
    // verdict union shipped before the brand is strictly worse than shipping nothing, since it
    // retires three high findings without closing them.
    //
    // THE DEFECT: `verify` returned `{ ok: true, checked }` from a fold that only ever visits rows
    // that EXIST, so a truncated tail, a wiped tenant and an empty table all got the answer an
    // intact chain gets. No per-row check can notice a row that is not there.
    //
    // AND THE REVIEW'S FATAL FINDING IS WHY RULE 3 EXISTS. The first design specified the anchor as
    // a plain structural interface while branding `IsoInstant` one invariant earlier, and the fold
    // holds `prevTenant`, `prevSeq` and `prevChecksum`, so it could synthesize its own anchor from
    // the rows it had just walked, typecheck, and reproduce the exact false green with the named
    // boundary guard still green because the member was PRESENT and merely a lie.
    //
    // THREE OF ITS READERS WERE WRONG ON THE REAL TREE AND EACH CORRECTION IS IN THE SOURCE. The
    // statement folder broke only on `)`, so the advisory lock's `])` swallowed the tail read two
    // lines down and reported the lock as a chain read. The marker was read from a fixed window,
    // which attaches the PREVIOUS statement's marker to a bare `rawQuery` sitting close to it, and
    // is now the contiguous comment block plus wrapper lines, since `const rows = rowsOf(` sits
    // between a marker and the call it belongs to. And `readsChain` matched only `${table}`, which
    // left `existence` legal for a shape it never examined: the doctor's probe passes the table as
    // a BIND.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, each arm restored by the inverse edit.
    why: "A2's and A3's residues, which are the cast and the SQL. What needs no scan is said rather than claimed: `verifyChain` takes a page source and no `AuditDb`, so writing a SELECT there is a COMPILE error because there is nothing to call `rawQuery` on, and producing `intact` requires an `AnchorReconciliation` whose only producer takes an `AnchorSet` whose only producer reads the two checkpoint tables. Rule 1: every `rawQuery` reaching the chain table through one of its file's bindings declares `// chain-read: <kind>`, with the binding RESOLVED first because no SQL in this package names the table, held against a floor of eight in both directions. Rule 2: a kind is legal where it means something. `paged` only in `audit_chain_read.ts`, which is A3's address rather than its clause: bounding the one SELECT somebody noticed leaves the next unbounded row-yielding read free to be written, and the package had already proved that matters, since `exportStream` beside it was a correct keyset pager. `aggregate` only where the SQL carries an aggregate call AND no column list, which is the mutant A3 names, the 26-column SELECT annotated as an aggregate. `existence` only for `to_regclass`. `point` only for one row with a LIMIT and no column list: a FOURTH kind the document does not have, declared, because the reconciliation needs the anchor's own row by primary key and calling that `existence` would widen a kind whose definition is one probe. `write` is a FIFTH, legal only in the writer, because the rule's subject is every statement interpolating the chain table and the append is one. Rule 3: no cast to `AnchorSet` or `AnchorReconciliation` outside `audit_anchor.ts`, and exactly two mints inside it, one per brand. Rule 4: the fold's module names no `rawQuery`, no `AuditDb` and no `getDb`, which the compiler already enforces for the SELECT; what the text rule adds is that a client cannot creep back through an options bag, which would compile. WHAT IT CANNOT DO: SQL assembled some way the resolver does not recognise is invisible, and an unparseable interpolation in a file that binds the table is REPORTED rather than skipped, which is A3's own known-uncaught posture in its own words. 35 self-test cases, the real package judged last. RULE 6 IS A6's SCAN HALF AND ITS PROPER HOME DOES NOT EXIST HERE: A6 specifies widening `scripts/check-no-silent-catch.mjs` and cites its line numbers, and that script lives only in the frozen monorepo, carried in this register as AWAITED for sol's wave 5. So A6's fix-order row, which says the invariant's own fix would fail the gate it introduces, is MOOT: there was no gate to fail and the half A6 calls a scan was held by nothing. A rule with one subject is the device this bundle punishes, so it is a sixth rule here rather than a fifth file, and the subject fits, since the fan-out is what carries the chain's rows off the box. It requires a catch in the writer to bind its error, emit a guard or rethrow: `catch {` with only a comment in it is the shape that shipped, where the comment was TRUE, anchoring is best-effort, and the SILENCE was the defect. RULE 5 IS A5's AND IT IS IN THIS GUARD RATHER THAN A FIFTH FILE, because the subject is one thing: A2 says only persisted anchors may mint a verdict about the chain table, A3 says only one module may page it, and A5 says only a coercion minter may bind into it or fold into its checksum. It bans `as AuditBind` outside the writer and holds the mint count at ONE, in `mintBind`, which every one of the five minters funnels through. That count was declared as two on the reasoning that `bindValue` is a second cast, and the real tree refuted it in one run: the unwrap casts AWAY from the brand, which this rule does not match and should not, since a brand on a primitive has to be removable somewhere and that removal is not a mint. The cast is the whole residue of A5, whose other half is a compile error: `tokens: entry.tokens` stops compiling because a bare number is not an `AuditBind`, a 27th column bound raw stops compiling too, and both were watched against `npm run gate -- ai`",
  },
  {
    file: 'check-ai-audit-query-parser.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 09-audit-chain.md, A1",
    // THE DEFECT READ AS A COURTESY. `narrow(raw, allowed, field)` opened by returning undefined
    // for anything that was not a string, so `?op[]=chat&op[]=evil` arrives as an ARRAY, every
    // array is "not a string", and the filter was silently DROPPED: the query ran unfiltered and
    // the caller got a 200 carrying every row in the tenant's trail with a count that looked like
    // an answer. The panel's correction stands and is why this is a wrong-answer finding rather
    // than an isolation one: the tenant is pinned from the request and re-asserted in the reader,
    // so no array reaches another tenant's rows.
    //
    // THE TIME BOUNDS WERE WORSE IN A QUIETER WAY, and nothing looked at them at all. `?from=
    // nonsense` is a 22007 at PostgreSQL, which arrives as a 500 on an admin endpoint, and
    // `?from=now` is a value the engine ACCEPTS and resolves at query time, so two identical audit
    // queries answer differently and neither is wrong. Refusing the timestamptz special literals
    // is the user's decision of 2026-11-18.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, each arm restored by the inverse edit, and the
    // witness too: planting the early return back turns the new array-shape case red on
    // `calls.length === 0`, where the existing refusal case drives a plain string and stays green.
    why: "A1's two residues, and the ban has NO allowlist. What needs no scan is said rather than claimed: `AiAuditQueryFilter.from` and `.to` are `IsoInstant`, so a raw `@flags.string` stops compiling at BOTH commands, which is how this invariant reached `tenant:ai:audit:export` and `tenant:ai:audit:archive` at all. The brand follows the TYPE rather than the route, and that is why the first scoping was wrong: a route-level parser would have left both commands binding unparsed strings into `occurred_at >= ?`. Rule 1: `request.input(` appears only in `audit/audit_query.ts`, held in BOTH directions, with no allowlist and deliberately none, since all nine sites were in one controller and all nine moved and an allowlist a new controller can be added to is not a reintroduction guard, which is A1's own phrasing; a parser that reads nothing is a finding too. `request.body(` is NOT banned, also deliberately, because seven legitimate sites already feed `parse*Body` parsers and banning it would mean an allowlist on day one. Rule 2: no `as IsoInstant` or `as unknown as IsoInstant` outside the parser, and the mint is single and non-zero, which closes the escape A1 names by hand. Rule 3: both producers are REACHED from outside their own module, `parseAuditQuery` once and `parseCommandBounds` twice, because a choke nothing goes through forbids a shape nothing produces and a guard that only forbids can be satisfied by deleting the feature. WHAT IT CANNOT DO: it reads text, so a route reaching query parameters through `ctx.request.qs()` or `ctx.params` is outside rule 1; that residue is narrower than it sounds, since the audit controller is the only one of this package's four with a query string at all. 20 self-test cases, the real package judged last",
  },
  {
    file: 'check-ai-principal-mac.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 09-audit-chain.md, A7 (the scheme half)",
    // THE DEFECT, AND IT IS TWO AT ONCE. `hashAuditPrincipal(principal)` was a bare, unkeyed
    // SHA-256 of the identifier, so the same person carried the same digest in every tenant on
    // the box: an operator reading the shared `backoffice` trail could correlate one customer
    // across tenants without ever holding the identifier, and so could anyone who obtained a
    // row. That is what the keyed, tenant-scoped MAC closes, and it is A7's subject.
    //
    // THE SECOND DEFECT IS WHAT THIS COMMIT IS, and it is the reason the algorithm is NOT here
    // yet. Three tables hold that digest and two of them are erasure selectors, so a derivation
    // swapped before the version travels leaves every pre-swap row unreachable by the erasure
    // that owes it, while `tenant:ai:purge` reports ok. The scheme is the version vocabulary,
    // the derivation registry, the `hash_version` column, canonical fields v4 and a selector
    // that is a SET over every live derivation. The MAC lands on top of it.
    //
    // TWO OF THIS GATE'S OWN RULES WERE WRONG ON THEIR FIRST RUN AND BOTH ARE RECORDED IN ITS
    // DOCBLOCK: rule 4 reported three DECLARATIONS as stamps, which say what type the field has
    // and never what value it gets, and rule 3 admitted any digest within eight lines of the
    // registry, so the plant it exists to catch landed inside that window and the case went
    // green over the exact defect. A fixed window is the same mistake `check-ai-chain-verify.mjs`
    // made about a comment block, which makes it twice measured in this rail.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, each rule restored by the inverse edit.
    why: "A7's SCHEME half, which lands before the algorithm and is the reason this gate exists at all. The fix-order row of `09-audit-chain.md` is binding and is worth reading before the rules: `VectorStoreService.deleteByActor` and `countByActor` select rows by the STORED digest and `tenant:ai:purge --principal` re-derives the selector at call time, so swapping the derivation first makes every GDPR erasure match zero rows and report success, which is fail-open, silent and strictly worse than the correlation defect A7 closes. WHAT NEEDS NO SCAN IS SAID RATHER THAN CLAIMED: `PrincipalMac` has no inhabitants outside the seam, so a bare digest is not assignable to `AiAuditRow`, `AiAuditEntry`, the six audit events or the action binding; `AiAuditRow.hashVersion` is required, so a row built without a deliberate version does not compile; and the three erasure selectors take `readonly string[]`, so handing one digest where the set belongs does not compile either. Rule 1: no cast to `PrincipalMac` or `SourceMac` outside `audit_seam.ts`, `as unknown as` included, held in BOTH directions, since a seam that mints nothing is not the mint and an absent seam is a finding rather than a clean run. Rule 2: `hashAuditPrincipal` does not come back; its digest was unkeyed and tenant-blind, so one person carried one value across every tenant on the box and nothing recorded which derivation produced it. Rule 3: the derivation registry and the version vocabulary agree in both directions, and no minter spells a digest of its own, which would be a derivation no version names. Rule 4: `hashVersion:` is stamped from the constant or read off a stored row, never from a literal, because a row claiming a derivation that did not produce its digest is the one disagreement the scheme cannot survive. Rule 5: the two user-scoped purge rows are driven from the selector union's `principalHashes`, never an array built at the call site: `[currentDigest]` typechecks and erases exactly one generation of rows while the summary says ok. WHAT IT CANNOT DO: `storedPrincipalMac` is deliberately open, because `rowFromDb` must admit what a table handed back and normalizing there would mask at verify time the divergence the chain exists to catch, so a digest laundered through it is outside rule 1. That is a narrower lie than a digest a caller computed, and it is the residue A7 leaves. 30 self-test cases, the real package judged last, and every rule watched failing against the real tree with the plant restored by the inverse edit.",
  },
  {
    file: 'check-ai-replication-standing.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 09-audit-chain.md, A8",
    // A8 DECLARES ITS QUERY HALF "SPEC-ENFORCED" AND IN THIS TREE THAT MEANS ENFORCED BY NOTHING.
    // Its words: nothing in TypeScript sees a join direction, so a rewrite back to driving from
    // the chain table is caught "only by the real-PG spec, and only when the integration tier
    // runs". Measured: `packages/ai` has no runnable integration tier in this repository, which
    // the carry recorded, so the real-PG spec is red-by-absence and the join direction was held by
    // nothing at all. This guard is that half.
    //
    // THREE OF ITS RULES NEEDED A CORRECTION EACH AND TWO CAME FROM THE REAL TREE OR A PLANT,
    // which is the row's best argument. Rule 1 first anchored statements on `SELECT`, and the
    // two-table read carries an inner `(SELECT tenant_id, MAX(seq) ...)` on its own line under
    // prettier, so the clean tree reported two readers where there is one and the floor stopped
    // meaning anything; it anchors on `rawQuery(` now. Rule 2 first matched
    // `headSeq - replicatedSeq` literally, which the clean tree refuted because the shipped
    // judgement subtracts from a LOCAL, then matched a mark immediately after the minus, and a
    // PLANT walked straight through that: `Number(row.head_seq) - Number(row.replicated_seq)` puts
    // a `(` between them. It is a line-level rule now, and the minus must be SPACED, because six
    // of this package's own sentences carry an unspaced hyphen next to the word replicated and
    // "off-site" fires five of them. And its mark pattern lost its leading `\b`, since `_` is a
    // word character and `\breplicated` never matched inside `last_replicated_seq`, which is the
    // SQL column name and therefore the half that was actually wrong in production.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, each arm restored by the inverse edit.
    why: "A8's residue: the half a closed union of objects cannot reach. What needs no scan is said rather than claimed, since `replicationStanding` returns objects, so `Math.max(0, headSeq - replicatedSeq)` and `if (lag > worst)` stop typechecking and every call site re-decides what `above_head` means for it. Rule 1: every `rawQuery` reading both the chain aggregate and the replication mark is a FULL JOIN and COALESCEs the two tenant ids, held against a floor of two readers in both directions. A tenant present on EITHER side has to produce a row: driving from the chain table loses the tenant whose rows are GONE, which is the defect (a wiped tenant contributed no group, so it was dropped before the WHERE was evaluated and the doctor printed `every tenant with AI audit rows is fully replicated off-site`), and driving from the mark alone loses every tenant that has rows and no checkpoint yet, which is every tenant before the first run. The second half matters as much as the first: a FULL JOIN whose projection takes `h.tenant_id` hands the wiped tenant's row back with a NULL tenant, so the join is fixed and the answer thrown away. Rule 2: the head-minus-mark subtraction appears only inside `replicationStanding`, held in both directions, because two readers computing one fact in two places is what let the SQL one be wrong for the life of the feature. Rule 3: the doctor EMITS `ai_audit_replication_above_head` and emits it at `severity: 'error'`, with the severity required within the same issue literal rather than anywhere in the file, since a code declared and emitted by nothing is this repository's R4 and a severity nobody alerts on is the same control one step softer. WHAT IT CANNOT DO: it reads text, so a query assembled some way it does not recognise is invisible, and it cannot tell whether the FULL JOIN is CORRECT, only that it is there, which is what `security_ai_audit_above_head_real_pg.spec.ts` is for. 22 self-test cases, the real package judged last",
  },
  {
    file: 'check-ai-checkpoint-monotonic.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 09-audit-chain.md, A4",
    // THE DEFECT WAS A DOCBLOCK CLAIM NOTHING ENFORCED. The 0003 stub's own line 14 said "a
    // checkpoint is UPSERTED forward as the chain advances", and the upsert was an unconditional
    // `DO UPDATE SET last_seq = EXCLUDED.last_seq` that `tenant:ai:audit:archive --to <an old
    // date>` reaches with an old tail. Lowering that mark is the CHEAP half of a two-step erasure,
    // because the incremental verify seeds from it: drop the mark to 1200, truncate everything
    // above 1200, and the chain verifies green against its own anchor. A4 is therefore the
    // load-bearing precondition for A2 and lands first, which is the second of the five orderings
    // in the bundle's `19-execution.md` section 1.
    //
    // RULE 1 IS THE REASON THIS FILE EXISTS AND IT IS THE D4 LESSON IN A SENTENCE. A4 DELETES the
    // first design's SQL-substring mutant in its own words, because
    // `security_ai_audit_reader.spec.ts:218-232` is that shape today and stays green against
    // `WHERE EXCLUDED.last_seq > 0`, which rewinds every mark above zero. So rule 1 locates the
    // comparison and reads its RIGHT-HAND side rather than asking whether some words appear.
    //
    // AND IT RESOLVES THE BINDING BEFORE IT LOOKS FOR TEXT, which the first version of rule 1 did
    // not: NO SQL in this package names a checkpoint table, because every reference goes through
    // `qualifyBackofficeTable(schema, AI_AUDIT_CHECKPOINT_TABLE)` into a private field that the
    // statement interpolates. A rule matching the table name found ZERO upserts and reported the
    // clean tree as clean, measured, which is the inert guard this rail is full of examples of.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, each arm restored by the inverse edit.
    why: "A4's residue, and the two things its type cannot see: the SQL, which is a string as far as the compiler is concerned, and the cast that forges the brand. What needs no scan is said so rather than claimed: the write takes a `CheckpointAdvance` that lives on the `advance` arm of `planCheckpointAdvance`'s return, so an unconditional overwrite cannot be SPELLED, and the archive command's `Record<Exclude<CheckpointPlanKind,'advance'>, ...>` makes an unreported outcome a compile error. Rule 1: every upsert against a declared checkpoint table carries a DO UPDATE guard whose left side is that table's own seq column, whose operator is a strict `>`, and whose RIGHT side is the stored row's column through the alias the INSERT declares. A constant, a `?` bind, `EXCLUDED` on both sides, a `>=`, the other table's column, or a missing alias are each a separate finding, which is what an SQL-substring assertion cannot do: `WHERE EXCLUDED.last_seq > 0` carries every word such a test looks for and rewinds every mark above zero. It resolves `qualifyBackofficeTable(..., <CONSTANT>)` bindings first, because no SQL here names a table, and an upsert whose target the resolver cannot bind in a file that binds one is REPORTED rather than skipped, which is A4's own known-uncaught posture. Held in BOTH directions: a declared table nothing upserts is a finding, so a rule whose subject left is red rather than quiet. Rule 2: no `as CheckpointAdvance` or `as unknown as CheckpointAdvance` outside `audit/checkpoint_advance.ts`, the same hole `check-ai-purge-intent-minted.mjs` closes for `PurgeIntent`. Rule 3: the mint is SINGLE and non-zero, so neither a second way to obtain a payload nor deleting the payload altogether is a way to pass. Rule 4: the stub that installs the `BEFORE UPDATE` no-rewind trigger names every declared table and COMPARES `NEW.<col>` with `OLD.<col>`, both directions, because a trigger with no comparison either refuses every UPDATE, which breaks the second archive run of every host, or refuses none. WHAT IT CANNOT DO: nothing here reaches SQL assembled where it does not look, nothing reaches a host's own SQL, and nothing stops a superuser dropping the trigger, which A4's residual paragraph states in those words: impossible from inside the package and loud from outside, not impossible. Every read is `readFileSync`-based with a NUL-byte case, because `config/constants.ts` carries two literal NUL bytes and GNU grep calls it binary, so a shell-grep scan would have read green over the file that defines the table names. AND ONE PLANT SURVIVED THIS GUARD, which is the row's best argument: changing the mint's one cast to `as never` left it GREEN, and the reason was not in any rule. The runner reads `git ls-files`, the mint module was a new unstaged file, so rules 2 and 3 were judging a tree with no mint in it and had nothing to disagree with. An absent subject is a finding now, which is the inert-subject shape `check-ai-queue-dispatch-choke` paid for in D5 and a property every tracked-files gate here shares. 31 self-test cases, the real package judged last, and every rule watched RED against the real tree with the inverse edit restoring it",
  },
  {
    file: 'check-rename-only.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 02-module-map.md, section 5",
    // THIS ROW IS THE ANSWER TO THE ONE REAL OBJECTION AGAINST MOVING BEFORE REBUILDING. Section 5
    // weighs three orders and finds that the unreviewable-diff objection is real, then answers it
    // with a mechanism rather than a promise: a reviewer does not read 165 moves, a machine proves
    // no logic changed, and review is spent on the manifest. Nothing equivalent can be written for a
    // move fused into the rebuild, where a moved line and a rewritten line are the same thing.
    //
    // ITS TEST IS STRONGER THAN THE DOCUMENT'S WORDING AND DELIBERATELY SO. Section 5 asks that
    // every non-rename changed line "match an import-specifier pattern", which says the changed
    // lines LOOK like imports rather than that nothing else changed on them. This blanks every
    // quoted literal on both sides and demands the rest be equal, reusing `blankSpecifiers` from
    // `check-ai-carried-diff.mjs` rather than writing a second reader. A changed COMMENT is
    // therefore red, which is not pedantry: the first batch re-pointed a path inside a guidance
    // message, and a path in prose would otherwise have carried a silent prose edit into a commit
    // whose whole claim is that it carries none.
    //
    // THE RANGE IS DECLARED AND THAT IS THE DEBT THIS ROW CARRIES. `WAVE1_HEAD` is `null` while the
    // move is landing, meaning HEAD, which is right exactly while every commit after `bc03576` is a
    // move. The commit that lands the manifest and the layering spec is not one and re-keys specs
    // away from path literals, so it has to set `WAVE1_HEAD` first or this gate refuses the work the
    // move exists to enable.
    why: "wave 1's move commits carry no logic change, proved rather than promised. Six rules. Rules 1 to 3 hold the rename map itself: a mapped file left its old path and arrived at its new one, no file moved twice, and no two files land on one path. Rule 4 holds the map against git's OWN rename detection over the declared range in both directions, which is what stops a fabricated row pointing an anchor at an unrelated file, where exactly-once matching would find its one hit on the wrong construct and report green. Rule 5 is the subject: every modified source file under `packages/ai` compares equal once every quoted literal is blanked, so a changed specifier or path literal passes and a changed identifier, number, operator or comment does not. Rule 6 is the anti-inert counter, because a gate over a commit range goes green when the range is empty: a map with rows over a range with no renames is red rather than quiet. Rule 5 also admits the REFLOW a specifier change forces, which the second batch measured: a specifier of a different length moves a clause across Prettier's print width, so eighteen imports split or joined and gained or lost a trailing comma. A changed binding inside a reflowed clause is still red. Rule 5 also carries LOGIC_EXCEPTIONS, the files whose change in wave 1 is NOT confined to a literal, each with a reason over a 60-character floor: three sites classified a module by a directory PREFIX and the rails commit empties all three, so the controls had to be re-keyed to module membership. A declared file that turns out literal-only is red, and so is a declared path outside the subject this gate reads. 27 self-test cases",
  },
  {
    file: 'check-ai-no-count-cast.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 15-async-idempotency.md, N8 (D9-I8)",
    // NARROW ON PURPOSE, and the narrowness is the whole row. The invariant is a TYPE:
    // `ReportedCount` is a branded `number` over a non-exported `unique symbol`, so `total: v.total`
    // is a compile error, a fifth count added later cannot be filled from `v.<field>` directly, and
    // the brand is assignable TO `number` so every consumer and `JSON.stringify` are untouched and a
    // client's JSON is byte-identical. None of that needs a scan.
    //
    // WHAT IT HOLDS IS THE HOLE EVERY BRAND IN THIS REPOSITORY HAS: the assertion. `as ReportedCount`
    // is the one route back into the defect, and the answer is the kernel's own, a single sanctioned
    // assertion site named by a scan, the same shape D4-I4's and Q1's casts take.
    //
    // THE PREDICATE WAS TIGHTENED FIRST, IN ITS OWN COMMIT, which is D9's fix order and the one
    // ordering in that table that comes from a retraction: `countOf` tested `Number.isFinite`, so
    // `countOf(1.5)` returned `1.5` and a brand on top would have certified a predicate that is
    // false. The predicate has to be true before a type is allowed to mean it.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: `total: v.total as
    // ReportedCount` at one of the two reader sites turns it red naming the file and the count.
    //
    // ITS OWN SUBJECT WIDENED IT ONE DAY LATER, which is the part of this row worth reading. The
    // subject deliberately includes `packages/ai/tests`, the mutant corpus lives there, and a mutant
    // is a defect written out as TEXT: the D9-I8 row's `replacement` quotes `as ReportedCount`
    // because that spelling is the defect it plants. So this guard went red over the corpus row that
    // exists to prove it works, and the register caught it rather than a reader. The repair is not an
    // exemption for that directory, which is a hole a real cast could hide in, and not a rule about
    // the corpus either: a cast inside a string literal is not a cast ANYWHERE, since the compiler
    // reads six words of text, so the strip now blanks the three quote forms as well as comments. No
    // admitted-file list, which is what makes it hold for the next fixture nobody has written yet,
    // and the blanking is held in the direction that matters by a case asserting that a mint whose
    // only cast sits inside a string still fails rule 2.
    why: "D9-I8's one scannable half, two rules over `packages/ai/src` AND `packages/ai/tests` with comments stripped, because a fixture can launder a count just as well as a reader can. Rule 1: `as ReportedCount` appears only in `async/reported_count.ts`, the module that owns the brand and the predicate, and the message names how many times so two casts in one file are not read as one. Rule 2 is the direction that forbids nothing: the mint must actually carry the assertion, because if it stops asserting the brand is unreachable and every count in the package is whatever the compiler inferred, and a rule that only forbids goes green the moment its subject leaves. WHAT IT CANNOT DO, in those words: it constrains construction and not behaviour, so a `Math.floor` reintroduced inside `countOf` itself is invisible to it, the brand forcing PROVENANCE while integrality is a property of the mint's body; and it reads text, so `as unknown as Reported` escapes it, which buys an author a line that reads as a lie in any diff. 13 self-test cases, five of which pin that a cast in a comment, in a docblock, in a single-quoted string, in a double-quoted string and in a template literal are not casts, which this guard's own header needs since it quotes the forbidden spelling three times and which the mutant corpus needs because a mutant's `replacement` IS the defect spelled out",
  },
  {
    file: 'check-ai-entrykey-no-joiner.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 15-async-idempotency.md, N3 (D9-I3)",
    // THE SECONDARY GUARD, AND THE INVARIANT SAYS SO IN THOSE WORDS. The primary is
    // `security_idempotency_key_preimage_is_injective.spec.ts`, because what the construct buys is a
    // property of the ENCODER: `JSON.stringify` escapes newlines, quotes and backslashes inside every
    // element and emits an unambiguous boundary, so no segment value can shift a boundary and a
    // segment appended to a call's array literal inherits that for free. The spec stays red for any
    // future ad-hoc joiner; this scan stays red for the one that shipped. N3 is a BUILD-TIME
    // construct and the design says so, because nothing in TypeScript makes `macPreimage` the only
    // preimage constructor, so this file is not pretending to close the class.
    //
    // THE FIRST VERSION OF THIS GUARD WOULD HAVE REFUSED ITS OWN REPAIR, which is why its rule reads
    // the preimage and not the body. It tested `entryKey`'s whole body for a backtick, and that
    // function legitimately ends in a template composing the stored key from its prefix, the epoch
    // and the digest. That composition is no hazard: the digest is fixed-width hex and the epoch is
    // minted by this service, so neither is a value a client writes. Pinning a spelling rather than a
    // rule is what D4 measured in two of my guards; widening a subject until the repair is a
    // violation is the same mistake from the other side, and the clean self-test fixture now carries
    // that template on purpose so it cannot regress quietly.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: reverting `entryKey`'s
    // preimage to the v1 template literal turns both rules red, rule 1 naming the text that feeds
    // the MAC and rule 3 reporting that the encoder has dropped to one caller, and it reddens three
    // of the property spec's four cases at the same time.
    why: "D9-I3's scannable half, three rules over `packages/ai/src` with comments stripped. Rule 1 is the subject: the argument of `.update(` inside `entryKey` must OPEN with `macPreimage(`, which refuses the shipped template literal, refuses the concatenation that is the obvious way to satisfy a rule reading only for backticks, and refuses a preimage assembled into a local above the call, while leaving the key's own format alone. Rule 2 is anti-inert in two directions at once: exactly one `.update(` in the minter, because a body that stopped MACing anything satisfies rule 1 vacuously and two `.update(` calls mean a second preimage in the one function rule 1 reads, which it would read only the first of. Rule 3 holds the encoder at one definition and at two or more callers, in both directions, so a second copy is red and so is an encoder only one minter reaches: a shared seam one caller uses is a rename rather than a seam, and this is a signature decision rather than a rename because `operationMac`'s canonical array does not fit a narrower segment type. WHAT IT CANNOT DO, in those words: `legacyEntryKeyV1` is a SECOND address minter, alive for exactly one release so a rolling deploy can read a hold the previous binary wrote, and it is out of reach by CONSTRUCTION rather than by an exemption, because the scan names `entryKey` and that is not it; an exemption list would have hollowed the rule out. Nothing in the build knows when a rolling deploy finished, so a dated comment would be a promise with nothing forcing it and the answer is a ticket deleting the function and widening rule 3's caller count in the release after. And the encoder fixes injectivity, not SIZE: nothing bounds the length of the host-supplied principal, which would be a refusal on a value a host has already deployed, so it is recorded as known-uncaught. 14 self-test cases, one of which is the regression that the key's own template is not a joiner, and one of which pins that `memberBody` stops at the next member so the frozen v1 reader next door is never read as this one",
  },
  {
    file: 'check-ai-notafter-single-producer.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 15-async-idempotency.md, N2 and N5 (D9-I2, D9-I5)",
    // IT LANDS BEFORE BOTH INVARIANTS IT SERVES, which is D9's fix order and not a preference. The
    // reason is a human: D9-I5's first design routed `appendSemanticIndex` through
    // `remainingLifetimeMs`, which THROWS on a backwards clock step, out of a call the module
    // documents as best-effort and which the chat controller awaits unguarded AFTER the SSE stream
    // has ended. A reviewer caught it by reading, and the answer to "caught by a human" is a build
    // failure. With this landed first the same mistake is red before anybody argues about it.
    //
    // THE PLANT FOUND A DEFECT IN MY OWN SPLITTER, which is the thing to carry out of this row. The
    // value capture ran to the next comma, newline or `}`, and a PARAMETER annotation
    // (`remainingLifetimeMs(notAfter: number, now: number)`) therefore captured
    // `number): Promise<void> {`, which is not the word `number` and was read as a MINT. So planting
    // a second CALLER made rule 1 report a second PRODUCER that did not exist: the right run for the
    // wrong reason, which is a guard reporting on something other than its subject. Fixed by
    // stopping the capture at `)`, with a case pinning the parameter shape.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: a second
    // `remainingLifetimeMs` caller added beside `appendSemanticIndex`, which is the D9-I5 mistake
    // itself, turns rule 3 red naming the file and the count.
    why: "the deadline-shaped lifetime has ONE producer and ONE reader, three rules over `packages/ai/src` with comments stripped. The distinction that makes it a rule rather than a count is that `notAfter:` appears at two production sites and only one MINTS: the other forwards a deadline its caller already minted, so a site whose value ends in `.notAfter` is a forward, every forward is declared with its reason, and the census is held in BOTH directions, since a census that only forbids goes green the moment its subject leaves. Rule 1 is exactly one mint and anti-inert in both directions, zero mints being red rather than quiet. Rule 2 is the forward census. Rule 3 is exactly one production CALLER of `remainingLifetimeMs`, which is a different question from rule 1 because a caller can reach the thrower without constructing a lifetime, and it is the half D9-I2's code-space reason rests on: `tool_action_unavailable` stays in a closed literal as DECLARED rather than blessed on the ground that the thrower runs only on the review-hold path, and a reason like that is a measurement with a date on it unless something holds it. Tests are deliberately out of subject, because a spec calling the thrower directly is how its throw is witnessed at all. 21 self-test cases, and the all-rules-together case asserts THREE where I had reasoned four: rule 3 reports its missing file and returns, so its zero-caller count is never reached, which is said out loud because the number is only worth having if it was derived by running it",
  },
  {
    file: 'check-ai-idempotency-one-namespace.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 15-async-idempotency.md, N1 (D9-I1)",
    // WHAT THE TYPES ALREADY DO, so this row does not claim it. `setShared` and `getShared` are
    // REQUIRED members of `AiIdempotencyStore`, so a store with no deliberate shared-tier answer
    // does not compile at any of the thirty-four doubles or at the production adapter, and both
    // verdicts are consumed through a total `Record` over a closed array. Neither needs a scan, and
    // the compiler naming thirty-four files on the day the member arrived is what that mechanism
    // looks like working.
    //
    // THIS GUARD'S OWN SELF-TEST CAUGHT ITS FIRST RULE BEFORE THE TREE DID, which is the thing
    // worth carrying out of it. Rule 1 counted CALLS of `cacheFor(`, and the repair it exists to
    // require PASSES the resolver to the adapter rather than calling it, so the rule was red over
    // the correct state and would have been "fixed" by putting the adapter back in the closure. It
    // counts uses outside the import now. That is the same class as D4's finding 1, a guard pinning
    // a spelling rather than a rule, found one layer earlier.
    //
    // BOTH PLANTS WATCHED, on 2026-11-20, each restored by its inverse edit: a fifth member calling
    // `.setShared(` turns rule 2 red naming that member, and the adapter moved back inside the
    // container factory turns rule 1 red twice, on the second `cacheFor` use and on the resolver no
    // longer reaching the factory.
    why: "D9-I1's scannable half, three rules over `packages/ai/src` with comments stripped. Rule 1: ONE namespace resolver, `cacheFor` used exactly once outside its import in `boot/ai_provider.ts` and only as the sole argument to `bentoIdempotencyStore(`, plus no mention of it anywhere else in the package. That is the keyspace half, and it is the thing D9-I1 rejected a second durable store over: `ai_extract_controller` writes an entry with `save` and reads the same entry with `lookupDurable`, so two namespaces make every keyed retry a permanent miss and a second paid extraction. Rule 2 is a written CENSUS of the three members admitted to the shared tier, each with the reason it owns a fail-closed promise, held in BOTH directions: a fourth caller is red, and an admitted member that stops calling is red too, because a rule that only forbids goes green the moment its subject leaves. It anchors on the enclosing MEMBER rather than on a line, which is the lesson the AI anchor census paid 60 drifted rows for. Rule 3 is anti-inert in the sharpest way available here: the production adapter must be an exported function, because an anonymous object literal inside a container factory cannot be obtained by any spec and that, not a missing kernel seam, is why the first design judged this rail's mutant unrunnable. WHAT IT CANNOT DO, in those words: it constrains construction and never behaviour, so an adapter answering `{tier: 'shared'}` from a body that wrote nothing passes every rule, which is the known price of the `check-ai-invariant-14` idiom and why the lie now lives in one spec-reachable function instead of eleven call sites. 19 self-test cases, two of which pin `memberAt`, the attribution every rule-2 finding rests on",
  },
  {
    file: 'check-ai-companion-lease-before-write.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 14-companion.md, P3 (D8-I3)",
    // WHAT THE TYPE ALREADY DOES, so this row does not claim it and the guard's own header says so
    // twice. `AiCompanionSessionStore.open` takes a `CompanionLease` whose brand key is a `unique
    // symbol` `companion/companion_lease.ts` does not export, so the write cannot be reached until
    // `AiCompanionLimiter.acquire` has admitted the attach: the ordering is not a statement order a
    // tidy can reverse. Watched by planting a `{ refresh, release }` literal at the four specs that
    // call `open`, which is `gate -- ai` red rather than a scan.
    //
    // ITS FIRST DRAFT WAS THE REDUNDANT DEVICE THIS BUNDLE PUNISHES, which is the thing worth
    // carrying out of this row. P3 specifies a line-order clause on `check-ai-invariant-9.mjs`, and
    // two things were wrong with it. That guard's five rules are all about one invariant, the
    // provider-health circuit admitting an egress, and a companion clause inside it is the
    // subject-widening mistake D4 measured in two guards from the other side. And the clause
    // itself, written after the brands land, holds what the compiler already holds. So the ordering
    // is rule 4 here, DECLARED weak and kept for the reader, while rules 1 to 3 hold the mechanism
    // that makes the compiler's half true at all.
    //
    // BOTH LATENT PLANTS WATCHED, on 2026-11-22, each restored by its inverse edit: `lease?:
    // CompanionLease` in the store turns rule 1 red and TYPECHECKS CLEAN, which is what makes it
    // the mutant worth filing; and the limiter asserting its own lease instead of calling the mint
    // turns rule 3 red on the zero-caller arm and `check-ai-companion-brands.mjs` rule 1 red on the
    // foreign cast, two guards on one plant.
    why: "P3's scannable half, four rules over `packages/ai/src` with comments and strings stripped. Rules 1 and 2 hold that the PROOF IS REQUIRED, `lease: CompanionLease` with no question token on `companion_session.ts`'s write and on the controller's `#openOrResume` that carries it: an optional proof compiles everywhere, changes no behaviour, passes every spec and deletes the invariant, which is the latent shape D8-I6 shipped in and the reason this is a declaration rule rather than a line rule. Rule 3 is a SOLE-CONSTRUCTOR rule in both directions, `mintCompanionLease` called exactly once and from inside `acquire`'s own body: the mint is importable from anywhere in the package, which is the price of keeping it out of a type-only cycle between the limiter and the store, so what makes a lease a proof is that one caller mints it. ZERO callers is red too, because a rule forbidding extra callers passes happily over none, which `check-ai-invariant-15.mjs` measured for the confirmation verifier. Rule 4 is the line order, `limiter.acquire(` above `this.#openOrResume(`, and it is DECLARED the weak one: given rules 1 to 3 the compiler forces it, so what it buys is a finding at the line a reader will look at when the three above have been edited together. Its null mutant is in the suite: renaming the local, reflowing the call across three lines and writing a comment about the old member moves nothing, because it compares two line numbers and reads no phrase. WHAT IT CANNOT DO, in those words: it says nothing about WHICH attach a lease was for, so a lease acquired for tenant A still opens a session for tenant B, a residue `companion_lease.ts` carries as known-uncaught with the reason closing it is declined; and it is about `open`, the one write the attach path performs, so a second store write would be a new location rather than a regression of this one. 19 self-test cases, one of which I expected the wrong message from: with the limiter absent, the anti-inert arm reports the STRONGER finding first, that no lease in the package comes from an admission at all",
  },
  {
    file: 'check-ai-companion-brands.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 14-companion.md, P6 (D8-I6), extended by 06-extraction.md's X7 (D3-I7)",
    // ITS NAME IS NARROWER THAN ITS SUBJECT AND HAS BEEN SINCE THE SECOND ROW. The table carries
    // five brands now and only three are the companion's: `AiRateLimitFingerprint` is the cost
    // rail's and `AdmittedTask` is extraction's. Extending it is deliberate rather than lazy: every
    // rule here is about the residue a brand ALWAYS has, which is the cast, and that residue is
    // identical whatever the brand carries. A fifth single-brand guard would be the redundant
    // device this bundle punishes, and the alternative, renaming the file, moves a register row
    // and a `check-ai-mutants.mjs` adapter to buy a better word.
    //
    // X7(c) ALSO CORRECTED A ROW ON ITS FIRST RUN, and the correction is the useful kind: the
    // `AdmittedTask` row first named `mintAdmittedTask`, the module-private helper where the cast
    // sits, and rule 2 reported that nothing outside the module calls it. It never could: a
    // private helper has no outside caller by definition. The function that PRODUCES the brand is
    // the exported `resolveTaskRequirements`; the assertion inside it is an implementation detail
    // the compiler forced (a fresh object literal cast to the branded intersection is `TS2352`).
    // WHAT THE TYPE ALREADY DOES, so this row does not claim it. `AiCompanionBusDeps.redis`
    // answers `Promise<CompanionRedis>` over a `unique symbol` `redis_seam.ts` does not export, so
    // binding the manager straight to the bus is TS2322. Watched: P6's own mutant (b) restores
    // `redis: () => app.container.make('redis')` and the typecheck names
    // `Promise<RedisService>` against `Promise<CompanionRedis>`.
    //
    // THAT MUTANT COMPILED CLEAN UNTIL `d83ce9f`, and the reason is the one thing to carry from
    // this guard's neighbourhood. `app.container.make('redis')` resolved to `never` in this
    // package, `never` is assignable to every type and therefore carries every brand, so the brand
    // would have been a mechanism in prose only. The prerequisite that gave the binding a type is
    // what makes this row worth a line.
    //
    // ITS OWN SELF-TEST CAUGHT BOTH OF ITS FIRST-VERSION BUGS BEFORE THE TREE DID, and they are
    // opposite mistakes. Rule 1's angle-bracket pattern `<CompanionRedis>` matched
    // `Promise<CompanionRedis>`, which is a type ARGUMENT and the exact spelling the bus is
    // REQUIRED to use, so the rule was red over the correct state: that is the subject widened
    // until the repair is a violation, which is what D9 measured one guard along. And rule 3 read
    // the mint's body from the first brace after its name, which is the brace of the parameter's
    // own object type `{ connection(): AiRedisCompanion }`, so the span it scanned was the
    // parameter and the body it demanded `.connection(` from was never read. Both have a named
    // case now.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: the mint rewritten
    // to `return manager as unknown as CompanionRedis` turns rule 3 red naming the module, which
    // is P6's defect wearing the brand that exists to prevent it.
    why: "P6's scannable half, three rules over `packages/ai/src` AND `packages/ai/tests` with comments and all three string forms blanked. Rule 1: no cast to a brand outside its own mint module, in the direct, laundered and angle-bracket forms, because a brand is a claim the compiler takes from whoever asserts it. Tests are IN subject on purpose, since a fixture launders a brand as well as a reader does and the four files that reach the bus are the ones with a motive; that is also why the strip blanks string literals, because the mutant corpus writes a defect out as TEXT and a row's `replacement` quotes the forbidden spelling, which is the exact way `check-ai-no-count-cast` went red over the row that proves it works. Rule 2 holds the mint reached and the brand named in a type position, in BOTH directions, and a CAST deliberately does not count as naming it or rule 2 would be satisfiable by breaking rule 1. Rule 3 is the one that holds P6 rather than its packaging: the mint's body calls `.connection()`, because `RedisManager.subscribe(channel, handler)` is arity 2 against the connection's arity 3, a two-parameter function is assignable to a three-parameter signature and the seam's third parameter is optional besides, so the compiler cannot tell the two objects apart and a mint rewritten to brand the manager passes every other rule while reproducing the defect perfectly. Rule 3 is DECLARED a spelling rule and is the weakest of the three: it is defeated by an indirection, and what holds the behaviour is the real-Redis case asserting the `subscribed` outcome, which needs a live server. WHAT IT CANNOT DO, in those words: a `.connection()` whose `subscribe` takes three arguments and ignores the third satisfies every rule here and reproduces the defect exactly, which P6 carries as known-uncaught. The BRANDS table is a table rather than a constant because this rail lands more rows into it. 30 self-test cases, two of them pinning the two bugs above",
  },
  {
    file: 'check-ai-anonymous-route-scoped.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 12-conformance-and-guards.md, K5",
    // WHAT THE COMPILER AND THE BOOT ALREADY DO, so this row does not claim them.
    // `AI_ROUTE_REACH` is `Record<AiRouteOperation, AiRouteReach>` over a seven-member union with
    // no tail, `FenceCrossed` is branded on a `unique symbol` the mint does not export, and
    // `mountUnauthenticated` REFUSES THE BOOT for an operation the record does not declare
    // anonymous. The record being read at runtime is what keeps it off the
    // resolved-validated-documented-and-unread list this bundle measured at sixty per cent of the
    // old core.
    //
    // ITS OWN RUN REFUTED THE RULE THE DOCUMENT ASKS FOR, which is the finding to carry. K5 words
    // rule 1 as "every registration lexically outside the `router.group(` callback", and that
    // sentence is FALSE of this tree: the mount table is an object literal declared above the
    // group, all six authenticated operations register inside it, and the group callback is what
    // walks it. The first version was red at eight sites over correct code, which is the class
    // `02-module-map.md` section 3 already carries five of. The rule is a declared CHAIN now, and
    // the scan walks it one hop at a time instead of trusting the list.
    //
    // AND ITS RULE 5 WAS BLINDED BY ITS OWN EXPLANATION, caught by planting rather than by
    // reading. Reading the raw source, `argumentsFrom` walked from the `mountUnauthenticated(` in
    // this file's own PROSE and balanced deep inside `multitenancyAiRoutes`, so the span swallowed
    // `mounted.has('companion')` and the rule reported nothing over a handoff mounted bare. With
    // the plant in place the guard found one violation where it should have found two. Comments
    // are blanked and strings kept for that rule now, which is the opposite split from rules 1 to
    // 4 and is in the docblock with the reason.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: the handoff
    // registered with a bare `router.post(` turns rules 1 and 5 red, naming the line and the
    // operation.
    why: "K5's scannable half, five rules over `packages/ai/src` and `packages/ai/tests` with two declared subjects and two different strips. Rule 1 holds that every `router.post(`, `router.get(` and `router.put(` in `boot/routes.ts` sits inside a DECLARED span, and the spans are a chain rather than an allowlist: the mount table is admitted because the group callback walks it, the companion attach closure because the mount table calls it, and the scan locates each invocation inside its parent rather than taking the row's word. Held in both directions, so a declared span holding neither a registration nor its child's invocation is red. Rule 2 is a sole-entrance rule over `runAnonymouslyReachable` in BOTH directions, admitting exactly `boot/routes.ts` and exempting the test tier because arming the scope by hand is how the drive observes the suppression at all; a declaration with NO caller fails too, since the scope would then be armed nowhere and every other rule here would be scanning a construct with no effect. Rule 3 holds that `store.claimToken(` appears only inside `crossFence(`, which is what makes the fence a location rather than an opinion, and its subject is `src` ONLY: the first version counted `packages/ai/tests` and went red at eight sites over two specs that drive the store directly because the store's single-use semantics are what they test, which is a subject widened until the correct state is a violation. Rule 4 is the opposite call and keeps the tests, because a fixture launders a brand as well as a reader does, and it bans `as FenceCrossed` in all three forms outside the mint with the lookbehind that keeps `Promise<FenceCrossed>` a type argument. Rule 5 holds the reach record TRUE rather than total: an operation declared `anonymous_prologue` with no `mountUnauthenticated(` call naming it is a declaration about a route that does not exist. WHAT IT CANNOT DO, in those words: it cannot decide static reachability from a route to a guard emission, which crosses a dynamic `import()` and a container-resolved limiter, so the set of guards a prologue can trip comes from a DRIVE in `security_ai_guard_emission_matrix.spec.ts` whose completeness is that drive's branch coverage; and it cannot see a route a host mounts in its own `start/routes.ts`. 26 self-test cases, over a fixture that is a faithful miniature of the real file because a fixture missing a span measures the absence arm instead of the rule",
  },
  {
    file: 'check-ai-companion-refusals-are-choked.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 14-companion.md, P4 (D8-I4)",
    // WHAT THE COMPILER ALREADY DOES, so this row does not claim it. The disposition record is
    // `Record<(typeof COMPANION_REFUSAL_CODES)[number], CompanionRefusalDisposition>`, so a new
    // refusal code with no zone is a compile error, and both exits `switch` with `assertNever`,
    // so a new zone nobody handles is one too. This guard is only the half no type reaches.
    //
    // ITS OWN SELF-TEST CAUGHT RULE 2 BEING WRONG TWICE IN OPPOSITE DIRECTIONS, which is the
    // thing worth carrying out of this row. Read on the comment-AND-string-stripped source, the
    // rule found nothing at all, because the discriminant it looks for IS a single-quoted string
    // and the strip had blanked its own subject. Read on the raw source instead, it matched
    // `RefusalSubject`'s own declaration, `{ readonly kind: 'none' }`, which is a type and not a
    // refusal, so it was red over the clean tree. Those are the two mistakes P6 measured one
    // guard along, from both sides at once, and the fix was to stop pinning the SPELLING and
    // anchor on the `companionRefusal(` CALL, reading its argument text to the matching paren. A
    // type declaration is not a call, and a `kind: 'none'` moved onto its own line inside a call
    // still belongs to it. Two cases pin each direction.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: the owner-mismatch
    // refusal re-pointed at `{ kind: 'none' }` turns rule 2 red naming its line, which is round 1
    // location 116 exactly. Its three null arms were planted together and left every rule silent:
    // the disposition record's keys reordered, the handoff catch's binding renamed to `refusal`
    // with its uses, and `// this used to be a bare throw new AIException with { kind: 'none' }`
    // written above the choke.
    why: "P4's scannable half, four rules with TWO declared subjects rather than one glob, because P6 measured in this same rail that two rules in one guard wanting two subjects produces a finding that cannot name the file it is about, which `check-ai-mutants` rule 5 then filters: rules 1 to 3 are the controller named in `CHOKE`, rule 4 is `src/companion/` named in `SURFACE`. Rule 1 forbids `new AIException(` in the choke, including the form split over four lines, because the invariant is that none of the fourteen throw sites remains loose and the shipped `no_silent_ai_guard.spec.ts` cannot do this job: it is a FILE-level rule that passes as soon as the file is registered and contains one `emitAiGuardEvent(`, which is why all fourteen were green under it. Rule 2 requires every `{ kind: 'none' }` refusal to carry a `// refusal-subjectless-ok:` justification at a 20-character floor, found in the comment block immediately above the call rather than in a fixed window, because a fixed window is wrong in both directions: a three-line justification fails over a correct state and a one-line window lets the justification of the refusal ABOVE count for this one, which is a case. Rule 3 is a SOLE-CONSTRUCTOR rule in both directions, `new CompanionRefusal(` only inside `companionRefusal`'s own body read past its parameter list, and a mint with NO caller fails too, because a rule forbidding extra callers passes happily over zero. Rule 4 is what makes the disposition lookup's second arm a measurement instead of a silent default: every refusal code literal raised anywhere under `src/companion/` must be in `COMPANION_REFUSAL_CODES`, read from the choke's own array so the rule cannot disagree with the code it judges, which is how `companion_unavailable` from the session store and the stream limiter got a zone. The two strips are different because the two subjects are: rules 1 to 3 blank strings as well as comments, since a mutant row quotes the forbidden spelling as TEXT, and rule 4 blanks comments ONLY, since a code literal IS a string. WHAT IT CANNOT DO, in those words: an author who constructs the exception through an alias, and one who supplies `{ kind: 'none' }` with a plausible sentence attached, which is rule 2's whole known price and which P4 labels an honest weak mechanism. It says nothing about whether a zone is the RIGHT zone for a code. 28 self-test cases",
  },
  {
    file: 'check-ai-rate-limit-fingerprints.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 14-companion.md, P1 (D8-I1)",
    // WHAT THE TYPE ALREADY DOES, so this row does not claim it. `AiRateLimitFingerprint` is a
    // branded `string` over a `unique symbol` `cost/ai_rate_limiter.ts` does not export, so
    // `fingerprint: sessionId` is TS2322, watched by planting the shipped spelling back. The cast
    // that escapes a brand is `check-ai-companion-brands.mjs`'s rule 1, which gained this brand's
    // row in the same commit. Neither half is repeated here.
    //
    // THIS GUARD CAUGHT ITS OWN AUTHOR, which is the thing worth carrying out of this row. Written
    // with P1's three producers as the document lists them, rule 2's reached arm went RED on the
    // clean tree: `principalFingerprint` had no caller, because its consumer is P3's
    // `companion_attach` bucket. Shipping it would have been a sanctioned derivation that nothing
    // performs, which is the R4 shape this whole rail exists to delete, so the producer was
    // withdrawn from P1's commit and P3 lands it with its caller. The same reasoning kept
    // `companion_attach` out of `AI_BOUNDED_RATE_LIMIT_OPS`.
    why: "P1's bucket half, four rules over `packages/ai/src`. Rule 1 holds that a `fingerprint:` property inside a `.check(` argument is a PRODUCER CALL and not a bare identifier or a member expression, which is weaker than the brand and catches a different thing: the brand stops a `string` arriving, and this stops a branded value being carried in from somewhere a reader cannot see, which is how `provider.keyFingerprint ?? provider.name` came to live at five call sites with the type system silent about all five. The call is read to its matching paren rather than line-wise, because every real one spans five lines. Rule 2 holds the producer set closed and reached in BOTH directions: every declared producer is exported by the mint and called from outside it, and the mint exports no OTHER function returning the brand, a fifth producer being the one way to reintroduce an unvetted derivation with every other rule green. Rule 3 is the one that makes P1's own honesty bound enforceable rather than recorded: a brand forces a derivation's SHAPE and never its PROVENANCE, so `presentedSessionFingerprint` brands a request header and is confined to `companion_handoff`, the single op whose bound is layered under the tenant-wide one. It keys on the op LITERAL and reports an undecidable `op:` rather than passing over it. RULE 4 WAS ADDED BY A RED RUN RATHER THAN BY DESIGN: rule 1 as P1 words it refuses every member expression and went red at two real sites, `this.deps.ingestion.providerFingerprint` and its retrieval twin, both one-line delegations to `providerKeyFingerprint`, so it was reporting the SHAPE of a reference rather than the provenance of a value. Weakening rule 1 to admit member expressions gives back the whole rule, since the five-site convention is a member expression too, so the two getters are a DECLARED exemption that rule 4 checks in both directions: the named member must exist and its body must call the named producer, and a delegate that stops delegating is a finding while rule 1 keeps admitting it at every call site. WHAT IT CANNOT DO, in those words: it reads text in a window around each `.check(`, so a call assembled through a helper or a variable holding a producer's answer is invisible to rule 1, and what that author gets is a line that reads as a lie in any diff; and none of the four says a derivation is a GOOD bucket for its operation, which is a judgement in the producers' docblocks and in the invariant. 23 self-test cases",
  },
  {
    file: 'check-ai-single-resolver.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 14-companion.md, P5 (D8-I5)",
    // WHAT THE COMPILER ALREADY DOES, so this row does not claim it: nothing. A second reader of
    // `config.ai.companion.sessionTtlMs` that supplies its own fallback is ordinary, well-typed
    // TypeScript, which is exactly why one fact ended up with four readers and three answers. The
    // compiler cannot see a disagreement between three correct programs.
    //
    // ITS SUBJECT WAS WIDENED BY A PLANT RATHER THAN BY A PREFERENCE, which is the thing worth
    // carrying out of this row. P5 specifies the rule over `DEFAULT_AI_COMPANION_*` alone, and
    // planting `companion.sessionTtlMs ?? MAX_AI_COMPANION_SESSION_TTL_MS` in `validate_config.ts`
    // left it GREEN. That is a real defect shape and the most permissive one available: an absent
    // field defaulting to the CEILING rather than to the default. The widening was checked BEFORE
    // it was taken, because widening a subject until the correct state is a violation is the
    // mistake D4 measured in two guards of this bundle: the leaf reads all ten constants, five as
    // defaults and five as clamp ceilings, so rule 2 stays satisfiable and rule 1 stays green.
    why: "P5's restatement half, two rules over `packages/ai/src` with the family DERIVED from `constants.ts` rather than listed. Rule 1 holds that no family member is an operand of `??` outside the leaf, read from the TypeScript AST and not line-wise, because the two spellings are one defect: prettier wraps the fallback across two lines as soon as the line is long enough and a line-wise rule reads the wrapped form as clean. A TEXT WINDOW WAS THE FIRST DESIGN AND IT IS WRONG IN THE OTHER DIRECTION, which is worse: `const a = x ?? 1` on one line and a bare family mention on the next sit inside any window wide enough to catch the wrap, so the rule would have gone red over correct code. A `??` whose operand contains the identifier is exact, carries no window, and is what the compiler itself sees; both operands are read, since `DEFAULT_X ?? declared` is the same disagreement written backwards. Rule 2 is the direction that forbids nothing: every member of the family must be read BY the leaf, because a rule that only denies goes green the moment the resolver's body is deleted, and a default no resolver folds is a published bound a host can set, pass boot validation with, and be governed by nothing. THE DERIVATION IS WHAT MAKES RULE 2 WORTH MORE THAN A GREP: the family is read off the `export const` declarations through the AST, so a mention of the prefix in prose cannot enlarge it and a seventh default added tomorrow is inside both rules with no edit here, where a hand list would make rule 2 agree with itself by construction, which is the defect the carry ledger measured when nothing read it. `constants.ts` carries NUL bytes, so it is read through `readFileSync` and never a shell grep. WHAT IT CANNOT DO, in those words, and P5 labels this an honest weak mechanism: it is exactly as strong as the ten-constant family is small, and an author who writes a fourth reading from a bare LITERAL rather than from a named constant is invisible to it. It is the pair of `check-ai-validate-config-is-leaf.mjs`, which holds the import graph while this one holds the restatement; neither holds the other's half. 19 self-test cases",
  },
  {
    file: 'check-ai-validate-config-is-leaf.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 14-companion.md, P5 (D8-I5)",
    // WHY AN IMPORT RULE IS PART OF A RESOLVER INVARIANT. `config/validate_config.ts` calls itself
    // eager, pure validation and is reached from `config_preset.ts` and the public barrel, so
    // whatever it imports is loaded when a host CONSTRUCTS its configuration, before anything has
    // booted. P5 moved the resolver into a leaf precisely so the doctor check and the boot
    // validator could call it without that cost, and nothing in the type system remembers why.
    //
    // THE DOCUMENT'S VERSION OF THIS RULE CANNOT BE IMPLEMENTED, and the measurement is the row.
    // P5 specifies an allowlist of exactly three value imports, `constants.js`,
    // `isthmus/ai_guard_audit.js` and `services/companion_settings.js`. That sentence predates
    // wave 1: there is no `isthmus/` and no `services/` in this tree, and the file has EIGHTEEN
    // value imports, fifteen inside its own directory and three owned by other rails' TARGET_RULES
    // rows. An allowlist of three would have been red at fifteen sites over correct code, which is
    // the mistake `check-ai-anonymous-route-scoped.mjs`'s rule 1 made against K5's own wording.
    why: "P5's import half, three rules over `packages/ai/src`, holding the property the document was reaching for in a form this tree admits. Rule 1 forbids SEVEN named modules in the TRANSITIVE value-edge closure of the entry, the controller plus the six whose load cost is the reason the leaf exists, and transitive is the whole point: the way this regresses is not `validate_config -> controller`, which a reviewer stops, but a validator reaching a rail module that reaches one of these, which no reviewer reading one diff can see. WATCHED: one planted value import of the controller produced THIRTY findings, all seven forbidden modules plus four escaped directories, which is the argument for the transitive form stated as a measurement. Type-only edges are ignored because they are erased, which is why the controller's own `import type AiRateLimiter` beside its value import of the same module is not a contradiction; a bare side-effect import IS counted, since the module runs, which is the case `carry-readers.mjs` was found blind to in the kernel bundle; a mixed named list is an edge, since one value binding loads the module. Rule 2 is the direction that forbids nothing and the state it covers is the SHIPPED one: an entry that stops reaching the resolver is a boot validator judging bounds it does not resolve, which is how the TTL defaults came to be restated by hand with no ceiling, and a deny list alone is green over it. Rule 3 is the conservative half, because rule 1 can only forbid a module somebody has already written and is blind to a heavy module created tomorrow: the closure must stay inside FOUR admitted directories, `config/` being the entry's own and the other three being exactly the TARGET_RULES rows `src/module_graph.ts` already carries for this file, so this guard agrees with the module graph rather than inventing a second opinion about it. A fifth directory is a finding, which costs a conversation rather than an incident. WHAT IT CANNOT DO, said in its own header: it prevents the import-graph regression and not the restatement, so an author who COPIES the resolver's body into this file satisfies every rule here. `check-ai-single-resolver.mjs` is the one that catches that, and the two are a pair. 21 self-test cases",
  },
  {
    file: 'check-ai-answer-minted.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 06-extraction.md, X1 (D3-I1), the rail's critical",
    // WHAT THE TYPES ALREADY DO, so this row does not claim it. `AdmittedPayload` is a branded
    // string over a non-exported `unique symbol` and `AdmittedToolCall.arguments` carries it, so
    // re-adding the capture and reading the answer from it is `TS2322` at the repair loop's `raw:`
    // assignment. WATCHED, by planting the shipped shape whole. The gate chain takes a
    // `MeasuredFragment`, so a new gate has to confront which carrier the payload is on rather
    // than reaching for `.data`, and `target` is required on `runOneShot`, which closes the
    // `?? oneShotStreamTarget()` escape X7 also names.
    //
    // WHAT NO TYPE REACHES is the capture COMING BACK, and the cast. A producer can read
    // `fragment.toolCall` tomorrow and push it into a local array, which compiles: the brand stops
    // the value being USED as an answer and nothing stops it being collected. So the scan is half
    // the mechanism and not decoration, in the design's own words. WATCHED FAILING AGAINST THE
    // REAL TREE on the shipped line, where it reports both the read and the push, and restored by
    // the inverse edit.
    //
    // THE EXEMPTION IS THE INVARIANT'S OWN HONESTY BOUND and is recorded rather than worked
    // around: `tool_loop.ts` captures calls beside the gate exactly as the extract path did,
    // because `buildToolLoopProducer` consumes them INSIDE the producer to drive the next round and
    // there is no collector to mint from. Known-uncaught, not covered.
    why: "X1's scannable half, four rules over `packages/ai/src` with comments and all three string forms blanked. Rule 1: `.toolCall` is read in exactly three modules, each with a written reason, held in BOTH directions so a row that stops describing a read is deleted rather than inherited by the next module to take that path. The three are the measure, which is the sole place that decides which carrier a payload travels on; the mint; and the tool loop, which is the honesty bound. Rule 2 holds the one `as AdmittedPayload` in the mint, both ways, because a rule that only forbids goes green the moment the brand stops being produced and then every payload is whatever the compiler inferred. Rule 3 forbids that cast everywhere else and forbids `as unknown as` INSIDE the three carrier modules, which is the laundered form a direct match misses and has no legitimate use where the answer is handled; outside them it is somebody else's rule. Rule 4 is the shipped defect's exact shape, a `.push(` of a `.toolCall`, held everywhere but the one admitted pusher. `toolCalls` and `toolCallId` are deliberately not matched, since they are other things. WHAT IT CANNOT DO: rule 3 reads text, so a cast spelled through an alias escapes it, which buys an author a line that reads as a lie in any diff. 14 self-test cases, their fixtures DERIVED from the reader list rather than naming a path, because a fixture that names one module drifts the moment the list changes",
  },
  {
    file: 'check-ai-caller-model-bounded.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 06-extraction.md, X5 (D3-I5)",
    // FOUR COPIES OF ONE RULE, NONE OF THEM RIGHT, AND NOTHING DROVE ANY OF THEM. Each of the
    // chat, extract, embed and retrieve controllers carried
    // `if (body.model !== undefined && (typeof body.model !== 'string' || body.model.length === 0))`
    // and not one bounded the LENGTH, so an oversized name passed every parser, reached the audit
    // row, and was truncated there by `boundAuditStrings`. The row then states, append-only and
    // for ever, that the request asked for a model it did not ask for. The parse functions are all
    // module-private and no behavioural case sent a bad `model`, so none of the four was observed
    // either.
    //
    // HALF THE INVARIANT WAS ALREADY TRUE, which the guard's header states rather than claiming.
    // `06-extraction.md` says an oversized `model` raises `22001` in the append and fires
    // `guard.ai_audit_write_failed`, the audit-outage alarm, at a caller's choosing.
    // `boundAuditStrings` closed that before this rail: it runs on the one append path, before the
    // checksum, so no caller value can stop a row existing or trip the alarm. What survived is
    // what the row SAYS, which is the half the parser refusal is for. Checked against the
    // instrument rather than the paragraph.
    //
    // IT FOUND TWO SURFACES THE PANEL NEVER NAMED, on its first run and not by reading:
    // `batch_offload.ts` and `ingestion_offload.ts` parse a QUEUED payload whose `model` reaches
    // an audit row through `auditItemFailure`, and both checked it with `isNonEmptyString`, which
    // bounds nothing. The queue is a trust boundary, which is why those parse functions exist at
    // all. Six surfaces now, not four.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: restoring the
    // shipped check in the retrieve controller reddens both halves of rule 2 at once, the missing
    // call and the hand-written length read.
    why: "X5's scannable half, two rules over `packages/ai/src` with comments blanked. Rule 1 holds that the bound is DERIVED: `MAX_AI_CALLER_MODEL_CHARS` must come from `AI_AUDIT_COLUMN_BOUNDS` and must not be a numeric literal, because the longest model a caller may name IS the width of the column that records it, and a number declared beside that width instead of read from it advertises a maximum the trail cannot hold the day either one moves. That is X6's lesson one rail later, and the chain is complete: `AI_AUDIT_COLUMN_BOUNDS` is itself held against the migration stubs in both directions by `contracts_ai_audit_column_bounds.spec.ts`. Rule 2 is the surface census, held BOTH ways: every declared surface must reach `callerModelRejection`, a declared surface that stops reading `body.model` is red so the list only shrinks, a hand-written `body.model.length` check is red even beside a correct call (two rules about one field is how the four came to disagree), and a module reading `body.model` with no row at all is red, which is what the fifth controller walks into. ONE DECLARED EXEMPTION, `openai_embeddings.ts`, where `body` is the PROVIDER's response and `model` is what the vendor reported: that value lands in `modelVersion`, which exists precisely so a re-pointed alias is visible after the fact, and bounding it against what a caller may name would be a rule about somebody else's string. It is an exemption rather than a narrower pattern because nothing in the text distinguishes a request body from a response body, `body` being a local name, and a pattern that guessed would be the kind that gets silenced. WHY A SCAN AND NOT THE BRAND THE DESIGN ASKS FOR: `AuditColumn<N>` over every string field of `AiAuditRow` would force thirteen construction sites to re-establish a property the `boundAuditStrings` choke already holds unconditionally for every row, including rows of a controller nobody has written yet, and the design's own honest bound admits that an `as` cast reproduces the bug afterwards, so the brand rests on a scan either way. What no type reaches is the next author checking the field by hand, which is a source census. 15 self-test cases, three of them over the exemption table and one pinning that a comment mention is not a read",
  },
  {
    file: 'check-ai-config-rail-reachable.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 06-extraction.md, X7 (D3-I7) clause (a)",
    // CONFIGURED IS NOT CONSUMED, and `config.ai.documents` is the case that named the class.
    // `validate_config.ts` checked five keys and four money bounds there, each with an argument
    // about why it matters, over a rail no module in the package imports. A host could write a
    // paginator, declare page and character bounds, boot clean, and send a multi-page document
    // that was never paginated. The care taken over the validation is what persuades a reader it
    // works, so a block validated this well is the STRONGER advertisement.
    //
    // AND THE VALIDATION HAD NO WITNESS EITHER, which is sharper than the design said: the whole
    // per-key walk was driven by no spec in the suite, the only two cases over `assertAiConfig`
    // living in the integration tier this runner does not run. Validated with care, consumed
    // nowhere, observed by nobody.
    //
    // WATCHED FAILING AGAINST THE REAL TREE TWICE and restored by the inverse edit: softening the
    // boot refusal's wording reddens rule 2, and flipping the row from `refused-at-boot` to
    // `wired` reddens rules 2 and 3 together with the two messages that name the two ways out.
    //
    // ITS OWN FIRST RUN CORRECTED THE TABLE: the vision row named
    // `src/extraction/image_prepare.ts` and the module is `src/images/image_prepare.ts`, which
    // rule 2's tracked-file arm reported rather than silently reading as unwired. That arm is
    // there because an unwired rail and a renamed one need opposite repairs.
    why: "X7(a)'s reachability scan, four rules over an import-graph walk of `packages/ai/src`. TWO ROOT SETS, and the second is not optional: the published `exports` map, plus every `filePath` in `src/boot/commands.json`, because seven modules here are reached only by that manifest and an ace command is DATA pointing at a file rather than an import edge. Walking from `exports` alone reports all seven as orphans, and a guard whose output is seven false positives and one real finding gets an allow-list and then gets silenced. Reading the manifest also makes a row pointing at a file that does not exist red, which is exactly the defect D4 found by hand: every ace command this package published failed to load, because `filePath` resolves against `src/boot/` and six rows carried a bare filename, and nothing could notice because the manifest is hand-maintained data no spec opened. Rule 1 holds the roots and refuses an empty exports map or an empty command list rather than orphaning the package. Rule 2 is the table: each config block whose whole behaviour lives behind one module declares `wired` or `refused-at-boot`, a wired rail must be REACHED, and a refused one must be unreached AND refused by name in the validator, held on the refusal's own words so softening it to a warning is red. Rule 3 holds that nothing is unreached without a reason, in both directions, with two declared tooling-only modules (`module_graph.ts` and `no_silent_ai_guard_allowlist.ts`, both read by specs and scripts, which are deliberately NOT roots because a module reached only by its own test would otherwise read as wired). Rule 4 is the anti-inert half, since a walk that reached nothing would report either everything or nothing. WHY AN IMPORT GRAPH AND NOT AN IDENTIFIER SCAN, which is the design's own correction of its first version: a rule asking whether any module mentions the block was GREEN on the very file it was written for, since the rail reads its own config perfectly. Reachability was the question. WHAT IT CANNOT DO, in its own header: it reads relative specifiers as text, so an edge assembled at runtime is invisible, and it says nothing about whether a reached module is reached on a path anybody takes. The honesty bound of `06-extraction.md` doubted that a general walk over a package this size terminates cleanly; it does, because reachability is a set and not a path, and a cycle case pins it. 22 self-test cases, one of them pinning that a finding about the validator NAMES the validator. Measured on the real tree: 14 roots over 195 modules, 192 reached, and the one orphan with no reason was `document_paginate.ts`, exactly as the design predicted",
  },
  {
    file: 'check-ai-one-shot-disconnect.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 06-extraction.md, X7 (D3-I7) clause (b)",
    // THREE ABSENCES AGREEING, which is why no single required parameter closed this.
    // `runOneShot` read `options.target ?? oneShotStreamTarget()`, the factory's own parameter was
    // optional, and the default behind it was a controller nothing holds. The extract controller
    // took all three, so a client who navigated away mid-extraction stopped the provider call in
    // exactly NO deployment, while the factory's docblock said "The disconnect wiring is real, and
    // deliberately so". The first design closed the factory and left the `??` one level up.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: switching the one
    // production call to the inert arm reddens rules 2 and 3 at the same line, two mechanisms
    // agreeing on one defect.
    //
    // ITS OWN SUITE CORRECTED IT TWICE, both times for a reason this register already records from
    // another guard. First the arm it looks for IS a string literal, so blanking string contents
    // blanked the discriminant and rule 2 went silent over the exact defect it exists to catch;
    // the exclusion is positional now. Then rule 2 reddened the vocabulary's own declaration,
    // because the union's second member and the factory's `case` both have to spell the inert arm,
    // which is a subject widened until the repair is a violation, the mistake
    // `check-ai-entrykey-no-joiner.mjs` made from the other side. The declaring module is exempt
    // from rule 2 and judged by rule 3 instead, so the hole that exemption opens is closed rather
    // than accepted.
    why: "X7(b)'s scan, four rules over `packages/ai/src`. Rule 1 holds the factory's parameter REQUIRED, by the shape of the declaration rather than by a name, and separately forbids a `??` behind the target, which is the escape one level up that the first design left: requiring the parameter and then defaulting the whole target restores the defect with an extra step. Rule 2 forbids the `nothing` disconnect arm in every production module, with no allow-list, because everything under `packages/ai/src` is a request path and that arm hands back a signal from a controller nothing holds; the declaring module is the one exception, since the union and the switch both have to spell it. Rule 3 requires every call site, INCLUDING one inside the declaring module, to write `from: 'request'` at the call, which closes rule 2's exemption and also reports a correct choice hidden behind a variable: this invariant is about a choice nobody could see being made, so a choice a reader has to resolve elsewhere is the same state one step removed. Rule 4 is the anti-inert half, since rules 2 and 3 only forbid and a package that stopped using the one-shot path would leave them silent. WHAT IT CANNOT DO, in its own header: both arms are constructible anywhere, so no type and no scan stops a module OUTSIDE this subject from picking the inert arm, and the scan reads text, so a source assembled at runtime escapes it. What it buys is that the three absences cannot re-form. 18 self-test cases, two of them pinning the string-span reader and two the declaring-module exemption from both sides",
  },
  {
    file: 'check-ai-bound-relations.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 06-extraction.md, X6 (D3-I6), extended by 13-config-boot.md's B2",
    // NAMED HERE BECAUSE TWO DESIGN DOCUMENTS ALREADY NAME IT. `13-config-boot.md`'s B2 extends
    // this corpus instead of writing a second scan and cites this file by name, and X6 only said
    // "a source scan runs in `npm run check`" until the bundle-wide reconciliation. A citation
    // nobody can resolve in the document it points at is the docs-tier failure that bundle
    // indicts, committed inside the design bundle, so the file exists under the name both
    // documents use.
    //
    // WHAT NO TYPE REACHES is the ABSENCE of a relation, which is the whole class. A new ceiling
    // constant is a perfectly good `export const`, and the pair it forms with somebody's config
    // is invisible in every build, every type and every spec; the deployment is broken from the
    // moment it boots, because the crossing is a fixed property of the configuration rather than
    // of any request. Three such pairs existed. ONE was checked, in an inline `if`, and the other
    // two were checked nowhere.
    //
    // THE CACHE RELATION GETS NO REFUSAL OF ITS OWN and that absence is deliberate: because
    // `MAX_AI_MAX_EXTRACT_CHARS` is DERIVED from it, the ordinary bound check already refuses
    // every value the cache cannot hold, at the same number, so a second check beside it would be
    // unreachable by construction and therefore a control nobody could watch fail. What boot does
    // check is that the table and the published constant still AGREE, since the constant writes
    // its arithmetic inline to avoid a cycle.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: putting the literal
    // `262_144` back turns rule 4 red naming that exact figure, which is the number that shipped.
    why: "X6's scan, four rules over `packages/ai/src/config`, and it is the instrument for a defect whose whole shape is an ABSENCE. Rule 1: every `AI_*_MAX_BYTES` or `AI_*_MAX_CHARS` constant either appears in `AI_DERIVED_BOUND_RELATIONS` by name or carries an `@bound-unrelated` annotation in its own docblock; the annotation lives beside the constant rather than in a table here, because that is where the next author writes the next one. Rule 2 floors that reason at 40 characters, on the floor `18-verification.md` already applies to a mutant's `why`, because a bare `unrelated` marker is the shape the rule exists to stop somebody reaching for. Rule 3 holds every `ceiling` a row names against the real exports, so a renamed constant is red rather than a row describing nothing, and refuses an empty table. Rule 4 refuses `MAX_AI_MAX_EXTRACT_CHARS` as a literal: as independent literals it and `AI_IDEMPOTENCY_MAX_BYTES` were BOTH 262_144, so the package advertised a maximum its own idempotency store could not hold and an answer at the documented ceiling was cached by nothing. Measured at eleven ceilings declared unrelated and two in relations. WHAT IT CANNOT DO, in its own header: it reads a NAME, so a ceiling called something else opts out, and it cannot tell a true `@bound-unrelated` from a plausible one, which is the footing `check-isthmus-pillar.mjs` states about copied rows. What it buys is that the next ceiling cannot be added in silence. 14 self-test cases",
  },
  {
    file: 'check-ai-host-seam-outcome.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 06-extraction.md, X2 (D3-I2)",
    // WHAT THE COMPILER ALREADY DOES, so this row does not claim it. `HostCallOutcome` is a
    // discriminated union, so a caller cannot read `value` off a failure. `HostCallFailure` has
    // three members and eleven consumers key a `Record` on it, so a fourth cause breaks the build
    // at each of them. And `PredicateOutcome.verdict` is a RENAMED field, which is the forcing
    // construct the invariant needs: widening the boolean is not one, because
    // `AIFieldPredicateCheck` returns `boolean` and `outcome.value === true` would keep
    // typechecking, so only a dead field name makes every existing read fail to resolve.
    //
    // WHAT NO TYPE REACHES is a caller going back to assembling its own three lines, which is why
    // `composeDeadlineSignal` and `raceDeadline` are module-private now and rule 1 holds that.
    // Re-exporting either is a one-word edit that compiles and restores the shape seven of the
    // eleven call sites had. WATCHED FAILING AGAINST THE REAL TREE on exactly that edit and
    // restored by the inverse one.
    //
    // RULE 3 FOUND A REAL DEFECT ON ITS FIRST RUN and the brief's advice is why it was believed:
    // `tool_executor.ts`'s `toolAbort` is a SECOND copy of the composition, landed by D4-I5, and
    // its `dispose` cleared the timer and detached the parent listener WITHOUT aborting, which is
    // the defused-signal defect `host_deadline.ts` repaired in its own dispose and wrote a whole
    // spec group about. `#runHandler`'s own comment twenty lines above states the precondition
    // that makes it bite: a cause means the race rejected and the handler is still running
    // detached. That is `host_deadline.ts`'s first sentence coming true, that a second copy is how
    // one of them ends up subtly weaker. X2 added the missing abort; the copy stays, because it
    // records a cause per abort site and reports `alreadyAborted`, and its row says so.
    why: "X2's scannable half, four rules over `packages/ai/src` with comments and all three string forms blanked. Rule 1: `host_deadline.ts` exports neither `composeDeadlineSignal` nor `raceDeadline`, because the three lines a caller assembles around them are the three that let seven of the eleven host-callback sites answer one rejection for all three causes, so a client hanging up was reported as the host's repository being down. Rule 2 is the direction that forbids nothing, in both halves: each private function must still EXIST, or the deadline stopped being composed or stopped being raced, and `runHostCallback` must still be exported, or every consumer rolls its own race. Rule 3 forbids `new AbortController()` beside a `setTimeout` outside that module, which is what composing a deadline by hand looks like; it is DECLARED the weak rule of the four, since a bare controller is ordinary, and its two exceptions carry reasons and are held in both directions, which is what caught the author's own row going stale inside the same commit. Rule 4 refuses a `catch` that answers a literal `unavailable`, `unknown` or `failed` rejection with no cause in scope, which is the lazy shape; it deliberately cannot tell a CONSIDERED collapse from a lazy one, and two sites in this package collapse all three causes on purpose, the price-book probe and the reroute consent read, each with the argument written where a reviewer meets it. WHAT IT CANNOT DO, which is the invariant's own honest bound in its own words: nothing forbids a deliberate mapping of all three causes to one code. What changed is that the collapse is a written line a reviewer can object to instead of an implication of a `catch`. 15 self-test cases, its fixtures DERIVED from the exception list rather than naming a path, because a fixture that names one module drifts the moment the list changes",
  },
  {
    file: 'check-ai-total-code-maps.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 06-extraction.md, X3 (D3-I3)",
    // WHAT THE COMPILER ALREADY DOES, so this row does not claim it. `Record<CheckFailure, …>` is
    // total by construction: deleting the `'schema'` arm is `TS2741`, watched. And the conflated
    // arm that named this host's total bound and this host's output gate with ONE code is not
    // writable any more, because `CODE_BY_ABORT`'s key is
    // `Exclude<StreamAbortReason, 'fragment_rejected'>` and that reason has no arm except through
    // `overBound`. The design called the cause an honest weak mechanism on the reading that it
    // could still be written to drop the field; the `Exclude` is what takes that reading away, and
    // a scan re-asserting any of it would be the redundant device this bundle punishes.
    //
    // WHAT NO TYPE REACHES is the ANNOTATION. Totality lives there, not in the object: delete
    // `: Record<CheckFailure, …>` and the compiler infers the literal's own keys, so every member
    // is present by definition and the map is total over nothing, with a clean build, a green
    // suite and a map that reads exactly as it does today. That is rules 1 and 2.
    //
    // THIS GUARD WAS GREEN OVER THE REAL DEFECT AND ITS SELF-TEST PASSED 19/19 WHILE IT WAS, which
    // is the finding worth the row. Rule 3 locates `extractWithRepair` and brace-matches its body;
    // the first version took the first `{` after the name, which for every function in this
    // package that takes one options object is the `{` of the PARAMETER TYPE. So it scanned a list
    // of field declarations for the word `break` while the loop sat outside the span. The suite
    // could not see it because the fixture declared `extractWithRepair(options)` with a bare
    // identifier: a fixture unlike its subject in the one respect the subject is hard. Found by
    // planting the `break` in the real file and watching this guard say OK; the parameter list is
    // paren-matched first now, three cases pin it, and the fixture carries the real multi-line
    // signature. Then WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit.
    why: "X3's scannable half, four rules over `packages/ai/src` with comments and all three string forms blanked, because this rule's own words (`break`, `Partial<`, `CODE_BY_`) are words its header and the mutant corpus write out as text. Rule 1: every `const CODE_BY_*` or `const *_ARMS` carries a `Record<` annotation, and not `Partial<Record<…>>`, which admits the arm nobody thought of, and not `Record<string, …>`, which admits every key and covers none. Rule 2: nothing reads `MAP[x] ?? fallback`, which re-creates the default the totality exists to delete and moves the compile error a new member should cause onto a line that silently has an answer. Rule 3: `extractWithRepair` carries no `break`, which is a control-flow rule and not a type one in the design's own words, one hit before this rail and zero after; the `break` was the client-hang-up exit, and falling out of the loop reached the exhaustion return, which reports the PREVIOUS attempt's rejection, so a reader who navigated away was filed as a schema the model could not satisfy. `continue` is deliberately not forbidden, since the re-ask path is one. Rule 4 is both anti-inert halves, because rules 1 to 3 only forbid: a map census of zero and an `extractWithRepair` this scan cannot find are each a finding rather than a quiet pass. WHAT IT CANNOT DO, in its own header: rule 1 reads a NAME, so a map called something else opts out. That is narrow on a measurement, all five maps in the package matching the convention today, and the alternative, every object literal whose values look like error codes, is a judgement a text scan makes wrongly. Rule 3 is scoped to one function, so a `break` moved into a helper the loop calls is outside it, and what the loop would then be doing is returning through that helper, which is the shape being asked for. 22 self-test cases, three of them pinning the parameter-type bug above",
  },
  {
    file: 'check-ai-image-fault-single-seam.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 16-images.md, M3 (D11-I3)",
    // THE DISJUNCTION WAS WRONG IN BOTH DIRECTIONS AT ONCE, which is why this is one decision and
    // not two patches. `#prepareImages` asked `reason === 'preparer_timeout' || … ` over four
    // codes, 674 lines from the vocabulary that owns them. It was SHORT by the preparer's missing
    // dimensions, which only a host can cause and which therefore billed a 400 to a client who
    // sent a perfectly good picture, and OVER-BROAD on `preparer_failed`, which absorbed an
    // abandoned request and answered a 503 classified retryable, telling a suspended tenant to
    // back off while naming a preparer that was working fine.
    //
    // TWO STRIPPERS, AND THE SECOND WAS WRITTEN BY THE FIRST RUN OVER THE REAL TREE. Rules 1 and 2
    // have a string literal for a subject and keep the strings; rule 3's subject is a property and
    // `fault` is an English word, so it went red on `validate_config.ts` over "Not a host's fault:
    // the two are written in two files" and on `ai_provider_circuit_check.ts` over "not a fault:
    // set reroute to true". Both are prose in a template literal. Three self-test cases pin it.
    //
    // AND IT WENT RED ON ITS OWN CLEAN FIXTURE FIRST. Rule 3's declaration filter was borrowed
    // from `check-ai-invariant-14.mjs`, where a `parts:` whose value opens with a capital is an
    // annotation. The one legitimate construction here is `fault: IMAGE_FAULT[reason]`, which also
    // opens with a capital, so the borrowed heuristic read every real stamp as a declaration and
    // both minters as stamping nothing. The filter names `ImageFault` instead.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: restoring the
    // hand-coded `'image_prepare_failed'` throw in the extraction controller reddens rule 1.
    why: "M3's scannable half, four rules over `packages/ai/src`. What the COMPILER already holds is not claimed here: `IMAGE_FAULT` is a `Record<AIImageRejectCode, ImageFault>` over the closed `AI_IMAGE_REJECT_CODES` twin, so a code with no fault does not typecheck, and both minters take the closed code so a refusal cannot carry a spelling the map has no entry for. What no type reaches is M3's own honesty bound in its words, that the totality over the vocabulary is a compile error and the totality over the throw sites is not. Rule 1: ONE DECIDER for `'image_prepare_failed'`, exactly one file under `src` besides `runtime/ai_exception.ts`, held in both directions. The document says that count moves from 2 to 1 and it counted the DECLARATION: `ai_exception.ts` has to name the code, being its `AI_ERROR_CODES` member, its 503 and its `retryable` row, and declaring a code is not deciding a refusal is one. So the declaration is excluded by name and the checkable claim is one decider besides it, which was `ai_extract_controller.ts` before the repair and is `images/image_gate.ts` after. Rule 2: ONE CONVERTER, `CODE_BY_IMAGE_FAULT` declared in the gate and read in `extraction/image_refusal.ts` alone, both ways, because a second reader is a second place a refusal becomes an answer and it defeats the single emission site M4 rests on, while a map nobody reads is the resolved-validated-documented-and-unread shape this bundle is named after. Rule 3: NO FAULT IS EVER CHOSEN, constructed only in the two minters and only as `IMAGE_FAULT[reason]`, the minters INCLUDED, which is the half an exemption for them would have lost. Rule 4: the converter is reached from at least three CALL SITES, which is sites and not modules because all four of today's sites are in one controller and a module floor was red on the repair it protects. WHAT IT CANNOT DO: rule 1 reads one literal and `'invalid_request'` cannot be counted at all, that spelling being legitimate throughout the controller, which M3 states in those words, so the caller half of the attribution rests on `behavior_image_fault_attribution.spec.ts` driving every path against a table keyed on the closed array; and rule 3 reads text, so a fault spelled through a variable escapes it. Its subject is `src` and NOT the tests, unlike `check-ai-no-count-cast.mjs`, because rule 1 keeps string literals and a corpus row quoting the code would be read as a decision. 26 self-test cases",
  },
  {
    file: 'check-ai-image-single-admission.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 16-images.md, M1 (D11-I1) and M2 (D11-I2)",
    // THE DIMENSION NOBODY BOUNDED, and the price is summed over exactly it. Three byte bounds
    // shipped and a resolution FLOOR shipped; `admitPreparedImage` had one geometry test,
    // `longEdge < minImageLongEdgePx`, so `{ width: 1e9, height: 1e9 }` returned `ok` and nothing
    // objected. Control grep at the time: `minImageLongEdgePx` returned nine hits in
    // `packages/ai/src` and every maximum-geometry symbol returned zero.
    //
    // AND THE RAIL HAS TWO CONSUMERS WHERE THE FIRST DESIGN COUNTED ONE. That draft branded the
    // cost gate's input, which reaches the extract rail and not `ai_chat_controller.ts`, whose
    // `requestImageParts` path calls no admission at all. The brand is on the CARRIER instead, so
    // it rides `aiMessage()` and reaches both rails and the next one without either being named.
    //
    // THE BRAND LANDED WITH A `ReferenceError` AND A BEHAVIOURAL WITNESS CAUGHT IT. The first mint
    // was `{ ...image, [ADMITTED_IMAGE]: 'admitted' }`, which typechecks and throws on the first
    // request, because `declare const` gives the symbol no runtime value. Five cases of
    // `security_prepared_set_rebounds_both_dimensions.spec.ts` said so. That is the argument for
    // landing a brand with a run and not with a typecheck.
    //
    // WATCHED FAILING AGAINST THE REAL TREE, four plants and each restored by the inverse edit:
    // resetting `sofar` to a literal reddens rule 3 by line; a second minter inside the gate
    // reddens rule 1, which is why that count is over the whole subject and not per file; and the
    // two the compiler owns were watched too, an object literal pushed as a part landing its error
    // AT THE PUSH, which `16-images.md` section 7 names as a claim it wanted a compiler for and
    // never ran.
    why: "M1's scannable half, four rules over `packages/ai/src` with comments and all three string forms blanked. What the COMPILER already holds is not claimed here: `AdmittedImagePart` and `AdmittedImageGeometry` brand their members with a `unique symbol` the gate declares and does not export, so `parts.push({ kind: 'image', ... })` has no spelling, `AiMessageOptions.parts` takes `AITextPart | AdmittedImagePart` so `aiMessage` is a second error one line later, and the two cost inputs take the geometry half so an unadmitted picture cannot be priced either. What no type reaches is a CAST, which is the hole every brand in this repository has. Rule 1: the brand is asserted EXACTLY ONCE in the whole subject and that once is in `images/image_gate.ts`, held both ways. Once and not once-per-file is the half a file-level rule loses: M1's own mutant list asks for a scan that reddens on a second minter added INSIDE the gate, and a module-wide exemption would be green over `brandGeometry()` sitting beside the admission. Rule 2: the narrowing PREDICATE is held too, with one named exemption for `runtime/content_parts.ts`, because `x is AdmittedImagePart` is an unchecked claim exactly like `as` and a rule holding only the cast form would be satisfied by a one-line narrowing. Rule 3: no array literal in the `sofar` position, which is the request's own accumulator, since a fresh one per iteration defeats BOTH running totals while every type still checks. Rule 4 is two anti-inert halves: the sole constructor is reached, and `check-ai-invariant-14.mjs` still carries its constructor rule, because rule 2's exemption is sound only while `aiMessage()` is the sole minter of a parts-bearing message. SO THIS GUARD DEPENDS ON ANOTHER GUARD AND SAYS SO, which is what M1 asks for in those words. WHAT IT CANNOT DO: rule 3 is an honest weak mechanism in the invariant's own words, since an aliased `const none: AdmittedImagePart[] = []` defeats it and the branded tally that would close it is more ceremony than a four-line loop earns; and a brand forces a shape and never a behaviour, so nothing here forces the ceilings to be sensible numbers, which is why M4's counter ships a release ahead. Its subject is `src` and NOT the tests, the same scoping `check-ai-answer-minted.mjs` takes, because `tests/helpers/admitted_image.ts` holds the one stand-in a spec needs: some cost cases have to hand the estimator a geometry the admission refuses by design, which `estimateImageTokens`'s own docblock calls its backstop. Rule 5 is M2 FOLDED IN, which that document licenses for M4 and the same argument covers here: the subject is one admission, and M2 is the claim that it has ONE implementation of the declared-versus-measured comparison. The defect was a second one, and the sharper half is which: `checkPreparedShape` in `testing/conformance.ts` compared declared against measured all along, `admitReturnedImage` reproduced four of its five checks and dropped precisely that one, so two implementations of image admission existed and THE COMPLETE ONE WAS THE ONE PRODUCTION NEVER RAN. The rule holds `readImageDimensions` to two modules, which on its first run reported exactly the one call pair that had to move, and holds `compareDeclaredGeometry` to BOTH of its callers in the other direction, because a shared comparator with one caller is two implementations again with ceremony: production silently stops refusing a mis-declaring preparer, and the harness silently starts certifying one. A second guard over the same function would be the redundant device this bundle punishes. 28 self-test cases",
  },
  {
    file: 'check-ai-mutants.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 18-verification.md, section 7 item 3",
    // THE MEASUREMENT THAT BOUNDS THIS GUARD IS THE REASON TO READ ITS DOCBLOCK FIRST. Section 7
    // item 3 asks for the whole corpus in wave 0, before any rebuild code moves, and that is
    // PARTIALLY UNACHIEVABLE as specified. A mutant needs a site where the repair has landed,
    // because rule 1 wants an anchor matching today and rule 3 wants the edit to change the file,
    // and for an open defect the file already holds the defect: an edit there is either the same
    // code spelled differently, which is a null mutant wearing a mutant's name, or a guess at the
    // repair, which matches nothing. 179 of the 183 locations are open, so the honest corpus today
    // is FOUR mutants over two patterns, on the four sites the anchor census found closed, all four
    // closed by Fase B. The other 95 patterns are a ceiling in `mutant-coverage.debt.json` that only
    // shrinks, with the rule that a rail writes its pattern's mutant IN the commit that repairs it.
    //
    // ONE MUTANT HAS A REAL GUARD AND IT WAS VERIFIED BY PLANTING, NOT BY READING, which is what
    // section 8's honesty bound asks for: every "this spec stays green with the defect planted" claim
    // in that bundle was read from spec source and none was verified. Re-introducing the embedding
    // provider's unbounded `await res.json()` makes `check-bounded-reads.mjs`'s `judge` report at
    // that file, watched.
    //
    // WATCHED FAILING AGAINST THE REAL TREE THREE WAYS, each restored by the inverse edit: renaming
    // a local in `ingestion_offload.ts` turned rule 1 red for one mutant and two null arms at once;
    // flipping the one named guard to `none` turned rule 5's anti-inert arm red together with the
    // adapter table's reverse direction and the `namedGuards` floor, three mechanisms agreeing; and
    // weakening the replacement so it stopped being the defect turned the POSITIVE control red with
    // the message that the replacement is the likelier cause, which it was.
    why: "the AI rebuild's mutant corpus, seven rules over a TypeScript ledger a `.mjs` guard reads by transpiling it. Rule 0 is why that is safe: every import in the corpus is `import type` or a relative sibling, checked off the source BEFORE the transpile, so the output is data and importing it runs nothing. Rule 1 demands the anchor match exactly once in BOTH the raw and the comment-stripped source, because the anchors come from stripped text while the plant is applied to the real file. Rule 2 resolves targets through `trackedFiles()`, which refused the first run over an unstaged corpus rather than reporting zero. Rule 3 refuses a replacement equal to its anchor. Rule 4 holds the 60-character `why` floor, refuses a `skip`, `pending`, `todo` or `only` field that the type has no place for but a wide object does, and holds the two-sites floor for a critical or high pattern against a declared exception map. Rule 5 is both controls: a named guard must FIRE with the defect planted, a `none` that something catches is a red run on purpose so the number that must reach zero actually falls, and three null arms must leave every declared auditor silent. Rule 6 ties every mutant to the anchor census and its `closedBy`. Rule 7 pins the counts against floors and holds the owed patterns against the ceiling in both directions, which is 79 after D1-I1, D4's I2, I3, I8, I6, I4, I5, I1, I9 and I7, and D7's I5, I3, I4, I6, I7 and I2 each moved it: the corpus was four mutants over two patterns at birth, both closed by Fase B, and is 96 over 51 at D8-I1, with a ceiling of 47. THE THREE COUNTS IN THIS SENTENCE AND THE TWO BELOW ARE A LAGGING INDICATOR BY CONSTRUCTION and the gate prints the live ones on every run, which is why the register holds its SELF-TEST count against a floor and holds none of these: every rail moves them, this row said `thirty-six over eighteen` for four rails after it stopped being true, and that is this repository's own recurring defect committed inside the instrument written to measure it. Read the run, not the row. D8-I5 ADDED THE FIRST ADAPTER THAT SUPPLIES THE WHOLE SUBJECT FROM DISK, and the reason is a class the other adapters do not have: `check-ai-validate-config-is-leaf.mjs`'s rule walks a TRANSITIVE closure, so reachability is a property of the graph and not of any file a planter hands over. Measured before the adapter was written: handed the planted entry alone, the walk stops at its direct edges, all seven forbidden modules report the stale-row arm instead, every message names a module other than the plant, rule 5's filter drops them all, and the positive control reads as though the guard had stopped catching it while the guard is fine and the corpus is asking it to judge a graph of one node. Its sibling `check-ai-single-resolver.mjs:checkNoForeignFallback` supplies `constants.ts` for a smaller version of the same reason, that its family is DERIVED and a rule handed an empty family is vacuous rather than wrong. RULE 7 ALSO HOLDS `severityOfOwed` TO THE CEILING IN BOTH DIRECTIONS SINCE D7-I2, and the reason is the shape this bundle is named after sitting in its own instrument: that map ranks what is owed, no rule opened it, and it kept rows for ELEVEN patterns that already had their mutants. It never claimed coverage, so nothing read as closed that was open; what it misdescribed is how much is left and where to look next, which is the number criterion 2 is read by. The repair was purely subtractive, every owed pattern already having a severity. D4-I7's TWO MUTANTS ARE THE FIRST THAT SIT AWAY FROM THEIR FILED LOCATION, and the reason is recorded in their corpus docblock rather than worked around: T7's census rows are `tool_executor.ts:346` and `:351`, where `settle` writes the handler output, and the repair does not move those lines, it makes the claim they sit under true and makes the erasure reach the table. The rows stay OPEN and the closed count cannot see the repair, which is the floor-in-both-directions this file already records, met from the direction nobody had hit: a repair that leaves its line quiet. RULE 6 HAS NOW REFUSED THREE LEGITIMATE MUTANTS in one rail, twice because a repair extracted a control into a file the census cannot name and once because the defect's second site was never filed, and each is recorded in the corpus docblock with the plant made and watched anyway rather than worked around: the census counts findings, so a corpus keyed to it holds mutants only for defects somebody filed. A FOURTH CLASS APPEARED WITH T10 AND IT IS RULE 7's RATHER THAN RULE 6's: an invariant filed against NO location has no `COVERAGE.md` row, so it is not a pattern at all, and rule 7 refuses a mutant for a pattern the coverage table does not name. D4-I10 is that case, the table carrying D4-I1 to D4-I9 and no tenth, so its three plants live as specs and the ceiling did not move for it. The plants were made and watched regardless, and `07-tools-hitl.md`'s T10 names each with the oracles it reddens, which is the posture the other three refusals already set: the corpus is keyed to what a round filed, not to what a rail repairs. D7-I3 IS THE FIRST ROW THE TWO-SITES FLOOR ACTUALLY STOPPED, and the exception map it declares into was empty until then: its repair collapsed three filed locations onto one seam, so a second mutant would be a site nobody chose, and the two it cannot use are recorded rather than worked around, one naming an export the repair DELETES and one naming a lookup whose two spellings are behaviourally identical while no capability is deprecated, which makes the alias half of that invariant correct and unobservable in this tree. 37 of the 96 have a real guard rather than a ticket, the two newest being D7-I6's, whose adapter is the first here that has to OVERLAY the planted file onto the real tree rather than forward it: `auditPurgeIntent` judges a package and pins three paths, so handed the planted file alone it would report two absent pins, the filter would drop them for naming the wrong path, and rule 5 would conclude the guard had stopped catching the defect. This line read FOUR OF THE TWELVE while two rails grew the corpus past it, and the three that landed with D4-I3 are the second time a rail shipped its scan and its mutants together, two of them reddening `check-ai-invariant-18.mjs`. The rest declare `none` because their oracle is the typecheck or a named spec, and a scan holding what the compiler already holds is the redundant device this bundle punishes. One of D4-I2's tickets records a mutant that went red for the WRONG REASON before it was corrected, by crashing on a row rather than failing an assertion, which is the whole argument for planting over reading. The auditor sweep is over a DECLARED adapter table, held both ways, because the auditors share no calling convention and a generic sweep would guess. 55 self-test cases, a number this row carried as 39, then as 50 and then as 52 while the suite grew, which is why the register holds it against a FLOOR rather than an equality. RULE 7 GAINED ITS OTHER HALF WITH D3-I1, AND IT IS THE SHAPE THIS BUNDLE IS NAMED AFTER FOUND INSIDE THIS GUARD'S OWN LEDGER FOR THE SECOND TIME: `patternsWithMutant` sat beside `patternsWithNoMutant` under a docblock saying in those words that rule 7 holds both in both directions, and nothing in this file ever opened it. It read 50 against a corpus of 56, so it had been wrong for several rails, and its only reader is a person who would take it as a fact. It is held by EQUALITY now rather than as a floor, because unlike the ceiling it is not a quantity anybody is moving in one direction but a restatement of the corpus, and a restatement that can lag is worse than none. The three cases it earned are the two ways a restatement rots plus the absent field, which the old fixtures left `undefined` and therefore in violation of a rule they were not testing. D7-I2 IS THE FIRST PATTERN WHOSE TWO SITES SIT IN ONE FILE, and the floor is met rather than declared away: the posture's resolver call is the shipped collapse, and its `off` arm is the state the two-member type does not forbid, which is how that mutant corrected a docblock of mine that claimed it did",
  },
  {
    file: 'check-ai-config-bounds.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 13-config-boot.md, B3 (D10-I3) rules 1 and 2, B1 (D10-I1) rules 3 to 5",
    // TWO RULES TODAY AND B1 ADDS THREE, the same arrangement `check-ai-reserve-choke.mjs` has:
    // one script per subject, rules arriving with the rail that owns them.
    //
    // RULE 1 IMPORTS THE GENERATOR'S RENDERER RATHER THAN SPAWNING IT, and the reason is this
    // register: `dispatch` spawns a guard with NO arguments, so a generator parked here as an
    // active row would WRITE the file it is meant to be judging and report success. That is the
    // same shape `check-generators-honour-check.mjs` exists for one directory over, and the
    // generator is a `tool` row below for the same reason.
    why: "B3's two scannable halves over `packages/ai/src`, and B1 adds its three to this script. RULE 1: the committed `config/config_keys.generated.ts` reproduces from the declarations in `define_config.ts`, heritage resolved transitively, so a key list that drifted is red in both directions, a name missing refusing a config that has always worked and a key with no field being an option nothing reads. It imports the generator's pure renderer instead of spawning it, because this register's runner spawns a guard with no arguments and a generator in an active row would overwrite its own subject and pass. RULE 2: a function in `validate_config.ts` whose PARAMETER'S DECLARED TYPE resolves to a closed config block either calls `assertKnownKeys` or refuses its block unconditionally. Keyed on the type and never on the name, which is not a preference: `assertRateLimit`, `assertProfile`, `assertObligation` and `assertRequirement` are all validators over blocks and none matches `assert*Config(`, so a name rule reads green over four of the functions it exists to cover, and the self-test watches a rename change nothing while a rename plus a stripped walk still fails. The unconditional-refusal arm is a PROPERTY and not a name exemption, a top-level `fail(...)` in the body, because `assertDocumentsConfig` refuses the whole `documents` block (it is consumed nowhere) and a walk after that is unreachable code, while a name list would have stayed true the day somebody made the refusal conditional. WHAT IT CANNOT DO, in those words: nothing here forces a validator to consult the RIGHT list, since `assertKnownKeys('cost', cost, SPECS.embedding)` typechecks and the rule sees a call; what it buys is that a validator with NO call is a red build, which is the failure that shipped eleven times, and the cheap identifier-matching rule that would close it is deferred and recorded by `13-config-boot.md` as a rule about the fix rather than about the defect. AND A VALIDATOR WHOSE PARAMETER IS `unknown` IS INVISIBLE TO IT: the document names `assertToolDefinition` as in scope and the tree refutes it in both states, that parameter being `tool: unknown` at `e861abd` and today because the value is judged by `checkToolDefinition`, the request path's own checker, in another module. Rule 2 also refuses to pass having judged nothing, which is the arm that catches the parameter types moving. RULE 1 ALSO HOLDS THE `.generated.ts` SUFFIX AS A CENSUS, in both directions, because `eslint.config.js` stopped linting that name in this same change: a formatting error in a file nobody edits by hand has no fix short of teaching a generator prettier's line breaking, and an unheld exemption is a door a hand-written module leaves the lint set through. RULES 3 TO 5 ARE B1's and they land with the same script, which is `check-ai-reserve-choke.mjs`'s arrangement: one script per subject, rules arriving with the rail that owns them. RULE 3: `Number.isInteger(` and `Number.isFinite(` appear nowhere outside the five helper bodies, which is the HONEST WEAK MECHANISM the invariant labels in those words, since nothing in TypeScript stops an author writing the test inline. It needs NO exemption list, and that is what the helper collapse bought: the six identical contract-version copies were the largest legitimate inline population and each became one call, so the census went to zero rather than to six. RULE 4: a bound is an identifier named `MAX_*`, never a literal, and what it CANNOT do is in the invariant's words, it proves an identifier was passed and never that its value is right; it narrows the document in one place and says why, admitting the literals 0 and 1 in the FLOOR position because a floor of zero or one is a structural fact about the quantity rather than a bound somebody chose, while any other floor is refused like a ceiling. RULE 5 holds the deletion itself, which is the whole mechanism: `assertPositiveInteger` going away is what made all twenty-four of its call sites name a ceiling to compile, and one function restores the free choice at every one of them at once, so the four deleted peers are held BY NAME and a new two-parameter helper that decides what a number is is refused BY SHAPE. RULE 1 ALSO HOLDS THE `.generated.ts` SUFFIX AS A CENSUS, in both directions, because `eslint.config.js` stopped linting that name in the same change: a formatting error in a file nobody edits by hand has no fix short of teaching a generator prettier's line breaking, and an unheld exemption is a door a hand-written module leaves the lint set through. 33 self-test cases plus a focused unit spec, and four things were watched rather than read. Rule 1 went red by DELETING heritage resolution from the generator and regenerating: the anti-incomplete-parse group went red naming `apiKey` and `behavior_ai_config.spec.ts`'s `a valid embedding block passes` went red with it, which converts the fix-order row's central claim from a reading into an observation. Rules 3, 4 and 5 were each planted in the real file and restored by the inverse edit, the tree byte-identical after. AND RULE 3's FIRST VERSION WAS WRONG IN A WAY ONLY A RUN SHOWS: it found its hits in comment-stripped text and placed them against spans the TypeScript parser measured on the original, while the strip DELETED line comments instead of blanking them, so every offset after one shifted and the rule reported four of the five helper bodies it exempts as violations. The exemption was correct and the arithmetic was not; a strip that changes length cannot be mixed with a parse, and the unit spec pins the length property rather than the symptom",
  },
  {
    file: 'check-ai-config-consumers.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 13-config-boot.md, B7 (D10-I7)",
    // THE COMPILE-FORCED HALF IS NOT IN THIS SCRIPT and is the stronger one:
    // `config_consumers.ts` declares a `Record` over the generated `AI_CONFIG_FIELDS`, so a config
    // field nobody classified does not typecheck. This row is the half a type cannot do.
    why: "B7's scan half, over `packages/ai/src/config/config_consumers.ts`. R4 is the severest pattern in this domain, a control resolved, validated, documented and then read by nobody, and the rail filed it three times. The altitude the location needs is one level up and one stage earlier: not \"did the host set this number\" but \"does anything read it\", asked of every field at build time. RULE 1: every `kind: 'read'` row names a module that exists and mentions the field's own identifier in a property-access, string-index or destructured-binding position. READ OFF THE AST, WHICH IS WHERE THIS IS STRONGER THAN B7's WORDING: the invariant specifies a mention \"in comment-stripped source\", and measured both ways over the real tree a TEXT rule finds a reader for 198 of the 200 fields, because `enabled`, `preset` and `timeoutMs` appear in prose, in unrelated locals and in other packages' vocabulary all over the tree. The AST reading leaves three with no reader and those three are exactly the ones whose only consumer is boot. A rule that answers OK for 198 of 200 whatever the truth is would be the shape this repository is named after. RULE 2 IS THE DIRECTION THAT KEEPS THE EXEMPTIONS HONEST: a `validate_only` or `resolved_only` row whose identifier IS read by something outside `src/config/` is a false sentence, so the arms cannot become a parking space, and `src/config/` is excluded on purpose because every one of the 200 is named in `validate_config.ts` by construction, which makes a validator's mention the question rather than the answer. RULE 3 is anti-inert with four arms, the generated list parsed, the module walk's size, a non-empty `read` population and the table total in both directions, and its floors are PARAMETERS with the production values as defaults so that a three-field fixture cannot retire the rule it is testing. WHAT IT CANNOT DO, in the invariant's own words and not softened: nothing forces the classification to be TRUE. A mention inside a dead branch counts as a mention, which is the distinction that cost D3-I7 a rewrite, and an author can name a module that uses the identifier for something else. What the mechanism buys is that a false statement has to be written down as a sentence next to three shipped docblocks that already assert it, instead of being the absence of a thought. THE BOUNDARY WITH D3-I7 IS STATED SO THE TWO SCANS DO NOT COLLIDE: that one is an import-graph reachability scan over MODULES and it explicitly retracted its identifier-read version for being green on the very file it was written for, and it cannot see this defect because `ai_companion_controller.ts` is reachable; this is a per-field classification at a different granularity whose weak half is one named module per field rather than \"somewhere on a request path\". WATCHED AGAINST THE REAL TREE with the mutant B7 names: replacing both `settings.payloadMaxBytes` reads in the companion controller with the literal turns rule 1 red for a field that is genuinely consumed, which is what proves the scan is not vacuous, and the comment two lines above that still names the field did NOT keep it green, which is B7's null mutant. 22 self-test cases, with the real package judged last under the production floors. THE ROWS WERE DERIVED AND NOT TYPED, by the same AST reading, because 200 hand-typed module paths would be wrong in ways nobody could find; eight companion rows were then corrected by hand because the derivation picked a DOCTOR CHECK for `handoffPerMinute`, a true reader and the weakest possible answer to who enforces a limit, which is the misleading classification the invariant's own residue warns about",
  },
  {
    file: 'check-ai-conformance-mints-problems.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 12-conformance-and-guards.md, K1 (D12-I1)",
    // WHAT THE COMPILER ALREADY DOES, so this row does not claim it. `SeamProblem` is the instance
    // type of an unexported class carrying a `#private` field, so a hand-written `string` is not
    // assignable to any accumulator in the harness and no object literal has a spelling for it:
    // `problems.push('...')` is TS2345, watched. What no type reaches is which PRODUCTION entry a
    // checker imports, and whether a problem the harness decided on its own has appeared beside a
    // rule it could have called.
    //
    // THE MECHANISM THIS REPLACES WAS A NAME REGEX AND THE REVIEW DEFEATED IT THREE WAYS, each in
    // one line: rename the function, write it as a `const`-arrow the `^function` anchor misses, or
    // inline its body into the caller. Section 4 of that document records four mechanisms enforced
    // by a name, all four deleted rather than reworded.
    why: "K1's scan half, four rules over `packages/ai/src` and `packages/ai/tests`. RULE 1 DERIVES ITS SUBJECT: every `*_CONTRACT_VERSION` export under `packages/ai/src/config` is a host seam this package versions, seven of them, and `packages/ai/conformance-seams.json` says what the harness does about each, held in both directions so a seam with no row and a row naming no export are both findings. A covered row needs its conformance function, its behavioural function and an IMPORT of every production entry point it names, which is the governing sentence of the whole rail made checkable: deleting `import { paginateDocument }` is a red run, watched. THREE ROWS ARE DEFERRED WITH A TICKET and that is the point of the file existing, by the user's decision taken as the invariant's second open question recommends: `FIELD_PREDICATE_CONTRACT_VERSION`, `REFERENCE_RESOLVER_CONTRACT_VERSION` and `EXTRACT_REVIEW_CONTRACT_VERSION` have no suite at all, and a guard honestly and loudly incomplete on the day it ships beats an allowlist that is quietly complete. The deferral arm is held in the direction that stops it becoming a parking space: a row declared uncovered while the harness declares its conformance function is red. RULE 2 PINS THE ESCAPE HATCH PER FUNCTION AND NOT AS A TOTAL, because D4 measured the difference in `check-ai-invariant-18.mjs` rule 2, which counted sites without locating them so a plant reproducing the shipped defect kept the count at one: `harnessProblem(` is attributed to its enclosing declaration off the AST, 25 mints over thirteen functions, so a new paraphrase appearing inside a checker is a finding at the function that wrote it. The legitimate population is real and small, and the three abort checks are in it for a MEASURED reason rather than a judgement: `raceDeadline` rejects immediately when the composed signal is already aborted and never calls the seam, so a preparer, a paginator or a resolver handed an aborted signal through production refuses whether or not it honours anything, and routing those three checks through the entry points would make them structurally unable to fail. RULE 3 IS THE ONE THAT TURNED OUT TO BE LOAD-BEARING AFTER THIS RAIL CLAIMED IT WAS NOT. The first draft of its own comment said `{ label, message } as SeamProblem` could not compile because a private field has no structural spelling; planted inside `conformance.ts` it typechecks CLEAN, because `as` asks only for sufficient overlap and the two public members supply it. So the carrier has the same single hole every brand in this package has, both cast spellings are refused here, and the minting class being unexported is held beside it because with the class exported a `new` is available everywhere and the cast rule would be watching the wrong spelling. A cast inside a string literal is not a cast anywhere, which is the strip D9 and D10 both had to widen, so the mutant corpus can quote the forbidden text. RULE 4 is anti-inert with four floors measured at the landing commit, seven seams, four covered, one deferred and twelve mints, each a little under its figure because what it guards is a parse that stopped matching. WHAT IT CANNOT DO, in the invariant's own words: it cannot tell whether a production rule is STRONG ENOUGH, so `admitParserReturn` being weak means both halves are weak in the same way, and it cannot see a checker that calls the right entry point and discards the answer, which is K2's compile error at `foldOutcome` in a different place. 24 self-test cases, with the real package judged last",
  },
  {
    file: 'check-ai-metric-registered.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 17-chat-retrieval.md, R8 (D13-I8)",
    // WHAT A TYPE ALREADY DOES, so this row does not claim it: `AI_METRIC_BINDINGS` is a
    // `Record` over a closed set, so a binding for a metric that does not exist does not compile.
    // What no type reaches is the other direction, an EMITTED metric with no binding, because
    // `emitMetric` takes a `string`.
    //
    // IT IS A NEW RAIL BECAUSE THE DIRECTION EXISTS NOWHERE, and R8 reports that as an inert
    // guard it FOUND rather than a gap it filled: a first draft of the invariant credited
    // `behavior_ai_metric_families.spec.ts` with "every emitted metric must be registered", and
    // that spec asserts produced-within-declared and explicitly pins an unmapped name as a
    // supported outcome. R8's fix order puts this rail BEFORE its own counter, in those words,
    // "without it the counter can be added, emitted and silently unregistered".
    why: "R8's registration half, four rules over `packages/ai/src`, all four off the TypeScript AST. RULE 1: every `AI_*_METRIC` passed as the SECOND argument of an `emitMetric` call is bound to a family. IT FOUND THREE ON ITS FIRST RUN and they are the R4 shape this bundle is named after: `AI_AUDIT_CHAIN_BROKEN_METRIC`, `AI_MEMORY_DEK_UNAVAILABLE_METRIC` and `AI_EMBEDDING_CONTENT_UNDECRYPTABLE_METRIC` were emitted by this package and bound to nothing, so each reached the scrape with a bare HELP line and was absent from every list the docs and the other specs consult. All three now carry their own family rather than one `ai_degraded_total` with three labels, because a family's sum has to be a POPULATION for its ratios to mean anything and those three share nothing but the word: a broken hash chain is an integrity finding, an unresolvable DEK is a key-management outage, and an unopenable row is one corrupt record among many. RULE 2 is the family side: every family a binding names carries help text, which the suite already checks and this checks without running one. RULE 3 IS A WARNING AND NOT A FAILURE, and the distinction is the honest half: a declared constant nothing emits is a series an operator will alert on and never see fire, but 29 of the 48 are emitted through shapes rule 1 cannot read (a `safely(() => emit(...))` wrapper, a renamed local, a table keyed on an outcome), so a hard failure there would be a rule about this scanner's reach rather than about the package. RULE 4 is anti-inert with four floors, MEASURED at the landing commit rather than chosen: 48 declared, 39 bound, 22 helped families and 22 readable emission sites, each floor a little under its figure because what it guards against is a parse that stopped matching. The `bound` floor was 40 in the first draft and the run said 39, which is arithmetic rather than disagreement. WHAT IT CANNOT DO, in those words: rule 1 reads a literal identifier in an argument position, so `reportSemanticCacheOutcome`, which emits from a table keyed on an outcome, is invisible to it; those three series are covered by rule 3's warning and by `check-ai-semantic-cache-report.mjs`, which owns that family's own invariant. `constants.ts` carries NUL bytes, so it is read through `readFileSync` and never a shell grep. 16 self-test cases",
  },
  {
    file: 'check-ai-erasure-boundary.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 17-chat-retrieval.md, R10 (D13-I10)",
    // WHAT THE TYPE ALREADY DOES, so this row does not claim it. `ErasureMarks` is nominal through
    // a private field on an unexported class, so a pair of strings read at a call site is not
    // assignable to `blocksWrite` and `blocksWrite` is the only comparison. What no type sees is a
    // reader that compares the RAW stored value and never calls `blocksWrite` at all, which is
    // what both shipped sites did, in OPPOSITE directions twenty files apart.
    why: "R10's scan half, four rules over `packages/ai/src`. RULE 1: a file that names a tombstone key builder may not compare a value. The two builders are named rather than guessed, `AI_MEMORY_TOMBSTONE_INFIX` and `companionTombstoneKey`, which is what makes the rule decidable, and the comparison is read with comments and strings blanked by a LENGTH-PRESERVING strip so the reported line is the real one. ITS CORPUS IS EMPTY TODAY AND THE OK LINE SAYS SO rather than printing a count that reads as coverage: only the two admitted consumers reach a mark, so rule 1 is PROSPECTIVE and fires the day a third module does, which a self-test case pins. THE COMPARISON PATTERN NEEDED WHITESPACE ON BOTH SIDES and the first version did not have it: `[<>]` reports every arrow function and every generic in the package, which it did, on six of its own fixtures. RULE 2 IS THE DIRECTION THAT FORBIDS NOTHING and it is the one with a live subject: both consumers must call `blocksWrite(`, because a consumer that stops either compares by hand again or decides NOTHING, and rule 1 is silent on the second. RULE 3 refuses a re-declaration of `toMillis`, the helper that answered 0 for a mark that is PRESENT and unparseable as well as for an absent one, which is the second reachable fail-open the review stopped one step short of: a corrupted erasure mark read as \"no erasure\" and the write proceeded. RULE 4 is anti-inert with three arms, the three modules present, the boundary naming all THREE parse members, and the admitted set asserted absent from rule 1's own corpus; its member arm reads the RAW source and not the stripped one, which is the correction it needed, because a discriminant member IS a string literal and the strip blanks the thing the arm looks for. WHAT IT CANNOT DO, in those words, and R10 labels it an honest weak mechanism: it matches two named key builders, so a THIRD erasure family with its own key name is invisible to it, and rule 3 pins a NAME, so a re-implementation called something else passes. What that one buys is that the cheap route back, copying the helper that was there, is a red build. 14 self-test cases",
  },
  {
    file: 'check-ai-caller-varying-hooks.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 17-chat-retrieval.md, R4 (D13-I4), the rail's other high",
    // WHAT THE TYPES ALREADY DO, so this row does not claim it. `AI_CALLER_VARYING_HOOK_VERDICTS`
    // is a `Record` over a closed `as const` array, and `SemanticCacheInput.hooks` is a `Record`
    // over the same array, required with no default, so a twelfth hook does not compile at the
    // construction site or at the classification table until both supply an entry. What no type
    // reaches is whether the ARRAY still matches the config, which is this guard's whole subject.
    //
    // IT GOES FIRST BY R4's OWN FIX ORDER, and the reason is a guard rather than a preference:
    // `ai_semantic_cache_sharing_total.spec.ts` is green today over the chat BODY, so landing the
    // code change first leaves it certifying the narrower domain while the next context-bearing
    // hook re-opens the hole behind a spec whose name says it cannot.
    why: "R4's derivation half, four rules over `packages/ai/src`. RULE 1: the set derived from `define_config.ts` and the closed array in `cost/semantic_cache.ts` agree in BOTH directions, so a context-bearing hook added to the config is a red build with no edit to this script, which is what R4's acceptance asks for in those words and which was watched by planting `sanitizeAnswer?: RedactOutput`. THE DERIVATION IS THE FINDING AND R4 RECORDS IT AS THE BUNDLE'S TRAP ARRIVING FROM A THIRD DIRECTION: its own first form enumerated \"AiConfig members whose declared type mentions HttpContext\", which returns exactly ONE member, `resolvePrincipal`, and misses `redactOutput`, the hook the whole invariant exists for, because that member names an ALIAS, plus four more that sit in NESTED interfaces. The mechanism was not weak, it was pointed at a domain that did not contain the hazard, and the invariant would have shipped green. So the derivation is one-hop alias resolution plus a transitive walk over every interface an `AiConfig` member names, and the mention is tested over the DECLARATION's text rather than over its shape, because `HostSeam<[HttpContext, ...], V>` is a mention inside a type argument and a shape rule would need an arm per generic wrapper. THE SET IS ELEVEN AND R4 PREDICTS SIX: the five it does not name are four authorization gates and a tool `handler`, each classified rather than dropped, because the point of a derived set is that a member cannot be left out by not being thought about. RULE 2 reads the verdict, and THE VERDICT HAS THREE KINDS WHERE R4 TYPES TWO, which is the second correction: `refuses-when-wired`, `invariant` and `covered-by-request`. Three of R4's own six named hooks are the third kind, because wiring a `retrievalFilter` does not make a non-RAG chat vary by caller and the request that DOES carry a retrieve block is already refused by the rung above; typed with two members it would have to read as disqualifying-when-wired and disable sharing for every deployment that has one, on every request, which is a hit-rate regression R4 does not describe. Every verdict carries a substantive `why`, because the claim IS the reason. RULE 3 IS THE ANTI-INERT ARM AND IT IS A PARSE ERROR rather than a finding: the derivation must contain all six R4 names, since a parser that silently returns one member satisfies rules 1 and 2 against an array of one, which is exactly what the first design's did. RULE 4 refuses a mutable array, because the closedness is the mechanism. WHAT IT CANNOT DO, in those words, and R4 states it as larger than a residue: a hook that varies by principal WITHOUT taking an `HttpContext`, by reading a request-scoped container binding inside a `redactOutput` typed `(tenant, chunk)`, is invisible to any decidable rule over the config file, and R4 does not propose classifying intent. 15 self-test cases",
  },
  {
    file: 'check-ai-chat-refusal-terminus.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 17-chat-retrieval.md, R6 (D13-I6)",
    // WHAT THE COMPILER ALREADY DID, so this row does not claim it, and it is spent. Deleting
    // `#failChatPreflight` made all ELEVEN of its call sites fail to resolve, which is why R6's
    // count is load bearing rather than decorative: every one was revisited in the same change.
    // What a rename effect cannot do is stop a TWELFTH refusal being written from scratch, by
    // somebody reaching for the two lines nine other controllers in this package legitimately use.
    why: "R6's scan half, four rules over `packages/ai/src`. RULE 1: zero `ctx.response.status(` in `chat/ai_chat_controller.ts`. Comments AND string literals are blanked first, because the controller's own prose quotes the forbidden spelling while explaining the rule, and the strip is LENGTH-PRESERVING so the line it reports is the line with the defect, which is the requirement D10 measured in `check-ai-guard-metadata-bound.mjs`; a template SUBSTITUTION survives the strip and its chunks do not, which is the other half that pass paid for. RULE 2 IS THE DIRECTION THAT FORBIDS NOTHING and it covers a state one edit away: rule 1 is satisfied perfectly by a package where NOBODY renders a refusal, so deleting the three lines inside `renderAiRefusal` would turn every refusal on all four operations into an unhandled exception with this guard green. The terminus must carry a render of its own. RULE 3 names the two callers rather than counting them, because they are two different claims: chat is the rail's subject and `access/gate_chain.ts` is where the renderer was extracted FROM, so a gate chain that stops using it means two renderers again, which is the state where two shipped specs pinned CONTRADICTORY renderings of two refusals a client cannot tell apart. RULE 4 is anti-inert with four arms, the three modules present in the scanned set and the deleted per-site renderer refused in any CALL position while admitted in prose, which is D10's lesson held rather than assumed. THE PACKAGE-WIDE VERSION OF THIS RULE WAS DELETED BY THE ROUND AND NOT REWORDED: \"only the terminus may call `ctx.response.status(...).send({ error })`\" fails on nine legitimate sites, in `ai_budget_controller.ts`, `ai_companion_controller.ts` and `ai_embed_controller.ts`, so the subject is the one controller the invariant is about and a self-test case pins that a sibling may render. WATCHED RED AGAINST THE REAL FILE: the step-7 arm rendered inline again turns rule 1 red naming its line, and the two new preflight cases go red with it. WHAT IT CANNOT DO, in those words, and R6 labels it an honest weak mechanism: it counts one spelling over source text, so `ctx.response.send({ error })` with no `.status(` renders a 200 with an error body and is invisible to it. Extending the scan to `ctx.response.send(` is not decidable in chat today, because the SSE path writes through the sink and a textual rule cannot separate the two without a parser. 19 self-test cases",
  },
  {
    file: 'check-ai-semantic-cache-report.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 17-chat-retrieval.md, R3 (D13-I3)",
    // WHAT THE TYPE ALREADY DOES, so this row does not claim it, and it is the larger half.
    // `SemanticCachePlan` is a discriminated union branded over a non-exported `unique symbol` and
    // minted only by `planSemanticCache`, so the four-clause gate the shipped call site re-derived
    // does not compile: none of its four locals exists. The similarity method's
    // `retrieval === undefined` arm is deleted by the compiler, because the arm it is handed
    // carries the seam as a required member, and that arm was the second half of the double count.
    // `reportSemanticCacheOutcome` takes a `ReportableSemanticCachePlan`, so an INELIGIBLE request
    // cannot be reported at all. A mutant that does not compile is the mechanism rather than an
    // obstacle, which is why the corpus row for this pattern plants the other defect.
    why: "R3's scan half, four rules over `packages/ai/src`. RULE 1: nothing outside `config/constants.ts`, `cost/semantic_cache_report.ts` and `guards/ai_metric_counters.ts` names one of the three series, BY IDENTIFIER OR BY ITS STRING VALUE. The identifier half is the one R3 writes; the string half is the hole that half leaves, because `emitMetric(tenant.id, 'ai_semantic_cache_miss', 1)` needs no import at all and is the cheapest route back to a fourth emission site. A STRING LITERAL IS THE SUBJECT HERE AND THAT IS NOT A CONTRADICTION of what D9 and D10 measured in two guards of this bundle: those rules were about a CAST and a BOUND, constructs the compiler reads as code, so the same words inside a string are prose; a metric name is a string and the literal IS the thing. Both halves read the AST, so the three guards and two docblocks that discuss these names are invisible rather than exempted, and the shared PREFIX is deliberately not a subject, because `name.startsWith('ai_semantic_cache_')` is how the partition cases count the family. RULE 2 IS THE DIRECTION THAT FORBIDS NOTHING: all three admitted modules must name all three series, because a rule that only denies goes green the instant its subject leaves, and a series dropped from the family table ships as a counter with no documented family, which is the state `ai_metric_families_documented.spec.ts` can no longer force a docs row for. RULE 3 LOCATES THE CALL SITES AND DOES NOT MERELY COUNT THEM, which is D4's measured lesson in this bundle: a guard that counted `slice(0, MAX_TOOL_DEFS)` sites without locating them stayed green over a plant that kept the count at one. Every call of `reportSemanticCacheOutcome(` must sit in a declared (file, enclosing function) pair and each pair's count is pinned, with every line printed on either failure so a third call names itself. R3 ASKS FOR ONE CALL SITE AND THE TREE ADMITS TWO, recorded rather than smoothed away: the exact tier's verdict is known inside the step-4 replay loop, which serves frames and returns, and the similarity tier runs after provider selection, the rate limiter and the liveness handle, so threading the hit forward to one statement would mean carrying a served-flag through the whole preflight. Both sites sit in `#chat` and both are pinned. RULE 4 is anti-inert with four arms, the three admitted modules present, a non-empty rule-1 corpus, at least one call site anywhere, and the admitted set asserted ABSENT from rule 1's own corpus rather than assumed absent, which is D10's lesson stated as a rule. WATCHED RED AGAINST THE REAL FILE: `this.deps.emitMetric?.(tenant.id, 'ai_semantic_cache_miss', 1)` planted inside `#nearReplay` turned rule 1 red naming the line and reddened the partition case in `behavior_chat_semantic_near_hit.spec.ts`, restored by the inverse edit. WHAT IT CANNOT DO, in those words, and R3 labels it an honest weak mechanism: exactly-once is a scan and not a type, the emit seam stays reachable from anywhere in the controller class because it carries every other metric the controller owns, and rule 3 catches a second CALL and not a loop around the first. 25 self-test cases",
  },
  {
    file: 'check-ai-retrieval-limits.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 17-chat-retrieval.md, R9 (D13-I9)",
    // WHAT THE TYPE ALREADY DOES, so this row does not claim it. `RetrievalLimit` is a `number`
    // branded over a non-exported `unique symbol` and it rides `RetrieveBody.limit`,
    // `RetrievalRequest.limit` and `search`'s `opts.limit`, so a raw number cannot reach `LIMIT ?`.
    // B2 landed that. What no type reaches is a fourth module folding the two knobs itself and
    // passing the answer through the mint: the brand forces the PATH and never the arithmetic,
    // which `retrieval_limit.ts`'s own docblock says in those words.
    //
    // ITS SUBJECT IS WIDER THAN THE DOCUMENT'S AND THE WIDENING IS MEASURED, not preferred. R9
    // scopes the rule to `packages/ai/src/gateway/`, a directory wave 1 deleted, and that scoping
    // would leave the chat call site in a sibling the scan never reads. The corpus is every tracked
    // `.ts` under `packages/ai/src` except `src/config/`, which is the same partition re-derived
    // against the tree, and it closes by construction the residue R9 declares open in its own
    // words, "nothing stops a third caller resolving a limit inline outside `src/gateway/`".
    why: "R9's scan half, four rules over `packages/ai/src` with the resolver and `src/config/` as the two declared exclusions. RULE 1: no module but `retrieval/retrieval_limit.ts` READS `defaultLimit` or `maxLimit`, off the TypeScript AST and never off text, for the reason D10 measured twice in one pass: a text rule finds a reader for 198 of 200 config fields because the words appear in prose and in unrelated locals, and a bound inside a string literal is not a bound anywhere. Six node shapes count as a read, property access, property signature, property declaration, property assignment, shorthand or renamed destructuring, and an element access whose argument is the string; a BARE string literal does not, which is what keeps the generated key census out of the rule the day somebody moves that file. Both docblocks that name `maxLimit` today are invisible rather than exempted. RULE 2 IS THE DIRECTION THAT FORBIDS NOTHING: the resolver must read BOTH, because a rule that only denies goes green the instant its subject leaves, and a gutted resolver leaves rule 1 silent while every request is served whatever a caller happened to write. RULE 3 IS NOT IN R9 AND IT WENT RED ON ITS FIRST RUN, which is the measurement worth keeping: `chat/ai_chat_controller.ts` and `retrieval/ai_retrieve_controller.ts` each imported `DEFAULT_RETRIEVAL_LIMIT` and `MAX_RETRIEVAL_LIMIT` and used NEITHER, left behind when B2 moved the resolution out, with lint silent on an unused named import and `knip:deps` reading manifests rather than bindings. A module holding both constants in scope is one line from the asymmetric fallback this rail deletes and needs no new import to get there. RULE 4 HOLDS THE EXCLUSIONS RATHER THAN ASSUMING THEM, which is the D10 lesson stated as a rule: an anti-inert arm whose corpus contained its own subject matched every word against its own declaration and stayed green under a plant, so the resolver and `config/define_config.ts` are each asserted ABSENT from rule 1's corpus and the config directory asserted present in the tree. A stale exclusion is then red in two places at once rather than vacuous. WHAT IT CANNOT DO, in those words, and R9 labels this an honest weak mechanism: it is a scan over declarations and not a type, so a reader that reaches the knobs through an alias built elsewhere, or writes the numerals 8 and 50 by hand, is invisible to it. What it buys is that the two cheap routes back to a second resolver, reading the field and reaching for the constant the resolver already reads, are a red build that names the line. 30 self-test cases, five of them rule 4's arms and five the false-positive direction the AST exists for",
  },
  {
    file: 'check-ai-route-chain-parsed.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 13-config-boot.md, B6 (D10-I6)",
    // THE RULE THE INVARIANT ASKS FOR IS INERT AFTER ITS OWN REPAIR, which is why this row exists
    // rather than a line added to a sibling. B6 words the scan as "the member expressions
    // `options.middleware` and `options.companion.handoffMiddleware` may appear only as arguments
    // to the two `assert*MountAllowed` calls", and the repair passes `options` WHOLE to both gates
    // and reads neither member anywhere, so the subject set is empty and every member of an empty
    // set satisfies any rule. Written that way the gate prints OK over a file it has not read.
    why: "B6's scan half, and the invariant's own \"enforced by the type system alone\" claim is withdrawn in its text, so this is what stands in its place: `options` is the function parameter and stays in scope for the whole of `multitenancyAiRoutes`, and the `as any` the router's typings require is exactly the construct that makes `(group as any).use(options.middleware)` compile. RULE 1 READS THE SINK RATHER THAN THE SOURCE, inverted from the invariant's wording for the reason above: every `.use(` call in `boot/routes.ts` must be handed an identifier that a gate's destructuring bound to `chain`, and the allowed set is DERIVED from those destructurings rather than listed, so renaming the local is free (it is one of B6's own null mutants) and handing the sink a re-widened value, a locally assembled array or nothing at all is red. RULE 2 refuses a read of `middleware` or `handoffMiddleware` anywhere but inside a gate's argument list, off the AST rather than the text, because this file legitimately discusses `options.middleware` in two comments and a text rule would need an exemption, which is a door. RULE 3 IS THE ANTI-INERT ARM AND IT IS A RULE: both gates called, both chains bound, at least two sinks, because the two chains are the guarded group and the anonymous handoff. Without it a renamed gate or a moved mount makes rule 1 vacuous and silent, which is the failure mode this script was written around rather than one it inherited. WATCHED RED AGAINST THE REAL FILE, not only the fixture: restoring `;(group as any).use(options.middleware)` at `boot/routes.ts` turned rules 1 and 2 red together, both naming line 245, and the inverse edit restored it. WHAT IT CANNOT DO, in those words: one file deep, so a chain assembled inside a helper module is outside its jurisdiction; member expressions rather than value tracking, so a destructured alias of `options` taken before the gate call is a spelling it does not see; and the router's own handling of a falsy entry stays unverified, deliberately, the parse being designed not to depend on it. 16 self-test cases, four of them the null mutants B6 names and five of them rule 3's arms, with the real module judged last",
  },
  {
    file: 'check-ai-normalized-fragment-mint.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 04-carrier.md, C3 (D2-I5)",
    // THE DEFECT WAS A TRUSTED ANNOTATION, which is worth stating because no scan would have
    // found it. `StreamFragment.stopReason` is typed `AiStopDisposition` and a HOST provider
    // fills it in, so the compiler believes a declaration nothing verifies; the spine then
    // indexed `ABORT_REASON_BY_STOP`, an object literal, with whatever arrived. A word outside
    // the union answered `undefined` and the frame read as a CLEAN END, so the chat controller
    // wrote `outcome: 'completed', reason: null` for a request the model had refused, and
    // `'constructor'` answered with a function. Ten lines from that index `classifyStopReason`
    // already took the hostile-key posture with a `Map`, on wire text from the same providers.
    //
    // RULE 2 IS THE ONE THE TYPES CANNOT HAVE. `#onStopFragment` takes a `NormalizedFragment`, so
    // the one site that uses a disposition as a key is unreachable without the adoption; what no
    // type says is whether the adoption still CHECKS. A mint that stopped calling
    // `isStopDisposition` satisfies every type and every call site, and three behavioural cases
    // would be the only thing left to notice.
    //
    // AND RULE 2 ALSO HOLDS A FUNCTION THAT HAD NO PRODUCTION CALLER AT ALL. `sanitizeStopReason`
    // was exported from the module that declares it and called only inside it: the two shipped
    // SSE parsers bound their own word, and every provider those two do not cover, which is any
    // host contract implementation, did not. So the vendor's raw text reached guard metadata
    // unbounded and unstripped, which is location `:850` and is an R4 the invariant repairs by
    // giving the function the seam it was written for.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit.
    why: "C3's scannable half, three rules over `packages/ai/src` and `packages/ai/tests` with comments AND string literals blanked. RULE 1 holds `as NormalizedFragment` at exactly ONE cast, inside `adoptFragment`, and bans the brand symbol elsewhere, in both directions: zero casts means nothing is adopted and the brand is a label, two means a second route to an adopted fragment and the trusted annotation is back. RULE 2 reads the mint's BODY for all three host-supplied fields, the membership predicate, the stop word's strip and the model version's bound, each of which a type would let go silently. RULE 3 holds that `#pump` adopts exactly once at the top of its loop and binds the provider's object as `raw`: zero adoptions typechecks everywhere except the stop-frame call, two would re-strip an already-stripped word, and a loop that calls the raw fragment `fragment` invites the next reader to use it where the brand only refuses the one call site that takes the branded type. `ABORT_REASON_BY_STOP` is kept exactly as it was and is deliberately NOT a subject here: it is an exhaustive `Record<AiStopDisposition, ...>`, so what a disposition MEANS is still the compiler's, and only the adoption of the word is new. WHAT IT CANNOT DO: it reads text over one module, and it says nothing about whether `sanitizeStopReason` strips the right characters, which is held by a behavioural case asserting the guard metadata value against `[a-z0-9_-]`. 14 self-test cases, one pinning that a cast inside a string literal is not a cast",
  },
  {
    file: 'check-ai-pump-single-exit.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 04-carrier.md, C6 (D2-I7)",
    // MOST OF C6 IS THE COMPILER'S: `reason` is a getter over `#reason`, so all eight shipped
    // assignments stop compiling and `tsc` is what named every site. What no type can say is
    // WHERE a method is called from, and `noteReason` records without cancelling: right for the
    // three sites outside the pump, wrong inside it, where `break` stops CONSUMING a `for await`
    // and an HTTP stream nobody is consuming is an HTTP stream still arriving.
    //
    // THE MUTANT IS CAUGHT TWICE AND C6 ASKS FOR THAT. Restoring `noteReason` at the
    // rejected-fragment exit turns rules 1 and 2 red together AND reddens the behavioural case.
    // Worth having both, because that spec's FIRST version was INERT: it recorded the producer's
    // signal after a loop a breaking pump never reaches and fell back with `??` onto a value that
    // was true either way, so the plant SURVIVED it. The observation is in the generator's
    // `finally` now, which both exits reach, and the fallback is gone. A guard that is red in one
    // line is what makes that class of mistake cheap to find.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit.
    why: "C6's scannable half, three rules over `#pump`'s body and the two mutators. RULE 1 is the invariant: no `noteReason(` inside `#pump`, because recording a reason there without aborting `run.budget` leaves the provider call running, and the output gate had already refused those bytes as a leak while the provider went on sending them, metered, to a socket that would never see them. RULE 2 is anti-inert and it is a rule rather than a remark, because rule 1 only FORBIDS: a pump that records nothing at all satisfies it and is a stream that ends with no reason and reads as a clean answer, so the four shipped exits are counted and both mutators are required to exist (with only `noteReason` nothing cancels; with only `endPump` the three sites outside the pump would fire a signal at a call that has already ended). RULE 3 holds the thing that makes `endPump` worth having, `this.budget.abort()`, since `run.budget` is the controller composed into the signal the producer is iterating and without that line the mutator is `noteReason` with a longer name; and it holds `reason` as a GETTER, since the getter is what makes the eight shipped assignments stop compiling and without it the split is a convention any line in the class can ignore. WHAT IT CANNOT DO: it reads text over one method, so a helper called from the pump that itself notes a reason is outside its reach. `#onStopFragment` is deliberately not such a case: it calls `endPump`, because a stop frame that aborts IS an exit from the pump, which is a divergence from the analysis's count of four sites outside it and is written where the call is. 11 self-test cases, one pinning that a `noteReason` inside a comment is not a call and one pinning that a pump recording nothing is caught by rule 2 where rule 1 passes it",
  },
  {
    file: 'check-ai-preflight-arms-classify.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 04-carrier.md, C5 (D2-I6)",
    // A CODE IS A DIAGNOSIS, which is why this is a guard and not a style note. The arm it
    // refuses read `catch { return { failed: 'provider_unavailable' } }` around the TENANT
    // breaker's call, and that breaker is sol's, over the tenant's own plane. So a tenant
    // database sick enough to open it was reported as the VENDOR being unavailable: the 503 spike
    // sent an operator to a status page that was green, and there was nothing left to look at. A
    // literal at a catch is a diagnosis nobody made.
    //
    // THE SUBJECT IS ONE METHOD'S BODY AND THAT IS THE RULE'S REACH, not a shortcut.
    // `{ failed: <literal> }` is the shape of the pre-flight result union, `#runStream` spells
    // `outcome: 'failed_preflight'` with a relayed value a few lines down, and every controller
    // has its own refusal literals. A rule over the file or the package would need an exemption
    // list, which is a door; one method needs none.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: putting the bare
    // literal back turns rule 1 red naming the operand.
    why: "C5's scannable half, three rules over `#preflight`'s body alone with comments stripped. RULE 1 refuses any `failed:` verdict whose operand is a bare string literal, which is the shipped defect: the tenant breaker arm answered `provider_unavailable`, conflating a sick tenant plane with a sick vendor, and the two have the same remedy for a client and different ones for an operator. RULE 2 is anti-inert and it is a rule rather than a remark, because rule 1 is satisfied by a body that refuses NOTHING: the shipped gate refuses at least three ways (the provider circuit, the tenant breaker, the two reservations), so the count is what stops the guard passing over a gate somebody disarmed. RULE 3 resolves every classifier a verdict names to a `function <name>(error: unknown): StreamPreflightError {` in the same module and requires the error to be handed over, because the return type is what stops a code being invented at the refusal and the parameter is what lets two situations of one dependency be told apart; the circuit arm's inline ternary over the error is deliberately NOT judged as a missing classifier, since it is a classifier spelled in place. WHAT IT CANNOT DO, in its own header: it reads text, so a classifier whose body answers one code for every input satisfies every rule here and decides nothing, which is why the behavioural half is two cases in `resilience_stream_extension.spec.ts` driving the two arms a breaker can actually be in. 11 self-test cases, one of them pinning that a literal inside a comment is not a verdict and one pinning that a pre-flight refusing nothing is caught by rule 2 where rule 1 passes it",
  },
  {
    file: 'check-ai-round-admission-mint.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 04-carrier.md, C2 (D2-I2)",
    // MOST OF C2 IS THE COMPILER'S AND THIS ROW DOES NOT CLAIM OTHERWISE. `deps.usage.calls += 1`
    // above the gate fails three ways at once: the type is gone, the property is a getter with no
    // setter, and `record` demands a token that does not exist until the gate has returned. A
    // structurally identical literal is not assignable to a class with `#` fields either.
    //
    // WHAT THE COMPILER CANNOT SEE IS WHETHER THE GATE IS STILL A GATE, which is rule 2 and is the
    // reason this file exists. An `admitRound` that stopped consulting `deps.onBeforeRound` mints
    // a token over nothing: every call site still typechecks, every reader still reads as
    // interlocked, and the denial-of-wallet rail simply stops counting upstream calls. Watched red
    // against the real tree by disarming that condition, and restored by the inverse edit.
    //
    // AND RULE 3 IS A TIE THE ANALYSIS FOLDED AWAY. C2 describes ONE function doing the limiter and
    // the total ceiling; the two sit on opposite sides of the pump, because the limiter has to
    // answer before the provider is dialed and the call count does not exist until the round has
    // streamed, so one function cannot be called at both points. The split buys back more than the
    // fold would have: `admitRoundCalls` takes the token too.
    why: "C2's scannable half, three rules over `packages/ai/src` and `packages/ai/tests` with comments AND string literals blanked. RULE 1 holds the token at exactly ONE cast, inside `admitRound`, and bans the cast and the brand symbol everywhere else: held in both directions, because zero mints means the gate stopped minting and every recording site is dead code while two means there is a second route to a token. RULE 2 reads `admitRound`'s BODY for `deps.onBeforeRound` and for the `round >= 2` condition, and holds the dial's mutator signature: round one is admitted without asking on purpose, since the request-level limit has already run by the time the producer is built, so a body asking for every round costs every chat two limiter round trips and a body asking for none passes the behavioural spec, which is driven by a round-two denial. RULE 3 requires `admitRoundCalls` to take the admission first and is ANTI-INERT in a second direction that is a rule rather than a remark: the total ceiling must be GONE from the run loop, because that was the line that half-applied a round, with every earlier `plan.run()` of the same round already run by the time it threw. WHAT IT CANNOT DO: it reads text, so a gate whose limiter call is one helper away is invisible, and it says nothing about the boot relation on the triple, which is `behavior_ai_config.spec.ts`'s five cases. 14 self-test cases, one pinning that a cast inside a string literal is not a cast and one pinning that a ceiling mentioned outside the run loop is not a finding",
  },
  {
    file: 'check-ai-fragment-chars-mint.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 04-carrier.md, C1 (D2-I1)",
    // RULE 2 EXISTS BECAUSE THE COMPILER CANNOT ASK FOR ITS OWN ANNOTATION, and that is the whole
    // of this row. The two tables are total because they are declared `Record<keyof
    // StreamFragment, CarrierRule>` and `Record<AiReservedSseEvent, ...>`; delete either
    // annotation and the object literal still compiles, still has its keys, and is now total over
    // nothing, so the next field or event added is simply absent and every reader silently stops
    // asking. That is the same hole C8's `ATTRIBUTION_BY_SOURCE` needed the same rule for.
    //
    // THE FIRST VERSION OF RULE 2 WENT RED OVER THE HELPER THE RULE ITSELF FORCED. It counted
    // every function declaring `: FragmentChars`, which caught `addFragmentChars`, the sum the
    // scan's own rule 1 required once it refused `(total + chars) as FragmentChars` at two call
    // sites. A sum of two minted values is closed under the brand and cannot invent a size from a
    // field, so it is not a ruler; what is a ruler is a function taking a FRAGMENT. Pinning the
    // return type rather than the rule is what D4 measured in two of my guards, and this is the
    // third.
    //
    // AND IT WAS RED FOR THE WRONG REASON ONCE: rule 2 matches a multi-line annotation and this
    // working tree is CRLF, so it reported the real table as unannotated. The strip normalises
    // line endings first.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: replacing the output
    // gate's `fragmentPayloadChars(applyPayload(measured))` with `applyPayload(measured).data.length
    // as FragmentChars` turns rule 1 red naming that file.
    why: "C1's scannable half, three rules over `packages/ai/src` and `packages/ai/tests` with comments AND string literals blanked and CRLF normalised. RULE 1 keeps `as FragmentChars`, the brand symbol and the angle-bracket assertion inside the minting module: a cast is the one route past the mint and the brand cannot refuse one, which is the same hole `AdmittedPayload` and `StreamTimeoutMs` have and which a claim of mine about a private field got wrong in D12. RULE 2 holds the mint SOLE as a ruler (one function measuring a `StreamFragment` into a size) and holds both decision tables' `Record<...>` annotations, which is the half no compiler can ask for. RULE 3 is the hostile-key half: `StreamFragment.event` is a `string` a host provider controls, so a raw `ANSWER_PAYLOAD_BY_EVENT[event]` answers for `constructor`, and the index is admitted only inside the minting module and only beside an `isReservedSseEvent` predicate backed by a `Set` built from the vocabulary. That is the posture `classifyStopReason` already takes ten lines from where the sibling invariant D2-I5 found a trusted object-literal lookup on a host-supplied key. WHAT IT DELIBERATELY DOES NOT DO: the `.data.length` ban the first analysis proposed is NOT shipped, and the analysis's own ledger row says why. `data.length` is legitimate on every non-answer path, the spine reads it for the preamble bound, and a text rule over it would need an exemption list, which is a door; what makes the pattern inexpressible where it matters is the TYPE, since a bound whose parameter is `FragmentChars` cannot be fed a length however it is spelled. 16 self-test cases, two of them pinning that a cast inside a string literal and inside a comment are not casts, and one pinning that arithmetic over minted sizes is not a second ruler",
  },
  {
    file: 'check-ai-stream-timeout-mint.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 04-carrier.md, C4 (D2-I4)",
    // RULE 3 IS NOT REDUNDANT WITH THE COMPILER AND THAT IS THE ROW'S REASON. Making
    // `StreamExtensionOptions.timeoutMs` required and branded is what found every call site: `tsc`
    // named two production ones and fifteen spec files. But now that every site PASSES a value,
    // restoring the `?` leaves `tsc` clean everywhere, so the compiler would say nothing at all
    // about the field going optional again and the conditional spread becoming writable. The
    // guard is red the moment the `?` comes back, and red on the spread itself.
    //
    // AND RULE 1 IS LOAD-BEARING FOR A REASON D12 MEASURED IN ONE OF MY OWN CLAIMS. A brand does
    // not survive a cast: `as` asks only for sufficient overlap and a brand on a primitive gives
    // it. I wrote in D12 that a private field makes `{...} as SeamProblem` incompilable and a
    // plant refuted it. So this header does not claim the type closes the class; the scan closes
    // the one spelling, and the string-and-comment strip is there because the mutant corpus writes
    // a forbidden spelling out as TEXT and a guard red over its own proof is the D9-I8 shape.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: replacing the chat
    // controller's `resolveStreamTimeoutMs(ai?.timeoutMs)` with `(ai?.timeoutMs ?? 0) as
    // StreamTimeoutMs` turns rule 1 red naming that file.
    why: "C4's scannable half, three rules over `packages/ai/src` and `packages/ai/tests` with comments AND string literals blanked. RULE 1 keeps `as StreamTimeoutMs`, the brand symbol and the `<StreamTimeoutMs>` assertion inside the minting module, since a cast is the one route back to a deadline of `0` and core's `if (!timeoutMs)` takes the identical untimed path for `0` and `NaN`: that is what requiredness alone could not buy and what the whole brand exists for. RULE 2 is anti-inert in three directions: the mint exists with its declared return type, it is the SOLE function declaring that return (a second producer is the shape that let the config validator and the conformance harness disagree about a version number), and it applies both a `Math.max` floor and a `Math.min` ceiling, because a mint that stopped clamping satisfies rule 1 vacuously while handing back whatever a host wrote. RULE 3 holds the spine's option required, forbids the conditional spread that WAS the defect, and requires the kernel call to forward it, that last arm being the R4 check: a required field the spine never passes on is a deadline resolved, validated, branded and read by nobody. WHAT IT CANNOT DO, in its own header: it reads text, so a deadline assembled through a helper that casts inside the minting module is invisible, which is why that module is one function long; and it says nothing about whether the default is a good number, ten minutes being this package's own figure for \"a leaked connection whatever it is waiting for\" and no scan being able to judge that. 16 self-test cases, two of them pinning that a cast inside a string literal and a cast inside a comment are not casts",
  },
  {
    file: 'check-ai-companion-ending-reachable.mjs',
    state: ACTIVE,
    selfTest: true,
    wave: "the AI bundle's 04-carrier.md, C8 (D2-I3)",
    // RULE 4 IS HERE BECAUSE THE INVARIANT'S COMPILE CLAIM IS FALSE, and that is the row's reason to
    // exist rather than a remark about it. `04-carrier.md` says "a fourth abort source composed at
    // `:153` without a decision is a compile error in `ATTRIBUTION_BY_SOURCE`". Planted on
    // 2026-11-26 against `tsc --noEmit --strict`: a four-element `composeSignals([...])` call beside
    // a three-member `Record` keyed on a separate `as const` array compiles CLEAN, because no type
    // relates the arguments of a call to the keys of a `Record`. Section 7 of that document names
    // this exact class about itself, so the measurement is the discipline working rather than a
    // surprise, and the arity tie is a scan that says it is one.
    //
    // AND RULE 1 CLOSES A HOLE NEITHER THE DOCUMENT NOR THE COMPILER HAS. `CompanionStreamEnding` is
    // an `Extract` over the session vocabulary, and `Extract` of a non-member is `never`: a typo in
    // one arm silently removes an ending from the union and silently removes its row from every
    // total `Record` over it. The defect C8 repairs was an ending nothing could say; a misspelt
    // `Extract` arm is that defect arriving through the repair's own type.
    //
    // WATCHED FAILING AGAINST THE REAL TREE and restored by the inverse edit: putting the shipped
    // `record === null` branch back (the payload metric emitted with the session ending left at the
    // initialiser) turns rule 2 red naming `unreadable` as an ending no branch produces.
    why: "C8's reachability half, four rules over two files. RULE 2 IS THE ONE THE DESIGN NAMED, and it is a scan because the invariant's own honest limit says the direction has no type form: a total `Record` over the vocabulary merely restates the compiler, so \"a declared ending no branch can produce\" is this or it is nothing. A production site is an `observe('x')` call, a value row of `ATTRIBUTION_BY_SOURCE`, or the attribution fallback's bare `return`; the KEYS of `EMISSION_BY_ENDING` are deliberately not sites, because the compiler keys that table on the whole union and counting its keys would make every ending reachable by construction, which is the restatement this rule exists instead of. RULE 1 holds every `Extract` arm against `AI_COMPANION_SESSION_OUTCOMES` as `constants.ts` spells it, plus a floor of four arms so a narrowed type is red rather than cheap. RULE 3 is the sole-mutator half: `state.observed` is assigned exactly once and the assignment is `observe`'s body, held in both directions, because the field is a property of a local object literal and so has no privacy to borrow, and a branch writing it directly is the pre-fix shape under a new name with the ending decided where the branch happened to be. RULE 4 ties the arity of the `composeSignals([...])` call to `AI_COMPANION_ABORT_SOURCES` in both directions and requires the table's `Record<AiCompanionAbortSource, CompanionStreamEnding>` annotation, since a bare object literal is a map that happens to have three keys. WHAT IT CANNOT DO, in its own header: it reads text, so an ending produced by a computed string is invisible to rule 2 and a table built by `Object.fromEntries` is invisible to rule 4, both refused by this file being the one place the three tables live rather than by a rule; and none of it makes a single MAPPING correct, since a resolver sending a revocation to `expired` passes every rule, which is the invariant's first honest limit and the four specs' job. 19 self-test cases, two of them the null mutants C8 names (an ending in a comment, and the sources reordered with the table kept total)",
  },
  {
    file: 'generate-ai-config-keys.mjs',
    state: TOOL,
    why: "B3 (D10-I3)'s generator: it reads `define_config.ts` with the TypeScript compiler API and emits `packages/ai/src/config/config_keys.generated.ts`, the accepted-key list of every config block with heritage resolved TRANSITIVELY. It is a tool and not a guard because this register's runner spawns a row with no arguments, which for a generator is the write path; `check-ai-config-bounds.mjs` rule 1 imports its pure renderer and diffs. The one thing it exists to get right is the thing the shipped AST technique got wrong: `AIEmbeddingConfig extends AIProviderConfig`, so a reader that stops at `node.members` omits `apiKey`, which is REQUIRED, and a walk against that list refuses every valid embedding config while a guard diffing a parse against itself reads green. It REFUSES rather than guessing on a reachable type it cannot resolve inside this package, which is how four positions spelled through `Readonly<Record<...>>` were found, and it records an open key domain as `kind: 'open'` with the declaration that made it open, so a parse that matched nothing stays distinguishable from a domain that is legitimately the host's",
  },
  ...carried(11, 'travels with @adonisjs-lasagna/crypto, carried in wave 11', [
    'check-crypto-invariant-1.mjs',
    'check-crypto-invariant-2.mjs',
    'check-crypto-invariant-3.mjs',
    'check-crypto-invariant-4.mjs',
    'check-crypto-invariant-5.mjs',
    'check-crypto-invariant-6.mjs',
    'check-crypto-invariant-7.mjs',
    'check-crypto-invariant-8.mjs',
    'check-crypto-invariant-9.mjs',
    'check-crypto-invariant-10.mjs',
    'check-crypto-invariant-11.mjs',
  ]),
  ...carried(11, 'travels with @adonisjs-lasagna/billing, carried in wave 11', [
    'check-billing-provider-neutral.mjs',
    'check-billing-driver-name-canonical.mjs',
  ]),
]
