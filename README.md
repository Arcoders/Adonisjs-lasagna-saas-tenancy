# Lasagna

Multitenancy for AdonisJS, built around a kernel called **sol**.

This repository started with its reasoning rather than its code, and that was deliberate: the first
commit carried no source at all, only the design that argues for the source and the measured
evidence behind that argument.

**THAT WAS TRUE UNTIL THE KERNEL LANDED AND THE PARAGRAPH ABOVE OUTLIVED IT, which is the one thing
this file should say about itself.** It read "Nothing here is written yet" for the whole time five
packages were being built. Measured on 2026-12-10: five packages under `packages/`, the kernel
complete at `0.1.0` with nineteen published entry points and 34 committed api-extractor goldens,
143 guards dispatched by `npm run check`, roughly 1250 kernel tests plus 3384 across the
satellites, and an integration tier of 18 against a real PostgreSQL. The design is still the front
door, and it is no longer all there is.

## Where to start

Read `design/sol-build/README.md`. It is the front door to the kernel's design: 22 numbered
documents, 81 invariants, four generated tables and twelve evidence scripts.

If you are about to execute rather than review, read `design/sol-build/DEMAND-COVERAGE.md` first. It
used to be the shortest honest answer to "is the design finished", at 29 of the 68 demands covered
by nothing. Those were routed, and the table now reads **39 closed, 25 partial, 0 open and 4
declined**. Read the 25 partial rows before trusting the zero: a partial row is the one that reads
as covered, and no gate here can tell whether the invariant a demand names actually answers it.

## Why this repository exists

It replaces `packages/core` of an older monorepo rather than repairing it. That decision was made
against measurement, not taste. The older core was audited end to end and the result was not a bug
list:

| | |
|---|---|
| Defects found in the old core | **124**, 11 critical |
| Of those, one of two recurring shapes | **75, or 60 per cent** |
| Symbols the old core publishes | **634** |
| Of those, imported by nobody | **460** |
| Symbols sol will publish | **136** |
| Public entry points gated by the surface tool | **4 of 20** |

The two recurring shapes are worth naming, because avoiding them is most of what this repository is
for. The first is a control that is resolved, validated, documented and then read by nobody. The
second is an absence conflated with a value, where "I do not know" is folded into the same
representation as a real answer. Sixty per cent of the old core's defects are one or the other, and
a satellite audit found the same two families confirmed in thirteen of thirteen of its subsystems.
That is a habit rather than a backlog, and a repository that fixes 124 defects without fixing the
habit produces the 125th within a quarter.

## What is in `design/`

| Directory | What it is |
|---|---|
| `sol-build/` | **The kernel's design.** The thing being built. |
| `core-readiness/` | The inventory that feeds it: 68 demands on the kernel, 124 defects in the old core, all anchored to file and line |
| `ai-rebuild/` | The AI satellite's rebuild plan, 20 documents, three gates green |
| `conto-universal-monetization/`, `conto-rebuild-handoff/` | The monetization satellite's design and its integration round |
| `ai-enterprise-hardening/`, `data-protection-satellites/` | Earlier bundles, kept because the later ones cite them |
| `_inputs/` | Material from outside any repository that the design validated against |

## The honest bound

**THE DESIGN IS NOW CODE, so the bound this section carried is spent and what replaces it is
narrower.** It read "The design is not code and has not been run. No build, no suite, no gate",
which was the state of the first commit and of nothing since the kernel's carry. What is true today
is that the kernel and the AI satellite are built, gated and tested, that `compliance` is carried at
8 of its 12 rows, and that `webhooks`, `feature-flags`, `impersonation` and `branding` are 25 rows
that have not been started. The waves that migrate consumers and delete the old monorepo cannot be
done in this tree at all.

What has not changed is how a claim earns its place: nineteen of the kernel bundle's claims are
observations produced by re-runnable scripts, and everything else in these seven megabytes is a
reading of source with a file and a line attached. The one thing no gate here can check is whether
a mechanism answers the demand it names, which is why the partial rows above are worth reading.

Four of the evidence scripts measure the old monorepo's `packages/core`, which does not exist here.
In this repository they are historical measurements, not gates. Rewriting them against sol is real
work and is not done.
