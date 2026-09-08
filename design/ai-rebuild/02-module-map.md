# 02 The module map: rails, not layers

This document settles the first of the three open questions the handoff left: **does the folder
restructure land as its own move before the rebuild, or inside it?**

The answer is **before**, as four pure-rename commits, and the argument turns out not to be about
taste. Two of the three objections to moving first do not survive measurement, and the positive case
is that twelve of the sixteen root-cause clusters span more than one current directory, so a rebuild
landed first is reviewed in the vocabulary that hid the bugs.

## 1. What already ships

`packages/ai/src` holds 165 files and about 49,000 lines. The current shape:

| Files | Directory |
|---|---|
| 50 | `gateway/` |
| 49 | `services/` |
| 9 | `types/` |
| 8 | `compliance/` |
| 7 each | `routes/operations/`, `commands/`, root |
| 6 each | `testing/`, `providers/` |
| 5 | `providers/wire/` |
| 4 | `isthmus/` |
| 3 | `jobs/` |
| 1 each | `utils/`, `sdk/`, `routes/`, `exceptions/` |

Four architectural specs already carry path knowledge and already work:
`ai_route_module_budget.spec.ts` (what `routes.ts` may statically reach at mount time),
`gate_chain_is_the_only_chain.spec.ts`, `ai_invariant_1_vector_placement.spec.ts` and
`ai_invariant_5_append_only_audit.spec.ts`. A `staticModuleGraph(entry, packageRoot)` helper exists
in `tests/helpers/module_graph.ts`; it already skips type-only edges and is already trusted by the
route-budget spec. **The walker does not need to be built.** It needs a table to walk against.

## 2. The gap

The received diagnosis was "`gateway/` and `services/` are core-shaped, not domain-shaped". That is
true and it understates the problem. Measured at `e861abd`:

**`gateway/` is not a layer. It is the default destination.** Five files in it have zero internal
imports: `audit_seam.ts` (376 lines, fan-in 15, imports only `node:crypto`), `host_deadline.ts`
(106 lines, zero imports), `companion_envelope.ts`, `sse_constants.ts`, `extraction_handle.ts`.
Those are leaf primitives. They are in `gateway/` because `gateway/` is where things went.

**The directory graph is bidirectional.** `gateway` imports from `services` 52 times, and `services`
imports from `gateway` 19 times. The 52 are benign, eight controllers reaching stateful singletons.
The 19 are the diagnosis:

- `services/tool_executor.ts` imports **seven** `gateway/` files (`tool_loop`, `tool_gate`,
  `tool_input`, `tool_confirmation`, `stream_extension`, `content_parts`, `audit_seam`). It is not a
  service. It is the tool rail, cut in half by a folder name.
- `services/companion_session.ts` reaches `gateway/companion_envelope.ts`. Companion rail, cut.
- `services/retrieval_service.ts` and `embedding_ingestion_service.ts` reach `gateway/cost_gate.ts`.
  Cost rail, cut.
- Three audit services reach `gateway/audit_seam.ts` while `gateway/audit_sinks.ts` reaches
  `services/ai_audit_writer.ts`. Audit rail, cut **and cyclic**.

Under a rail-shaped cut, 15 of those 19 back-edges become intra-module, 3 resolve to a platform
primitive, and exactly one genuine cross-rail edge survives (the audit anomaly watcher observing the
stream). **The back-edge count is not accidental coupling. It is a measurement of where the folder
boundary cuts through a rail.**

**`services/` is two unrelated things.** Fourteen of its 49 files are `*_check.ts` pure functions
with no consumer anywhere in `src/`; they are Adonis doctor checks, imported only by the service
provider. A whole diagnostics module is hiding inside `services/`.

**"Providers" means two opposite things one directory apart.** `src/providers/` holds LLM egress
adapters. `packages/ai/providers/ai_provider.ts` is the 1,325-line AdonisJS service provider.

**There are two cycles.** A benign two-file cycle in `compliance/`, and an eight-file strongly
connected component spanning the config spine: `constants`, `define_config`, `config_preset`,
`validate_config`, `extract_schema`, `schema_check`, `types/ai_provider_contract`,
`providers/wire/stop_reason`. That one crosses four current directories, so no folder rule can even
see it today.

**The corroboration that settles it.** The red team could not read this package in its own folder
vocabulary. It partitioned into 14 packs and every one is a rail. And **12 of the 16 clusters span
more than one current directory**, ten of them spanning `gateway` plus something. The audit rail
alone is scattered across six directories in 17 files.

## 3. The proposed structure

Eighteen modules. Each owns a rail or a platform concern, and each carries a boundary rule a guard
can enforce. "Keep it clean" is not a rule; "nothing under `egress/` may import from a rail" is.

### Platform (no domain of their own)

| Module | Owns | May import |
|---|---|---|
| `src/config/` | The config spine and the contract vocabulary it is mutually recursive with: `constants`, `defineAiConfig`, `validate_config`, presets, and all nine seam contract types. | nothing in the package |
| `src/runtime/` | Leaf primitives no rail owns: deadline composition, redis keyspace and seam, resilience seam, SSE frame constants, content-part shaping, contract version, the exception type. | `config/` only |
| `src/guards/` (today `isthmus/`) | The guard registry, guard audit emission, metric counters, the no-silent allowlist. | `config/` only |
| `src/diagnostics/` | The fourteen doctor checks currently mis-filed as services. | `config/`, `runtime/` only; importable only by `boot/` |
| `src/boot/` | Everything that runs once: the Adonis service provider (moved in from `packages/ai/providers/`), the mount gate, `routes.ts`, the public barrel, the command registry. | everything; importable by nothing |

`config/` deliberately **contains** the eight-file cycle rather than pretending to break it. Those
files are one mutually recursive vocabulary, and an intra-module cycle that a guard asserts is
contained is honest, where a cross-directory one that nothing can see is not.

### Rails

| Module | Owns | Boundary rule |
|---|---|---|
| `src/egress/` | Provider adapters, wire codecs, model routing and selection, residency, circuit breaking. | May not import any rail, any controller, or `stream/`. This is a **free guard**: the property already holds and nothing pins it. It is also the rule invariants I9 and I10 both assume without stating. |
| `src/stream/` | The fragment contract, SSE writer, extension service, output windowing, one-shot collapse. | May not import `extraction/`, `tools/`, `chat/`, `companion/` or any controller. Fragments flow outward; the spine must not know its riders. This is precisely the boundary the largest cluster crossed unnoticed. |
| `src/extraction/` | Schema definition and checking, structured output, field predicates, review and reference gates, pagination, derivation trace, output gate and DLP, feedback. | Only `extraction/` may import `extract_schema` / `schema_check` / `structured_output`. |
| `src/tools/` | Gate, input validation, loop, confirmation, executor, action ledger, public tool helpers. | Nothing outside may import `tool_loop`, `tool_gate`, `tool_input` or `tool_confirmation`. **This one rule deletes 7 of the 19 back-edges outright.** |
| `src/cost/` | Cost gate, rate limiting, budget reporting, semantic cache. | Every module doing paid egress imports the cost gate through `cost/`, and no rail constructs a quota handle itself. Extends I10 from "egress is priced" to "pricing has exactly one entry point", which is the shape the critical quota cluster needed. |
| `src/audit/` | The chain end to end: seam, sinks, writer, reader, replicator, anomaly watcher, export, verify and archive commands. | Importable by any rail, imports no rail. One declared exception, recorded with a written reason: the anomaly watcher observing `stream/`. Today this rail spans six directories and is cyclic with `gateway`. |
| `src/compliance/` | Policy evaluation, capabilities, attestation, posture, profile digest, generated controls, the compliance service, the erasure command. | No rail imports its internals other than the policy engine barrel; it imports no controller. |
| `src/companion/` | The anonymous surface: controller, envelope, stream runner, token, session store, bus, limiter. | Nothing outside may import `companion_token` or `companion_session`; it may not import `chat/` or `tools/`. The anonymous rail is the one whose principal is absent by design, so a rule keeping it away from authenticated rails is the structural form of the bucket-key defect. |
| `src/async/` | Idempotency, task requirements, batch and ingestion offload, the queue, job entry points. | Imports no rail and no controller. |
| `src/retrieval/` | Vector store, retrieval service, embedding ingestion and binding, context building, source framing, embed and retrieve controllers. | Only `retrieval/` may import `vector_store_service`. I1 pins that file by path literal today; a membership rule generalizes it to the rail without weakening it. |
| `src/images/` | The vision gate and preparation. | Imports no rail. |
| `src/access/` | Access gate, gate chain, injection gate, tenant liveness. | Imports no rail, and every controller reaches its gates through `gate_chain`. This is the existing `gate_chain_is_the_only_chain` rule re-expressed as a module edge instead of four path literals, so controller number nine is covered on the day it is written. |
| `src/chat/` | The chat controller and conversation memory. | **Nothing may import `chat/`.** It is a terminal consumer with the widest fan-out in the package, and the rule that stops another rail borrowing chat logic is the rule that stops that fan-out becoming bidirectional the way `gateway` and `services` did. |

## 4. The mechanism

One manifest, not eighteen rules.

`src/module_graph.ts` exports a frozen `AI_MODULE_GRAPH`: module name to allowed dependency set,
plus a `residualEdges` array whose every entry carries a written reason. That array has exactly one
member today. This is the shape `MOUNT_TIME_ROOTS` already uses in the route-budget spec, where
opting out stays possible and doing it by accident does not. It is a named constant, and it is the
single source consumed by every guard below **and** by the ten `check-ai-invariant-*.mjs` scripts
that currently each re-derive membership from their own path prefixes. Three copies means one
implementation.

**One new spec**, `tests/@architecture/boundaries/ai_module_layering.spec.ts`, reusing the existing
`staticModuleGraph` walker. For every source file, its non-type imports must land in its own module,
its module's declared dependency set, or `residualEdges`. That replaces layering pinned nowhere with
one table, rather than adding a spec per module.

**The DAG assertion lives in the same spec.** The module graph must be acyclic, and the surviving
file-level cycle must be wholly inside `config/` and must not gain a member outside it. This is the
guard that would have made today's eight-file, four-directory cycle visible. It converts a cycle
from invisible to contained and declared.

**A barrel rule**, checkable from the same walker: cross-module imports name the target's
`index.ts`, and deep imports across a module boundary are refused. Without it, "only `tools/` may
import `tool_loop`" is unenforceable because every path is reachable.

**An anti-inert counter, mandatory.** Copy the pattern already in the route-budget spec: assert the
walker sees a known-large graph, and feed it a synthetic violating file to prove a forbidden edge is
actually caught. A layering spec whose walker lost its edges is green and vacuous, which is the
absence-outranking-data failure this whole bundle is about.

**Extend, do not duplicate, the four specs that already carry path knowledge.** Re-key the route
budget's classification from `path.startsWith('src/services/')` to membership in the rail set; widen
the gate-chain rule from four controller literals to "every file in a rail module that handles a
request"; re-key the vector-placement literal to `retrieval/`; move the append-only sinks constant
to `audit/`.

**Two collisions get their own guards.** No directory named `providers` may exist outside
`egress/`, so the LLM-vendor sense of the word cannot be re-overloaded by the Adonis sense. And
every file in `diagnostics/` must be imported by `boot/` and by nothing else, because the fourteen
checks have zero consumers in `src/` today and nothing would notice a fifteenth that was written and
never wired.

## 5. Sequencing: move first, in four commits

**The rebase objection is factually empty.** `git rev-list --left-right --count origin/master...HEAD`
returns `0 672`. HEAD is 672 commits ahead of `origin/master` and **zero behind** (113 ahead of this
branch's own upstream). The unpushed commits are ancestors of HEAD, not a parallel line, so a rename
commit on top of HEAD rebases against nothing. The three divergent branches are from June 2026,
predate the AI satellite, and each touches zero files under `packages/ai`. The tracked tree is
clean. This objection should be struck rather than weighed.

**The unreviewable-diff objection is real, and it is an argument for moving first.** It is answered
by a mechanism rather than a promise: `scripts/check-rename-only.mjs`, run over the move commits,
asserting that `git diff -M --diff-filter=R` accounts for every touched source file and that every
non-rename changed line matches an import-specifier pattern. A reviewer then does not read 165
moves. A machine proves no logic changed, and review is spent on the manifest, which is one table.
**Nothing equivalent can be written for a move fused into the rebuild**, where a moved line and a
rewritten line are indistinguishable by construction.

**The positive argument is decisive.** Twelve of the sixteen clusters span more than one current
directory. Land the rebuild first and each of those twelve fixes is reviewed in a folder pair with
19 back-edges and an invisible cycle. The largest cluster is a contract change whose consequences
the red team itself enumerated "one per rail"; it lands in five named modules with a declared edge
each after the move, and in `gateway/` plus `types/` before it.

**The third option, moving only what each wave touches, is the most expensive and is rejected.** It
fails on its own premise, because that largest cluster is a single wave and it touches five rails.
In `19-execution.md`'s numbering wave 1 is this move, wave 2 is the wire, and wave 3 is the carrier,
where the fragment cluster lands, so the option is already being asked to move five rails at once
three waves in.
Its costs are concrete: the tree carries two vocabularies for the length of the rebuild, so every
path-keyed guard must accept both prefixes, and a guard that accepts the old prefix as a fallback
cannot fail closed on a file left behind; files move twice, so `git log --follow` breaks repeatedly
during exactly the months archaeology matters most; and the boundary is re-litigated sixteen times
by whoever is mid-fix, which is how `gateway/` became a 50-file bucket in the first place.

**Four commits, each independently green under `npm run gate -- ai` and each bisectable:**

1. `runtime/` and `guards/`. Leaf primitives, smallest blast radius, proves the rename verifier.
2. `config/`. Absorbs the eight-file cycle; highest fan-in change.
3. `egress/`. Where the free guard becomes enforceable and the two-meanings-of-providers collision
   is resolved.
4. The rails.

The layering spec goes green only after commit 4, so it lands as commit 5 with the manifest.

**The cost, stated plainly and not minimised:** 165 file moves, 943 hardcoded `src/<dir>/` literals
across 238 test files, ten repo-level invariant scripts, the seven api-extractor configs, and the
service-provider relocation. Docs cost nothing (`grep -r 'packages/ai/src/' docs` returns 0). That
work is mechanical and one-time, and it is strictly smaller done first, because the rebuild will
otherwise author new specs against the old paths and pay for the same 943 literals twice.

## 6. Acceptance

- `check-rename-only.mjs` green over each of the four move commits.
- `ai_module_layering.spec.ts` green after commit 5, including its anti-inert counter and its
  synthetic forbidden edge.
- `npm run gate -- ai` green at each of the five commits.
- The four existing path-keyed specs re-keyed to the manifest, with their own assertions unchanged.
- `residualEdges` has exactly one member, with a written reason.

## 7. Honesty bound

The layering spec pins **static** imports. It does not see a dynamic `import()` with a computed
specifier, and it does not stop a rail reaching another rail's behaviour through a container
resolution rather than an import. Container-mediated coupling stays invisible to this mechanism, and
the honest mitigation is that new cross-rail dependencies are container-resolved only through
`boot/`, which the spec can see.

The rename verifier proves no line changed except an import specifier. It does not prove the move
was a good one. That judgement is the manifest's, and the manifest is the artifact review should
spend its time on.

## 8. What the adversarial review changed

Four bundle-wide lenses read this document against the other twenty: one adjudicating collisions
between rails written in parallel, one on cross-reference integrity, one on wave consistency against
`19-execution.md` and `FIXORDER.md`, and one on mechanism honesty. One finding landed here. It was
accepted, and it is recorded rather than smoothed over because it sat inside section 5's
load-bearing sentence.

**Section 5 numbered a wave in a numbering it does not own.** The paragraph rejecting the third
option read "wave one is the fragment cluster and that touches five rails", using "wave one" to mean
the first wave of the rebuild. In `19-execution.md` section 2 wave 1 is this document's own move,
which is the thing the paragraph is arguing for, wave 2 is the wire, and wave 3 is the carrier, the
fragment cluster. The sentence therefore read as a contradiction of the document it argues in
support of, in the one place where the argument is being won.

**Which of the two was wrong was settled before either was touched, and it was this one.**
`19-execution.md` section 2 is the published numbering: at least eleven of the thirteen rails and
`README.md` cite a wave by number against it, several of them naming their own wave in their opening
paragraph (`05-egress.md` wave 2, `16-images.md` wave 4, `15-async-idempotency.md` wave 6,
`09-audit-chain.md` wave 8, `14-companion.md` wave 9, `17-chat-retrieval.md` wave 12), and
`README.md` section 8 makes it the authority on which wave a rail sits in over the rail's own word.
Eleven is a floor and not a census: `04-carrier.md` and `08-cost-quota.md` name no wave today, and
the same reconciliation asks `08-cost-quota.md` to say which wave its clamp counter lands in, so the
count only rises. Renumbering to rescue one clause would have moved a dozen citations. The clause
was renamed instead. It now says wave 3 and says which waves come before it, so the five-rail count
the rejection rests on is unchanged and the number under it is the published one.

**Nothing else in this document moved, and no sibling was edited.** Only two citations outside this
file reach inside it, both in `19-execution.md`: `:87` names section 5 as the place the move's price
is counted, and `:302` names the same cost list as an inventory rather than a schedule, which is why
the mutant-corpus re-anchor that wave 1 now carries was written there rather than added to section
5's price. Section 5 keeps its number, and this section was added ahead of the open decisions rather
than in the middle.

## 9. Open decisions for the user

1. **Whether `boot/` absorbs `packages/ai/providers/ai_provider.ts`** (recommended: yes, it resolves
   the two-meanings-of-providers collision and puts all run-once code in one module) or the file
   stays at package root as the AdonisJS convention suggests.
2. **Whether the move lands before the push of the current 113 commits or after.** Recommended
   after, so the rename is not entangled with a push that still needs `knip:deps`.
3. **Whether `images/` stays its own module** (recommended: yes, it was the subsystem zero red-team
   lenses read, and a module with an inward-only edge is at least a module someone can be assigned)
   or folds into `extraction/`.
