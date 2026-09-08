# 13 The rename to `@adonisjs-lasagna/conto` — item zero

> **Source:** P2 §27 `RN1`–`RN11` L1099–1184

The satellite becomes **`@adonisjs-lasagna/conto`**. It is not cosmetic: it touches 112 files, it breaks the
migration publisher's "already published" detection, and **it has to go before wave 0**, because wave 0 mints
identifiers the doctrine declares immutable.

This is the first thing that happens. Nothing else in this bundle starts until it is done.

---

## 1. `RN4` · The boundary, decided and reasoned so nobody "fixes" it in two years

| Surface | Name | Why |
|---|---|---|
| Package, directory, workspace | **`conto`** | it is the product |
| Host config | **`config.conto`** | it is what the operator sees |
| Commands | **`tenant:conto:*`** | same |
| Exception, types, contracts, guards | **`ContoException`, `E_CONTO`, `ContoErrorCode`, `CONTO_CONTRACT_VERSION`, `guard.conto_*`** | same |
| **Table prefix** | **`billing_*`, unchanged** | in this repo a table prefix describes the **domain**, not the package, and the precedent is exact: `@adonisjs-lasagna/saas-tenancy` owns the `tenant_*` tables. `conto_` would be the only brand-prefixed set in the whole codebase |
| **The 23 values of `ContoErrorCode`** | **unchanged** (`'card_declined'`, `'invalid_signature'`, …) | they are domain vocabulary and **append-only**: renaming them is renumbering. The type name and the field name change (`billingCode` → `contoCode`), the values do not — that is `RN6` |

## 2. `RN1` · What the rename breaks, and the root fix

**The publisher stops recognising what is already published.** `isStubPublished` builds
`^\d+_(?:adonisjs_lasagna_conto__)?<stub>\.ts$`
([configure_kit.ts:317-321](packages/core/src/sdk/configure_kit.ts#L317-L321)), and a published file is named
`…_adonisjs_lasagna_billing__create_billing_customers_table.ts`: **it matches neither the new form nor the
legacy no-namespace form**. `configure` republishes everything, Lucid sees new names in `adonis_schema`, runs
them, and `migration:run` **fails with `duplicate_table`**. The benign-collision safety net does not help: it
lives in `tenant_healer`, it is per-tenant, and this path is the host's.

**`RN2` · And `migrationAliases` is not the exit**, even though it is the first thing anyone reaches for. It is
limited to per-tenant by construction — `buildMigrationAliasMap` warns *"declares migrationAliases but no
perTenantMigrations — dropping its aliases (it owns no target to relocate into)"*
([configure_kit.ts:239-248](packages/core/src/sdk/configure_kit.ts#L239-L248)). This is written down so nobody
loses an afternoon to it. It is risk `R16`.

**The fix:** the manifest gains `formerPackageNames: string[]` and `isStubPublished` also accepts the old
slugs — `(?:(?:adonisjs_lasagna_conto|adonisjs_lasagna_billing)__)?`. It is tiny, it is general (a package
designed for ten years gets renamed more than once), and **it is the third ask to core in the same PR**,
alongside the per-tenant fold selection (`B2`) and `migrationCapabilities` (`11-migrations.md`).

**Not blocking, and worth knowing:** the only hosts that exist are the demo app and the `examples/api`
fixture, both disposable. Without the core change the rename is still possible by fixing them by hand. The
change is made anyway because this is the only moment with a real case to test it against.

## 3. `RN3` · Why it is item **zero**

Wave 0 mints the guard registry with **append-only** `guard.conto_*` ids, the api-extractor goldens
(`etc/conto.api.md`), the `CONTO_*_CONTRACT_VERSION` constants, and `design/conto-universal-monetization/`.
Renaming afterwards means renumbering identifiers that doctrine D7 says are never renumbered. So the rename
goes **before wave 0**, not inside it. That is risk `R15`.

**`RN10` · And it does not share a commit with the capability split** (`MIG5`). One changes the slug and the
other distributes basenames across arrays; together, if something goes wrong nobody knows which. Order:
**rename first, with its spec, and the split after.** That is risk `R18`.

## 4. `RN5`, `RN7`, `RN8`, `RN9` · The ten places to touch, and the two that are functional

Of core's 19 references to `@adonisjs-lasagna/billing`, **seventeen are comment tombstones** (*"moved to …"*).
Only two are live code:

- **`RN7`** — `OFFICIAL_SATELLITE_ALIASES` (`packages/core/configure.ts:132-135`), which resolves
  `--with=billing`. It is updated **keeping the `billing` entry** pointing at the new package, so a
  `--with=billing` from old documentation still gives the right message instead of an "unknown".
- The help string at `packages/core/src/commands/commands.json:483`.

And in the package itself: the manifest (`name: 'conto'`, **`aliases: ['conto', 'billing']`**), the two guards
carrying the name (`check-billing-provider-neutral.mjs`, `check-billing-driver-name-canonical.mjs`) plus their
row in `scripts/check.mjs`'s list of 63, the `--workspace` steps in `ci.yml`, the c8 temp directories,
`docs/.vitepress/config.ts`, and `check-positioning.mjs` — which still says *"Stripe billing"*, a correction
the plan already had pending and which happens in the same commit.

**Two edges pointing outward:**

- **`RN5`** — the **nine commands** drag their row in `docs/reference/commands.md`, which is a **CORE** gate
  (`commands_documented.spec.ts` lives in core's suite), so renaming them without the nine rows breaks another
  package's gate. Noisy and immediate, which is the good way to fail. Risk `R17`.
- **`RN9`** — the rental plan pins thirteen packages as tarballs and names `billing` as day one: its §0 and the
  `vendor/*.tgz` naming change, or its `lasagna:verify` gate looks for a tarball that does not exist.

**`RN8` · And one verification that cannot be done without network:** if `@adonisjs-lasagna/billing` was ever
published — `publishConfig.access` is `public` and the version is 0.1.0 — an `npm deprecate` pointing at the
new name is needed. It is checked before wave 0, and it is an open decision in the README until then.

## 5. `RN11` · The spec that proves it, because without it the rename is a hope

A host fixture with six migrations published under `…_adonisjs_lasagna_billing__…`; run the renamed package's
`configure`; assert **`published: 0, skipped: 6`**.

One line of assertion, and it is the difference between knowing it works and believing it does.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| An existing host reconfiguring after the rename | **must publish zero** | `RN1`: republishing means `duplicate_table` on the next `migration:run` |
| `--with=billing` after the rename | **still resolves**, to the new package | `RN7`: an old-documentation invocation gets the right message, not "unknown" |
| Renaming a command without its documentation row | **closed**, by a CORE gate | `RN5`: noisy and immediate |
| A `ContoErrorCode` **value** renamed | **forbidden by doctrine** (D7, append-only) | `RN6`: renaming a value is renumbering |
| Rename and capability split in one commit | **forbidden by rule** | `RN10`: if it breaks, nobody knows which half |

## What this does not buy you

`formerPackageNames` fixes recognition of stubs published under the old slug. It does **not** migrate anything
else a host may have written against the old name: their `config.billing` key, their imports, their own code.
Those are the host's, and the rename ships with a migration note rather than a shim.

And the `aliases: ['conto', 'billing']` entry keeps `--with=billing` working. It does not keep
`@adonisjs-lasagna/billing` resolving as an npm package name; that is `RN8`'s deprecation, and it is unverified.

## Blast radius

112 files, and the dangerous part is concentrated in one behaviour: `isStubPublished`. Every host that has
ever run `configure` is affected, and the failure mode is loud (`duplicate_table`) rather than silent — which
is fortunate, because the silent version of this failure would be a table quietly not created.

The second-widest radius is `RN5`, and it lands in **another package's** test suite. A conto rename that
breaks core's gate is the system working, but only if whoever does it expects it.

## Honesty bound

`RN8` is genuinely unverified: whether the old name reached npm cannot be checked from here. If it did and the
deprecation is skipped, someone installing `@adonisjs-lasagna/billing` in two years gets a working 0.1.0 with
none of this in it and no pointer to where it went.

And the "only two hosts exist" claim that makes this affordable is true **today**. It is the reason the rename
is cheap now and would not be later, which is the strongest argument for it being item zero rather than
something to schedule.
