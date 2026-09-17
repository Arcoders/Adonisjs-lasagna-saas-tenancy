# Core readiness: the handoff

**Read this file first, in full, before opening anything else in this directory.**

Prepared 2026-09-07 by an inventory pass over `packages/core` and the two finished satellite design
bundles. Nothing here is a plan. The plan is what the next session writes, and section 8 says what
it is being asked for.

---

## 1. Why this exists

Two large rebuild designs are finished and neither has been executed:
`design/ai-rebuild/` (twenty documents, 100 invariants, 183 confirmed defect locations) and
`design/conto-universal-monetization/` with `design/conto-rebuild-handoff/` (twenty-four documents
plus the integration round that closed 25 collisions and 33 defects).

The user's instruction is that **core is fixed and hardened first, so that both designs can then be
executed without touching core at all.** That is a stronger requirement than it sounds. It means
every capability either design will reach for has to exist, be reachable, be correct and be gated
before the first satellite commit, because the alternative is discovering the gap mid-wave and
patching core underneath two rebuilds in flight.

This pass measured what that requires. It did not design it.

## 2. What is in this directory

| File | What it is |
|---|---|
| `HANDOFF.md` | This file. The entry point. |
| `DEMANDS.md` | **68 anchored demands** on core, sorted by blast radius. What core must provide so the two designs execute untouched. |
| `FINDINGS.md` | **124 anchored defects** in core, ranked, independent of what any satellite wants. The bulletproof half. |
| `DUPLICATION.md` | **45 anchored rows** in four sections, and the ordered list of decisions that cannot wait. The document that decides whether this exercise succeeds. |
| `_extract/` | The sixteen raw lens outputs, about 340 KB. Thirteen agent lenses plus three measurements by the parent session. The three ledgers above are built from these; read a lens when a ledger row needs its reasoning. |

The three ledgers were consolidated from `_extract/` by three separate agents, each told to record
disagreements in the row rather than resolve them silently. **Twelve disagreements are indexed in
`DEMANDS.md` and four in `FINDINGS.md`.** Read them; several are the difference between a number
being right and being merely repeated.

## 3. The single most important number

**Of 124 core findings, 75 fall into two families.** R4 is a control that is resolved, validated,
documented and read by nobody. R6 is an absence conflated with a value. Sixty per cent.

The AI corpus found the same two families confirmed in thirteen of thirteen of its subsystems. Core
has them at the same density. **This is not a bug list, it is a habit**, and a session that fixes
124 individual defects without fixing the habit will produce the 125th within a quarter.

That framing should decide the shape of the plan more than any individual row does.

## 4. The eight findings that change what you do first

Ranked by what they cost if left, not by how interesting they are.

**One: the instrument is blind.** Core's api-extractor gate covers **4 of its 20 published entry
points**. `/services`, which holds 207 symbols and is where 37 of the AI package's core imports
resolve, is pinned by nothing. Running the extractor over all twenty found **45 types reachable
through a public signature and exported by no subpath**. And the 49 forgotten-export warnings in the
one golden that does see them are **committed into that golden as expected content**, so the diff
matches and the alarm can never fire. `packages/crypto/src/models/with_encrypted_fields.ts:19`
already hand-copies one of the 45. This is the `QuotaReservation` failure mode, live in a second
satellite, today.

**Two: three security controls are permanently inert.** `pluginScope.run(...)`, the only way to
enter the untrusted-plugin execution scope, has **zero call sites in any `src/`**. It appears in six
test specs and nowhere else. The three production controls that read the scope therefore never arm:
the read-only connection firewall at `tenant_adapter.ts:102`, the sensitive-capability gate at
`capability_registry.ts:125`, and the core-access funnel at `plugin_core_access.ts:22`. The module's
own docblock claims the opposite, and `plugin_permissions.ts` cites that read-only routing as the
reason declared permissions need no enforcement. **The compensating control offered for not
enforcing something is itself the one that never runs.** Verified three ways in
`_extract/core-02b-plugin-scope-verified.md`.

**Three: background work has no tenant lifecycle floor.** `tenancy.run` (`tenancy.ts:62`) is the
entry point for every job, command and scheduler tick, and it opens a pool and reads and writes the
schema of a suspended, failed or soft-deleted tenant **with no check at all**. Core has an
exhaustive, compile-time-pinned lifecycle classifier; three HTTP sites read it. Filed critical. It
is named in **zero** files of both design bundles while the AI package already calls it from three
production background entry points.

**Four: `settle` returns `void`.** One sentence at `quota_service.ts:625` blocks three separate
demands at once: the AI rail's clamp counter, Conto's committed delta, and the reaped-hold case
where core's own `clamped` attribute is a **false positive**, because the Lua's `{-1, 0, 0}` makes
`worst` zero so the flag reads true while `delta` is emitted as the sentinel `-1`. The highest
blast-radius row in `DEMANDS.md`.

**Five: `safeFetch`'s buffered path has no cap, and only one bundle noticed.** `maxBytes` appears in
11 of the AI bundle's 58 files and **0 of Conto's 29**, while the package that becomes Conto is
already **five buffered call sites**, one of them on a user-supplied `--url`. One bundle asking and
the other silently depending is exactly how core grows an AI-scoped `maxBytes` and then a
Conto-flavoured one later. Worse for the AI plan's own premise: `isLoopbackUrl` (`url.ts:387`) is
re-exported from **no** public subpath, so `05-egress.md`'s prescribed fix **does not compile
today**.

**Six: the hash chain is on its third live copy and core's own verdict is the weakest.**
`worm_ledger_writer.ts:278` returns `{ ok: true, checked }` from an unbounded, anchorless
whole-table fold, while its docblock claims the platform has "ONE hash-chain implementation, not a
fork per satellite" and crypto already consumes it. The AI's fork at least accepts a checkpoint
seed. Conto would be the fourth copy, and Conto's declared fallback, importing `wormChecksum` from
`/internal`, **does not compile** because `internal.ts:91-92` re-exports only the class.

**Seven: `readyz` answers 200 with zero checks registered**, and a spec pins that defect
(`behavior_health_service.spec.ts:13-19`) while the doctor closed the identical shape and its own
spec names it as "the false-green shape". One package, one guarantee, two opposite answers, and
closing it requires deleting the spec that certifies it.

**Eight: the backoffice boundary is one hardcoded method name.** The cross-tenant guard matches only
`<Model>.query(`, and **31 live sites** reach backoffice tables through `.find`, `.create` and
`.updateOrCreate`, several keyed on a provider-global id. Conto's money rows are backoffice rows,
and Conto's own risk register states the guard "does cover every table from day one".

## 5. What must be decided before any satellite work starts

`DUPLICATION.md` closes with this argued in full. In short: most of the 124 can be repaired at any
point in the programme, but the **API-shaped** part cannot, because by then two satellites will have
shipped code typed against a shape core did not have. Six decisions have that character, in this
order:

1. **The instrument first.** The entry-coverage gate plus goldens for at least `/services`,
   `/internal`, `/types`, `/safe-fetch` and `/health`. It is the only thing that will notice the
   other five landing, and every fix below moves a surface nothing currently gates.
2. **`settle`'s return value**, together with the reserve, settle and release contract type, the
   `QuotaReservation` parser and the inert-handle semantics. One change answering three demands, and
   the difference between one contract and a fifth copy of it.
3. **`maxBytes` on `SafeFetchOptions` and the fifth `SafeFetchFailureKind` member.** The union is
   published and total `Record`s over it are the compile gate two rails are being written against,
   so a member added later reddens satellite code that has already shipped.
4. **The chain link rule on a stable surface**, with `WormVerifyResult` and `WormLedgerWriterDeps`
   settled in the same change. `WormVerifyResult` is breaking and crypto already consumes the
   writer.
5. **`executeExtension`'s published result and options, including `failOpen`, plus the abort
   reason.** Parameter contravariance makes the AI's narrowed copy permanent for every seam typed
   against it.
6. **The manifest capability-selection field and the audit destination's receipt.** A published
   manifest key and a MAJOR `AUDIT_CONTRACT_VERSION` bump, both far cheaper now than after two
   satellites ship their own.

Plus two **contradictions**, which must be decided in the same sitting because a contradiction
deferred means one side lands first and wins by default: whether `NON_SURFACE_CONTRACT_VERSIONS` is
derived or hand-listed, where the two designs hold opposite readings of one file; and `getLimit`'s
`Infinity` fold, because both satellites are about to mint new quota names against a rail where an
unknown name means unlimited, silently, on both the counter and the hold path.

## 5b. A third plan for core already exists, this pass did not read it, and it contradicts section 5

**Read `design/_inputs/el-core-tienes-estas-playful-nest.md` before acting on anything above.** The copy
in the tree is the citable one since 2026-09-17; this section used to name it at
`~/.claude/plans/`, outside the repository, where no gate could resolve it and a rename was invisible.
44 KB, written 2026-08-16, never executed. This inventory did not know about it, which is a hole in
this handoff and is recorded here rather than quietly repaired, because it is the same failure the
two satellite bundles are made of: a piece reviewed as correct in isolation.

It is verified unexecuted. Core still declares all five hard dependencies today
(`@opentelemetry/api`, `bentocache`, `bullmq`, `luxon`, `opossum`) and the embedded services are
still in `packages/core/src/services`.

What it proposes: strip core to `dependencies: {}` behind its own contracts, and **extract eight
satellites out of core**: quotas, metrics, webhooks, branding, feature flags, impersonation, audit
and compliance. Six waves, with an inventory, an extraction recipe of thirteen boxes per package,
and coverage floors from day one.

**Two of the eight are the subject of section 5.** Quotas is roughly 1,200 lines,
`quota_service.ts` plus `services/quota/` plus the enforce middleware plus `tenant_plans`. Audit is
another. So decision 2 above, "core publishes the reserve, settle and release contract", and
decision 4, "the chain link rule on a stable core surface", are both answers to a question that plan
re-asks: **does that contract belong to core at all, or to a satellite that both AI and Conto then
depend on?** Those are different worlds and only one can be built. Note that the plan's own section
2.7 already carries a correction on exactly this seam, deciding that `WormLedgerWriter` **stays in
core**, which is compatible with decision 4 and is worth reading before rewriting it.

**And it independently corroborates the biggest finding here.** Its section 1.5, three weeks before
this pass, names D4: the public surface gate is opt-in and does not cover `/services`. Its wave 1 is
closing it. Two passes, three weeks apart, with no shared input, both concluded that the instrument
has to be fixed first. That is the strongest evidence in this handoff for the ordering in section 5,
and it arrived by accident.

Three things follow for the next session. The plan and this inventory must be **reconciled before
either is executed**, not merged afterwards. The reconciliation is a design question the user owns,
because "harden core so the satellites need not touch it" and "extract half of core into satellites"
are answers to different questions about what core is. And whichever way it goes, the eight
extraction candidates should be checked against `FINDINGS.md`: a defect in a service that is about to
leave core is a different priority from one in a service that stays.

## 6. Three premises in the existing designs are dead, and one of them was mine

The AI bundle is a third draft that survived an adversarial review, and it is still wrong in places
that matter. Do not carry these forward:

- **"The AI package could not name `QuotaReservation`."** False. It is exported from
  `services/index.ts:67` and `packages/ai` **already imports it type-only in five files**. The
  hand-rolled validator exists because a TypeScript interface emits no runtime validator, and
  because importing a value from `/services` top-level-awaits `app.booted`. The forgotten-export
  class is real and worth closing; it is not what caused that critical.
- **"The `aiTokens` rail has no clamp counter."** Core emits `OBS_ATTR.clamped`. The signal exists,
  is read by nothing but its own spec, **and is wrong on a reaped hold**. The fix is not to add a
  counter in a satellite.
- **"Unbudgeted is a posture boot accepts with severity `info`."** Not a core property. Core emits
  no diagnostic at any severity.

The first two were also, in weaker form, the parent session's own first answers. Both
`_extract/core-01b-*` and `_extract/core-03b-*` carry a correction banner saying where a lens
measured better. **Read the banners before the bodies.**

## 7. The honesty bound

**Nothing was run.** No build, no suite, no `npm run check`, no `npm run gate`. Every status in
every ledger is read from source, from `packages/core/package.json`'s exports map, and from
`packages/core/etc/*.api.md`. One lens ran api-extractor programmatically over all twenty entry
points and one ran `check-isthmus.mjs`; those two numbers are observations and are marked as such.
Everything else is a reading.

Line numbers are from the working tree at `e861abd` plus uncommitted design work, and will drift.

Each lens states its own unverified items and those are carried into the ledgers rather than
dropped. The largest are: bentocache's internals under the idempotency rail, verified for the L2
suppression path and not for the rest; the whole-tree `.reserve(` and `.settle(` site counts, which
are floors that were read rather than totals that were recounted; and whether the plugin scope is
dormant by design because the platform does not yet load untrusted plugins, which decides whether
finding two is a live hole or a trap set for the first plugin.

**No claim in any of these files was verified by planting a mutant and observing.** That is the same
bound the AI bundle carries, and for the same reason: it makes the mechanism half a set of
hypotheses with file and line numbers attached.

## 8. What the next session is asked for

Not a fix list. A design bundle for core in the shape `design/ai-rebuild/` proved out, because that
shape survived an adversarial review and this one will face the same:

- A **foundation** carrying the discipline, the forcing-construct catalogue for core specifically
  (core's own `tsconfig` and eslint config, which differ from the AI package's assumptions), and the
  baseline of what already ships.
- A **diagnosis** naming the root families, with the census. The R4 and R6 tally in `FINDINGS.md` is
  the starting point and 60 per cent is the number to explain.
- **Topic documents per surface**, each with invariants carrying a mechanism that names its
  construct, why the pattern becomes inexpressible, the fail posture, a mutant and a null mutant, a
  guard, and additive-or-breaking.
- An **execution order**, because several of these are ordered against each other and at least one
  is irreversible in the wrong sequence.
- **Generated, gated ledgers.** The AI bundle's three generators are the working precedent, and the
  crosswalk gate there exists because a coverage table that maps a location to a document *name*
  never notices that the document lost the invariant.

Two things to settle with the user before writing: whether the 45 unnameable exports are fixed in
one pass or grandfathered into an allowlist that only shrinks; and whether core's work is one
programme or is split so that the six API-shaped decisions land first as a small, fast bundle while
the remaining 118 findings follow.

## 9. Operating notes, all paid for

- **Check the disk before concluding an agent produced nothing.** Session limits killed three fleets
  in the sibling AI work. One reported 18 failures out of 19 agents and had written six complete
  documents to disk. Every lens in this pass was told to write first and return a summary second.
- **`grep -c` returns a count even for a file grep calls binary.** A single control byte makes grep
  print `Binary file X matches` and no lines while `grep -c` still answers, so a whole verification
  pass can read green over a file it never opened. That happened in the AI bundle and cost a
  round-trip here.
- **Byte-level edits go in a script file, never in `node -e` inside shell quotes.** The shell's
  backslash collapsing turned one such fix into the exact defect it was fixing.
- `npm run gate -- core` is the per-change gate. The whole-repo answer is
  `npm run build:all && npm run typecheck` and it takes upwards of ten minutes.
- Nothing in `design/` is committed. It is all untracked, including this directory.
