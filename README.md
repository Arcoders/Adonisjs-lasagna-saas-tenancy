# Lasagna

Multitenancy for AdonisJS, built around a kernel called **sol**.

This repository starts with its reasoning rather than its code, and that is deliberate. The first
commit carries no source at all: it carries the design that argues for the source, and the measured
evidence behind that argument. Nothing here is written yet, so nothing here has to be unpicked.

## Where to start

Read `design/sol-build/README.md`. It is the front door to the kernel's design: 22 numbered
documents, 81 invariants, four generated tables and twelve evidence scripts.

If you are about to execute rather than review, read `design/sol-build/DEMAND-COVERAGE.md` first. It
is the shortest honest answer to "is the design finished", and the answer is no: **29 of the 68
demands are covered by nothing yet.**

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

The design is not code and has not been run. No build, no suite, no gate. The kernel's bundle is the
most verified of the four: nineteen of its claims are observations produced by re-runnable scripts,
and two of its instruments were checked by planting a defect and watching them go red. Everything
else in these seven megabytes is a reading of source, with a file and a line attached.

Four of the evidence scripts measure the old monorepo's `packages/core`, which does not exist here.
In this repository they are historical measurements, not gates. Rewriting them against sol is real
work and is not done.
