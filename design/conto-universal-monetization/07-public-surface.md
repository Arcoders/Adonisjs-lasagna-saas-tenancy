# 07 The public surface: loading only what you use, and sugar that cannot move money

> **Source:** P1 §5d L801–806 · P1 §5d.1 L807–840 · P1 §5d.2 L841–871

A satellite that does everything in this bundle can end up being one enormous thing you have to swallow whole.
This is the mechanism that stops it being that, and it is what separates a library people use from one they
tolerate.

It lands in **wave 0**, and the ordering is not cosmetic: an import closure declared **after** the code exists
is a closure written around whatever already got imported, which is no gate at all.

---

## 1. Loading only what you use, and being able to prove it

**This is the most important point of this section, and today the package does not come close:** billing
publishes **three** subpaths (`.`, `./provider`, `./commands`) while the AI satellite publishes six. With a
single barrel, a pure-SaaS host that sells nothing in a marketplace ends up **loading and evaluating** the
marketplace engine, escrow, the payout ledger and KYC state. And `businessModel` does not fix it: it decides
what gets **bound** in the container, which is runtime, while the module graph resolves at **import** time. A
static `import` from `index.ts` has already paid for everything.

Three pieces, and the third is what stops it bending:

1. **Capability subpaths**, declared in `exports` **and** `typesVersions`: `/ledger`, `/pricing`,
   `/documents`, `/marketplace`, `/payment-methods`, `/usage`, `/testing`, on top of today's three. Each is a
   barrel that reaches only its own. Declaring one and forgetting the other is the classic error of this repo,
   because TypeScript resolves the `.d.ts` separately — today billing has 3 exports and 2 `typesVersions`
   entries, so it is already half-wrong.
2. **Mounting is lazy.** The provider imports the marketplace engine with `import()` **inside** `bind`, only if
   `businessModel` declares it, and keeps the memoised promise so `shutdown` can await it. This is the pattern
   the AI satellite already uses to avoid paying the latency on the first request.
3. **The import closure is data, and a gate compares it against the real graph.** A
   `Record<PublicEntry, readonly string[]>` is declared, and `check-conto-import-closure.mjs` walks the static
   `import`s from each entry and fails if a module outside its closure appears. It is static, so it is cheap
   and runs on every `npm run check`, and **it reports how many modules it walked**, because a gate that
   cannot say how much it looked at cannot say it looked.

And because static analysis cannot see an `import()` that in practice always executes, on top of that goes
**one spec per entry** that imports it in a child process under a resolution hook **recording every resolved
specifier**, and asserts the set contains nothing it should not. The precedent is in-house:
`behavior_barrel_hermetic.spec.ts` in core exists because the `/testing` barrel became unimportable the day
someone added a top-level import that did `app.booted(...)`. Same idea here, applied to weight instead of
hermeticity.

One consequence to accept: if the marketplace needs a dependency a pure-SaaS host does not want to install, it
goes as an **optional peer**, and declaring it without installing it **aborts boot saying what is missing**.
It never silently degrades to "that part does not work".

## 2. The sugar, and the line it does not cross

The house already speaks the idiom and it does not need inventing. `defineWarmPool`
([config.ts:58](packages/core/src/config.ts#L58)) is identity sugar: **it adds nothing at runtime**, it only
anchors the type at the call site so the editor completes and `tsc` catches the shape. Conto gets the same
treatment per block: `defineContoMoney`, `defineContoLedger`, `defineContoPricing`, `defineContoDocuments`,
`defineContoMarketplace`, `defineContoUsage`, plus the vocabulary constructors `defineMovementRecipe`,
`defineRateModel`, `defineDiscountKind`, `definePromotion`, `defineRateCard`, `definePayoutMethod` and
`defineDocumentRenderer`. Each returns its argument and dies in the compiler.

**Postures**, with the rule the AI satellite already validated and which matters more here because this is
money: `defineContoConfig({ posture: 'strict' | 'balanced', … })`, where **any explicit host field always
wins**, and with the field absent the behaviour is exactly today's. A posture **never changes content within a
minor version**: hardening `strict` in a minor would break a host that changed nothing, so a hardening arrives
as a new posture or as an explicit field. `validate_config.ts` runs over the **resolved** object, so a preset
cannot dodge a validation. And a spec pins table by table what each posture switches on, and the reference
publishes it: a preset you cannot read is magic.

**And the line the sugar does not cross, which is what keeps the whole thing in tune.** A fluent façade like
`conto.for(user).subscribe().withCoupon('X').charge()` reads beautifully and hides **which container service
moved the money**, leaves the idempotency key with nowhere to be derived from, and creates a second way of
doing the same thing that eventually diverges from the first. Hard rule: **sugar builds inputs, it never moves
money**. Everything fluent returns a **description** that a container service executes, and money keeps moving
through a named recipe with its derived key. That way the end user writes little and the system keeps one
auditable path.

On the host's model, the mixin already decided in `06-product-parity.md`:
`compose(TenantBaseModel, withConto)`, traced from `withEncryptedFields`, giving `party()`, `walletBalance()`,
`documents()` and `subscribe(…)` as sugar over the services, not as a parallel API.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| A module outside its declared import closure | **closed**, at `npm run check` | a closure written after the fact is not a gate |
| An optional peer declared but not installed | **closed** at boot, naming what is missing | never a silent degrade to "that part is off" |
| A `define*` module importing `LedgerService` | **closed**, by scan (invariant 64) | sugar that can move money is a second auditable path |
| A posture hardened inside a minor version | **forbidden by rule**, pinned by a table-by-table spec | it would break a host that changed nothing |

## What this does not buy you

Subpaths reduce what a host **loads**; they do not reduce what it **installs**. The package on disk is the same
size for everyone. What changes is the module graph evaluated at boot, which is the thing that costs startup
time and memory.

Nor does the import-closure gate see dynamic imports. That is precisely why the per-entry child-process spec
exists alongside it — the static gate and the runtime observation cover different halves, and neither is
sufficient alone.

## Blast radius

Wave 0 and every wave after it. Each new capability adds an entry, and an entry trips three gates at once —
the api-extractor golden, the import closure and the child-process spec — which is why a new public entry is
sized **L** in `14-execution-plan.md` regardless of how little code it contains.

## Honesty bound

The child-process spec records the specifiers actually resolved on **one** import path through the entry. A
module reachable only under a configuration the spec did not set is not observed, so the two mechanisms
together prove "nothing outside the closure on the paths we exercised", not "nothing outside the closure,
ever".

And the weight argument is about evaluation, not about correctness: a pure-SaaS host that *did* load the
marketplace engine would still behave correctly. What it would pay is boot time, memory, and the risk surface
of code it never uses.
