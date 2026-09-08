# The plugin execution scope is never entered, and three security controls depend on it

Verified independently by the parent session on 2026-09-07, after `core-02-extension-seams.md`
reported it. This file exists because the finding is severe enough that one lens should not be
the only witness, and because it is a form of inert guard the project's catalogue did not have.

## What was verified, three ways

**One: `run` is the only way in.** `packages/core/src/services/plugin_execution_scope.ts:41-43`
defines `run(context, fn)` as a thin wrapper over `als.run(context, fn)` on an
`AsyncLocalStorage`. The module exports exactly three functions at `:63`: `run`, `current` and
`untrustedActive`. Nothing else can populate the store.

**Two: nothing in production calls it.** A search across every `packages/*/src` for
`pluginScope.run` returns **zero hits**. It appears in six test specs and nowhere else:
`behavior_capability_registry.spec.ts`, `security_isthmus_guard_emission_matrix.spec.ts`,
`security_malicious_plugin_fail_closed.spec.ts` and `security_plugin_core_access.spec.ts` among
them.

**Three: three production controls read it.** All of them are in `packages/core/src`:

| Control | Anchor | What it gates |
|---|---|---|
| The read-only connection firewall | `models/adapters/tenant_adapter.ts:102` | `if (readOnly && pluginScope.untrustedActive())` |
| The sensitive-capability consume gate | `services/capability_registry.ts:125` | `if (record.sensitive && pluginScope.untrustedActive())` |
| The core-access funnel | `services/plugin_core_access.ts:22` | reads `pluginScope.current()` |

Since the store is never populated, `als.getStore()` returns `undefined` on every production
call. Therefore `untrustedActive()` returns `false` always, and `current()` returns `undefined`
always. **All three controls are permanently inert in a running application.**

## The docblock is the exact inverse of the behaviour

`plugin_execution_scope.ts:50-57` documents `untrustedActive` as "Fail-closed by construction:
anything core has not explicitly entered as trusted plugin code is treated as core (trusted), and
anything entered as untrusted is contained."

Read that against a tree where nothing is ever entered. The first clause is doing all the work
and the second never fires: **everything is treated as trusted, always.** The sentence is true
about the design and false about the deployment, and there is nothing between the two but the
sentence.

The AI bundle's foundation states this as its tenth discipline rule, that prose is not a control
and any load-bearing claim in a docblock either becomes a type, acquires a named spec, or is
deleted. Here the docblock is the only thing asserting containment.

## The compensating control is the dead one

`core-02-extension-seams.md` reports, and this is the part that turns a bug into a hole, that
`plugin_permissions.ts` names the read-only routing as the reason declared permissions need no
enforcement. So the argument runs: permissions do not need enforcing because untrusted plugins
are routed to a read-only connection. That routing is `tenant_adapter.ts:102`, which is one of
the three inert controls. **The compensating control cited to justify not enforcing something is
itself the one that never runs.**

## Why the specs are green, and why that is the finding

Six specs exercise these controls and pass. They pass because **each spec calls
`pluginScope.run(...)` itself** to establish the untrusted scope before asserting the control
fires. The control does work. It works in a state that production never creates.

That is a distinct form of inert guard and it is worth naming, because it is invisible to every
check the project already has. A guard can be non-inert by every existing test: it has a spec,
the spec fails when the control is removed, the mutant goes red. And it can still be dead,
because the spec constructs the precondition that production never constructs. **The mutant test
proves the control works. It cannot prove the control is reachable.**

The check that would have caught it is one line of grep, asking whether the function that ENTERS
the state has a production call site at all. It belongs in the same family as the AI project's
own rule that finding a symbol proves it exists, not that it is used.

## What is not established here

Whether the plugin platform is expected to enter this scope and does not, or whether the platform
is not yet wired to load untrusted plugins at all, in which case the controls are dormant by
design rather than broken. That distinction decides whether this is a live vulnerability or a
trap waiting for the first untrusted plugin, and it is not answerable from the scope module
alone. `core-02-extension-seams.md` carries the platform reading. Either way the docblock is
wrong and the permissions argument that leans on it is unsupported today.

Nothing was run: no suite, no build, no gate. Every statement above is read from source, and the
zero-call-site claim is a search over `packages/*/src` excluding build output.
