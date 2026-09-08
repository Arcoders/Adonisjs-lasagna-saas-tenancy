# 11 Migration channels by capability, and the stub inventory

> **Source:** P2 §3 `B4` L281–294 · P2 §24 L842–942 · P2 §25 L943–1005

Without this, "installable in any project" is false: the manifest expresses **one** migration directory, so
every host receives all ~30 tables, escrow and payouts included, in a SaaS that sells nothing. And the obvious
shortcut — cloning the manifest per directory, as the fiscal block does — **introduces three silent defects**
that are invisible today only because there are two channels and one of them is mandatory.

---

## 1. `B4` · `requires: ["quotas"]` does not fail today, it **warns** — and that is the problem

Resolution lives in `packages/core/configure.ts:507-519` (package root, **not** under `src/`) and resolves
**only against a closed hardwired list**, `KNOWN_FEATURES`. An unknown `requires` produces a
`logger.warning(… skipping that prerequisite)` **and the satellite publishes anyway**.

Translated: **the day core's batch B lifts `quotas` out of `SATELLITE_BUNDLES`,
`configure --with=…/conto` will publish conto without `tenant_plans` and only say so in a warning.** That is
the failure core's own §2.8 fixes in that same batch. Second detail: conto's own hook **never** resolves
`requires`, it only prints it
([configure_kit.ts:557-564](packages/core/src/sdk/configure_kit.ts#L557-L564)).

Conto changes no code: it **declares the edge** and adds its acceptance criterion — installed on a host
without quotas it produces an actionable message and **never publishes silently without the plans table**.

## 2. The right model is already in core, and it is not the manifest clone

Core has carried six migration capabilities forever, and resolves them like this: **one stub directory**, a
`Record<capability, string[]>` naming which stubs belong to which (`SATELLITE_BUNDLES`, `OPT_IN_BUNDLES`), and
`resolveMigrationStubs(selected)` **deduplicating by stub name, preserving first appearance**
(`packages/core/configure.ts:174-187`). Three properties fall out, and they are exactly the three the
directory clone loses:

| | One directory + named subsets (core) | One directory per channel (the fiscal clone) |
|---|---|---|
| Basename collision between channels | **impossible by construction** | the second is **silently skipped** and its table is never created |
| Ordering between channels | not a problem: each capability names its prerequisites first and the dedup resolves it | decided by the order of the calls in `configure.ts`, and **nothing checks it** |
| The order guard | already validates **one scope per capability**, with the prerequisite prepended | validates one scope per directory, and skips whatever that directory does not create |

**The change to core, small and general:** `SatelliteManifest` gains
`migrationCapabilities?: Record<string, string[]>` and `publishSatellite()` accepts a selection. With no
selection it publishes everything — byte-for-byte today's behaviour, so no existing satellite changes. It is
the satellite-level analogue of what core already does with itself, and it **benefits all eight packages the
core plan is going to extract**, not just conto. It goes in wave 0, alongside the per-tenant fold ask (`B2`),
because they are the same conversation with core.

**The hard rule that makes everything else work: every capability is self-sufficient** — selecting
`marketplace` alone publishes `ledger`'s stubs before its own, so enabling it without having enabled `ledger`
is correct rather than half-done, and a guard can check closure.

**But self-sufficiency is a property of the resolver, not of the arrays.** See §3: each capability declares
only its **own** stubs and its **direct** prerequisites, and the transitive, ordered, deduplicated list is
derived. The alternative — every array carrying its prerequisites' stubs — is the same list written five
times, where adding one stub to `ledger` means editing `usage`, `pricing`, `documents` and `marketplace` too
and forgetting one publishes a capability whose tables do not exist. That is `SR2` with a migration attached.

## 3. The eight capabilities, seven of them with a channel

A capability is declared **once**, in a **total** `Record<ContoCapability, CapabilitySpec>`, and three
consumers read it: the migration publisher, the provider's `bind`, and the import closure. A new capability
without all four entries **does not compile**. It is the direct answer to `businessModel` being an enum that
decides one thing (what gets bound) and leaves the other two ownerless.

```ts
interface CapabilitySpec {
  /** DIRECT prerequisites: the edge set of the graph. The closure is derived, never written. */
  readonly requires: readonly ContoCapability[]
  /** This capability's OWN stubs, in order. NOT the transitive list — see below. */
  readonly migrations: readonly string[]
  readonly engines: readonly EngineId[]    // what gets bound in `bind`
  readonly entry: PublicEntry              // which subpath publishes it, for the import closure
}

/**
 * The one resolver, and the only place an order is decided. Transitive closure
 * over `requires`, topologically sorted, then each capability's own stubs
 * concatenated in that order and deduplicated by basename preserving first
 * appearance — which is exactly what core already does in
 * `resolveMigrationStubs` (`configure.ts:174-187`). A sort that cannot complete
 * throws `capability_graph_cyclic`: a cycle is not resolved by picking an order.
 */
export function resolveCapabilities(selected: readonly ContoCapability[]): {
  readonly set: ReadonlySet<ContoCapability>   // transitively closed
  readonly order: readonly ContoCapability[]   // topological
  readonly stubs: readonly string[]            // deduplicated, prerequisites first
}
```

| Capability | Requires (**edges**, not closure) | Own tables | Own stubs | Public entry |
|---|---|---|---|---|
| `subscriptions` | — | 4 (today's) | 4 | `.` |
| `ledger` | `subscriptions` | 12 | 19 | `/ledger` |
| `commitments` | `ledger` | 3 | 5 | `.` |
| `usage` | `ledger`, `commitments` | 3 | 3 | `/usage` |
| `pricing` | `ledger`, `commitments` | 4 | 4 | `/pricing` |
| `documents` | `ledger`, `pricing` | 5 (+2 per-tenant) | 6 (+2) | `/documents` |
| `wallet` | `ledger` | — (account **types**) | 0 | `/ledger` |
| `marketplace` | `ledger`, `pricing`, `documents` | 4 | 5 | `/marketplace` |

**Two cells moved with the secure rebuild, and both are derived rather than transcribed.** `subscriptions`
goes from 1 own stub to 4 (`0050`, `0051` and `0052` join the rekey) and `ledger` from 14 to 19 (`0045`–`0049`).
`ledger`'s **own tables** cell also goes from 10 to 12, for `billing_outbound_controls` and
`billing_outbound_windows`, which `21-outbound-containment.md` §7 named as a cell the repair round missed. The
per-profile file counts under §6 are computed from this column by `check-traceability.mjs`, so these two
numbers and those four are one fact stated once.

**The `Requires` column is the edge set and nothing more.** The lists are neither minimal nor closed on
purpose — `marketplace` names `ledger` even though `documents` already implies it, and `commitments` does not
name `subscriptions` even though `ledger` implies it. Reading a cell as "the complete set this capability
needs" is wrong in both directions; `resolveCapabilities` is the only thing that answers that question.

### 3.1 · What the graph actually is, and the one shape it is not

It is a **DAG with a fan-out**, not a chain. `subscriptions` is the single root; the graph widens at
`commitments`, where `usage` and `pricing` are **siblings**, and narrows again through `documents` into
`marketplace`.

```
subscriptions ─ ledger ─┬─ wallet                       (engine only: no migration channel)
                       └─ commitments ─┬─ usage
                                       └─ pricing ─ documents ─ marketplace
```

**`pricing` does not require `usage`, and reading the graph as one line is the mistake this section exists to
prevent.** The proof is in this document's own profile table: *SaaS issuing its own invoices* is
`ledger + commitments + pricing + documents` — **without `usage`** — and it is a real profile, because a
company that bills a fixed subscription prices, issues and charges without metering anything. If pricing
required usage, that profile would be unbuildable and the 36-file column would be wrong.

Four properties hold over the declared graph, and every one is checkable rather than asserted:

**Four properties hold over the declared graph, and `check-traceability.mjs` walks all four on every run** —
it reads this document's two tables, so a table edited into incoherence is red before anyone reviews it:

| Property | What the gate does |
|---|---|
| **Acyclic** | the topological sort completes: `subscriptions → ledger → commitments → usage → pricing → documents → marketplace`, with `wallet` a leaf off `ledger` |
| **Single root** | only `subscriptions` has no prerequisite, so no capability can be installed against an empty schema |
| **Every edge is real** | a `requires` naming something that is not a declared capability is red, which is what a total `Record` buys in code and a table does not |
| **Every profile is transitively closed, and its file count equals its closed set** | mirror 7, SaaS 36, SaaS+metering 39, marketplace 44 — each recomputed from the closure and today's 6, never trusted as written |

Its three control fixtures plant a cycle, an unclosed profile and a wrong file count. Run against this
document with `subscriptions.requires` set to `['ledger']`, it reports the cycle, the vanished root **and**
the mirror profile going unclosed — three lines, from one edit.

**And the cycle that is not hypothetical here.** `ledger` owns
`0009_switch_billing_customers_to_view`, which transforms `billing_customers` — a **`subscriptions`** table.
A reader who notices that and writes `subscriptions.requires = ['ledger']` closes the loop
`ledger → subscriptions → ledger`. The total `Record` would not catch it: every entry is present and every
type is right. Only the sort catches it, which is why the sort is the mechanism and the table is the
documentation. Invariant 84, with `check-conto-capability-graph.mjs` and an injected-cycle control fixture.

**And an asymmetry that has to be said out loud:** `wallet` and `credit` are **account types, not tables**.
`wallet` is an engine capability with **no migration channel**, and the total `Record` expresses that with
`migrations: []`, which is better than faking an empty channel. It still sits in the graph — it requires
`ledger`, because an account type without accounts is nothing — and it still declares an entry, because its
engine has to be reachable. So the honest count is **eight capabilities, seven with a channel**, and it has to
be written down or a reader counting channels concludes one is missing.

**This row was absent until the graph was walked mechanically**, which is the whole argument in miniature: the
table exists to show that `Record<ContoCapability, CapabilitySpec>` is **total**, and the table was not. A
total `Record` in code would have refused to compile; a table in markdown simply read as if it were complete.
Finding D10(c).

`businessModel` survives as a **preset** (`'saas'` expands to a set), but what is validated, migrated and
gated is **the set**. The one-way door is kept **per capability**: turning one on is easy; turning it off with
data written refuses boot naming the data that prevents it.

## 4. The eleven traps, each with its proof

None of these is hypothetical: each derives from a concrete line of the publishing machinery.

<!-- count:mig-traps start -->

| # | The trap | What the code does today | How it closes | How it is proven |
|---|---|---|---|---|
| **MIG1** | Two channels publish a stub with the same basename | `isStubPublished` matches on basename and **ignores the channel** (`configure_kit.ts:317-321`), so the second is skipped and its table is never created. It is the defect that per-package namespacing fixed *between packages*, reappearing *between channels* | one directory ⟹ impossible by construction, plus a guard demanding unique basenames per package | guard with a control fixture: two homonymous stubs ⟹ red |
| **MIG2** | A capability references a table the **resolved** set does not create | `check-migration-order` groups `byDir` and its own rule says *"a reference nothing in this scope creates is out of scope … left to the publisher's cross-package ordering"*. **It is already blind today**: the fiscal channel's first stub alters a table created in the other directory, and nobody checks it | **closure per resolved set**: every referenced table is created somewhere in `resolveCapabilities(c).stubs`, or is on an allowlist of genuinely external tables (`tenants`, `tenant_plans`) **with a written reason**. **Over the resolved set and not the own one**, or `0009_switch_billing_customers_to_view` trips it — it alters `billing_customers`, created by `subscriptions`' `0001` — and someone closes the false red by adding `billing_customers` to the external allowlist, where it does not belong: it is a prerequisite's table, not an outsider's | extend `orderProblems` with the closure; `--self-test` with the fiscal case as a positive control **and `0009` as a negative one** |
| **MIG3** | Enabling a capability two years later | `finalizeNewMigrations` re-stamps the batch so a later publication **always** seals after everything already there. Correct — and **with not a single test** | nothing to change: it gets tested, because it is the property the whole design hangs from | integration: publish `ledger`, `migration:run`, publish `marketplace`, `migration:run`, assert the FKs resolve and the timestamps increase |
| **MIG4** | Enabling in the wrong order (`marketplace` without `ledger`) | `migration:run` fails with *relation does not exist*: noisy, but it leaves the host half-done | self-sufficiency makes it impossible (marketplace's array publishes ledger first), **and** `configure` refuses a capability whose prerequisite is neither published nor in the same run | a `configure` spec with the prerequisite absent ⟹ a named refusal, not a warning |
| **MIG5** | The split itself: moving today's stubs into capabilities | safe **only if no basename changes**, because `isStubPublished` matches by basename and the `NNNN_` prefix is **not** part of the identity. A rename makes an existing host **re-create the table** | hard rule: the split **renames no basename**, it only reorders ordinals and distributes names across arrays | an "old host reconfigures" spec: publishes **zero**, skips four |
| **MIG6** | The host edits an already-published stub — it is their file | `migration_drift_check` compares **names** against `adonis_schema` via Lucid's own `MigrationSource`. **Content** drift is seen by nobody | it does not close: it is **declared**. The doctor detects a name that is extra or missing; a hand-edited `CREATE TABLE` is undetectable by design | an honest limit written in the runbook, next to the "the money is wrong" entry |
| **MIG7** | Failure midway through a migration | Lucid wraps **each migration in its own transaction**, so a collision rolls back cleanly. **Except** when the migration disables transactions — which is exactly what `CREATE INDEX CONCURRENTLY` over a large entries table demands: there a partial failure leaves the object created, unrolled back and **with no ledger row**, and the docblock declares it unsupported | hard rule: **every conto migration setting `disableTransactions = true` is written idempotent** (`IF NOT EXISTS` on each object), with a guard demanding one given the other | guard with a control fixture + a chaos spec that runs it twice and demands convergence |
| **MIG8** | Two simultaneous `migration:run` | Lucid's global advisory lock; `disableLocks` is left `false` on purpose | nothing to change | chaos: two concurrent runs ⟹ one waits, zero duplicated tables |
| **MIG9** | Config declares a capability whose channel was never published, or the reverse | nobody looks | **cross-check at boot**: what config declares against what `adonis_schema` says ran. A mismatch ⟹ a named refusal (`capability_migrations_missing` / `capability_migrations_orphaned`) | a boot spec **in both directions**, plus a `tenant:conto:doctor` check |
| **MIG10** | `perTenantMigrations` is a single string per package | it does not admit a per-tenant channel per capability | `documents` is the **only** capability with a tenant plane, so one directory suffices and `check-satellite-migrations` still applies unchanged. The limit is declared: **a second per-tenant capability would require changing core** | the existing guard already covers parts (a), (b) and (c); the note is added |
| **MIG11** | Rolling back a capability | publishing a channel is **its own batch**, so `migration:rollback` undoes exactly one capability. An emergent property **nobody designed and nobody knows about** | it is documented and tested, with the hard warning: it is safe only **before** that wave's point of no return | integration: publish, migrate, `rollback`, and assert that capability's tables — and only those — disappear |

<!-- count:mig-traps end -->

**And the chaos tier gains its own family**, with the database borrowed and returned per the restoration
contract of `10-testing.md`: a migration interrupted by a connection drop mid-batch; `migration:run` during an
in-flight charge; `tenant:migrate` interrupted at tenant 40 of 100 and resumed; an `adonis_schema` with a row
pointing at a file that no longer exists; and two capabilities enabled by two operators at once.

## 5. What this does not buy, said before someone assumes it

- **It does not make a capability with data reversible.** Disabling `marketplace` with payouts written is not
  a `rollback`: the `down()` refuses, and it should.
- **It does not detect that the host edited a published migration** (`MIG6`).
- **It does not make a non-transactional migration atomic** (`MIG7`): it makes it idempotent, which is a
  different thing.
- **It does not replace `check-migration-order`**: it extends it. If that guard falls, ordering goes back to
  being an assumption.
- **The graph says what a capability needs installed, not what it needs to be *useful*.** `pricing` resolves
  without `usage` and that is correct — a fixed-subscription host prices and issues without metering. But a
  host that meters and never enables `pricing` records usage it cannot charge for. That is a product mistake
  the dependency graph is not entitled to have an opinion about, and the `businessModel` presets are where it
  gets one.

---

## 6. The inventory, by wave

Ordinals are **global to the directory** — which is what `ordinalProblems` demands, and what makes the
filename *be* the dependency order — with the capability each stub belongs to.

<!-- count:migration-stubs start -->

| Wave | Capability | Stubs | # |
|---|---|---|---|
| 0 | — | none: wave 0 is apparatus | 0 |
| 1 | `subscriptions` | `0044_rekey_billing_processed_events_by_provider` · `0050_add_occurred_at_to_billing_processed_events` · `0051_add_seniority_to_billing_subscriptions` · `0052_swap_billing_processed_events_primary_key` — **the four stubs that alter tables which already exist** | 4 |
| 1 | `ledger` | `0007_create_billing_parties_table` · `0008_create_billing_provider_identities_table` · `0009_switch_billing_customers_to_view` · `0010_retire_billing_customers_writes` · `0011_create_billing_accounts_table` · `0012_create_billing_ledger_core_tables` *(transactions + entries + deferred trigger, together)* · `0013_create_billing_ledger_immutability_triggers` *(all four, `TRUNCATE` included)* · `0014_create_billing_account_holds_table` · `0015_create_billing_balance_checkpoints_table` · `0016_create_billing_balance_writer_trigger` *(the `SECURITY DEFINER` trigger **and** the column-level `REVOKE`, together: a writer with the grant still open is not a single writer)* · `0017_create_billing_ledger_reversals_table` · `0018_create_billing_reconciliation_checks_table` · `0019_create_billing_payment_methods_table` · `0020_enable_rls_billing_ledger` · `0045_create_billing_movement_intents_table` · `0046_add_intent_id_to_billing_transactions` · `0047_create_billing_chain_verifications_table` · `0048_create_billing_chain_anchors_table` · `0049_create_billing_outbound_controls` | 19 |
| 2 | `commitments` | `0021_create_billing_commitments_table` · `0022_create_billing_entitlement_grants_table` · `0023_create_billing_cancellation_reasons_table` · `0024_backfill_billing_commitment_anchors` · `0025_create_billing_commitment_immutability_triggers` | 5 |
| 3 | `usage` | `0026_create_billing_usage_ledger_table` · `0027_create_billing_usage_rollups_table` · `0028_create_billing_usage_watermarks_table` | 3 |
| 4 | `pricing` | `0029_create_billing_rate_cards_table` · `0030_create_billing_catalog_items_table` · `0031_create_billing_promotions_tables` *(promotions + codes)* · `0032_create_billing_promotion_counter_trigger` | 4 |
| 5 | `documents` | `0033_create_billing_document_sequences_table` · `0034_create_billing_document_tables` *(document + lines)* · `0035_create_billing_document_promotions_table` · `0036_create_billing_document_artifacts_table` · `0037_create_billing_document_immutability_triggers` · `0038_deprecate_billing_invoice_snapshots` | 6 |
| 5 | `documents` **per-tenant** | `<ts>_create_billing_documents_tenant_table` · `<ts>_create_billing_document_lines_tenant_table` — **packaged**, not published | 2 |
| 6 | `wallet` | none: wallet and credit are **account types** | 0 |
| 7 | `marketplace` | `0039_create_billing_vendors_table` · `0040_create_billing_payouts_table` · `0041_create_billing_escrow_releases_table` · `0042_create_billing_payment_confirmations_table` · `0043_enable_rls_billing_marketplace` | 5 |
| 8 | — | none | 0 |

<!-- count:migration-stubs end -->

**Totals.** 46 new `backoffice` stubs + 2 packaged per-tenant = **48 new files**, on top of today's 6 (the 2
fiscal ones are inherited opt-in, and wave 5 repeals them).

| Host profile | Capabilities | Files in `database/migrations` |
|---|---|---|
| **Mirror** — the provider is the system of record | `subscriptions` | **10** (today's 6 plus the four that alter them) |
| **SaaS issuing its own invoices** | `+ledger +commitments +pricing +documents` | **44** |
| **SaaS with metering** (AI, overage) | `+usage` | **47** |
| **Marketplace** | all | **52** |

**Those four numbers are derived, and the derivation is written down because the last one was not.** Each is
`baseline + Σ(own stubs of the transitive capability closure)` with `baseline = 6`, which is the arithmetic
`check-traceability.mjs` performs from this block; the packaged per-tenant pair is excluded, as it always was,
because it is packaged and not published. Mirror is `6 + 4`; SaaS adds `ledger` 19, `commitments` 5, `pricing`
4 and `documents` 6, so `10 + 34 = 44`; metering adds `usage` 3; marketplace adds its own 5. The eight stubs
the rebuild documents add are `0045`–`0052`, five in `ledger` and three in `subscriptions`, and every profile
above moved because of them. An earlier estimate of these numbers, made by guessing that each of four
capabilities would gain an RLS stub, was wrong in both the count and the capabilities: no rebuild document adds
a per-capability RLS stub, `17-database-trust-model.md` makes the RLS table list a **derived declaration**
rather than a migration, and `21-outbound-containment.md`'s stub carries its own RLS statements inside it.

**Why `subscriptions` stopped being "not one new file", and why the rekey's ordinal is last of its wave.**
`0044` re-keys
`billing_processed_events` from `event_id` to `(provider, event_id)` (finding D9, invariant 79). It is in
`subscriptions` because that is the capability that owns the table, and **a mirror-mode host needs it**: the
current key is already wrong with a single provider, since Paddle maps an absent id to the empty string and
the first such delivery then absorbs every later one. Its ordinal is the highest deliberately — it is the only
stub that alters a **pre-existing** table, so a host upgrading runs all the new construction first and the one
repair to live data last. Ordinal order stays a valid execution order, which is what `ordinalProblems`
actually demands: its only dependency is `0003`.

`0052_swap_billing_processed_events_primary_key` sits above it for a stronger version of the same reason, and
the reason is `20-movement-identity-and-the-outbox.md` §5.3's whole subject: the additive index and the swap of
the key it replaces are **two stubs in two deploys**, never one, with the code that changes arbiter deploying
strictly between them. Splitting them into two stubs is what makes that structural rather than a runbook note,
because two stubs cannot be made to run in one deploy. `0050` and `0051` are ordinary additive alters on the
two shipped tables and carry no such constraint.

**And one thing that is deliberately *not* a stub: `conto_minor`.** `19-exactness-at-the-boundaries.md` §2.2's
domain has to exist before the first unsigned money column, which is in `0012`, and every ordinal below `0012`
was taken. Ordinals are append-only, so the `CREATE DOMAIN` is the first statement of `0012` instead. That is
this section's own granularity rule rather than an exception to it: a domain with no columns is harmless, and
money columns without their domain are unretrofittable once entries exist, so partial application is dangerous
in exactly one direction and the two belong in one file.

**And the uncomfortable fact that only appears once you count, said without decoration: the big jump is
`ledger`, not `marketplace`.** From mirror to SaaS-with-its-own-invoice is **+34 files**; the whole
`marketplace` capability is **+5** on top of that SaaS (`usage` is orthogonal and adds another 3). The rebuild
widened the gap rather than closing it: five of its eight new stubs are `ledger`'s. The
capability partition saves a mirror-mode host a great deal and **comparatively little** between SaaS and
marketplace. That does not invalidate the channels — mirror mode is a real profile and today it is the only
one the package serves — but the partition should not be sold as saving where it does not.

**Why the identity block (`0007`–`0010`) lives in `ledger` and not in `subscriptions`.** Turning
`billing_customers` into a view over `billing_provider_identities` is what resolves `B5`, and only the
marketplace needs **two** identities. Putting it in `subscriptions` would force a mirror-mode host to pay a
three-step migration it never uses; putting it in `marketplace` would leave two shapes of the same table alive
at once and **a runtime branch on a money path**, which is worse than three files. It goes in `ledger`: one
read path, and mirror mode stays **byte for byte as it is today**.

**Three granularity decisions, each with a reason rather than a preference:**

1. **Group where partial application would be dangerous.** `0012` creates transactions, entries and the
   deferred double-entry trigger **in one migration**, because a database with both tables and no trigger
   accepts unbalanced writes. Fine granularity does not buy a rollback that stops existing after the first
   entry.
2. **Separate where partial application is harmless** and the file is easier to review: each independent table
   goes alone.
3. **RLS lands in two milestones, not seven.** A published stub can never be edited — `configure` skips what
   is already published, so every later change is a new file — and one RLS stub per wave would be seven. Two
   ship: `0020` after wave 1 and `0043` after wave 7, explicitly accepting that the intervening waves run
   without RLS over their new tables, with its row in the risk register (`R11`).

**And the consequence of `placement` that only appears once you count:** the document tables **ship twice** —
a `backoffice` stub and a packaged per-tenant migration — because the host chooses where they live. Two files
existing purely so the decision is theirs, and that is the honest price of `B1`.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| A capability whose prerequisite is neither published nor in the same run | **closed**, a named refusal | `MIG4`: a warning leaves the host half-done |
| A cycle in the capability graph | **closed**, at build | `capability_graph_cyclic`. A sort that cannot complete is not resolved by picking an order |
| A `businessModel` preset expanding to a set that is not transitively closed | **closed**, by bidirectional spec | invariant 85: a preset is a shorthand for a closed set, never a second opinion about what a capability needs |
| Config and `adonis_schema` disagreeing about a capability | **closed** at boot, both directions | `MIG9`: `capability_migrations_missing` / `capability_migrations_orphaned` |
| `disableTransactions = true` without an idempotent body | **closed**, by guard | `MIG7`: a partial failure leaves an orphan object with no ledger row |
| A host editing a published stub | **open, and declared** | `MIG6`: content drift is undetectable by design |
| `requires` naming an unknown feature | **warns today** — and that is the defect (`B4`) | closed by core's batch B; conto declares the edge and its acceptance criterion |

## Blast radius

`MIG5` is the one with a catastrophic radius and a trivial cause: renaming a single basename during the split
makes every existing host re-create a table it already has, and `migration:run` dies on `duplicate_table`. It
is risk `R12`, and its whole mitigation is one rule plus one spec.

## Honesty bound

The channel design does not make capabilities reversible, does not detect host edits, and does not make
non-transactional migrations atomic — §5 says so before anyone assumes otherwise.

And `MIG3` is worth restating: re-stamping is the property **the entire design hangs from**, it is correct
today, and it has **no test at all**. This bundle adds one not because the behaviour is suspect but because an
untested property is one refactor away from being a former property.
