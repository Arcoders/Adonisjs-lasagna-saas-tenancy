// The AI satellite's integration tier: every `tests/@guarantees/*/integration/` leaf plus the
// gating `tests/@integration/drivers/`, against a real PostgreSQL and a real Redis.
//
// THERE IS NO RUNNER FOR IT IN THIS REPOSITORY, and the reason is structural rather than an
// oversight of the carry. The frozen monorepo had `packages/satellite-test-kit`, and sol's wave 2
// carried SIX of its sixteen modules into `packages/sol/tests/helpers/`, which is the unit half. The
// stack half is blocked three separate ways, each measured rather than guessed:
//
//   - `runIntegrationSuite` needs the kit's `bootstrap.ts`, which boots an Ignitor with the
//     kernel's own plugins and hooks, and nothing of that shape was carried.
//   - it reads `guaranteeGlobs().integration`, and sol's carried `guaranteeGlobs` was NARROWED to
//     return `{ unit }` alone, because sol has no integration tier of its own.
//   - its baseline guard imports `createResolverStateBaseline` from the kernel's `/internal` entry,
//     which `03-abi.md` DELETES, so there is no spelling of that import that resolves here.
//
// The frozen body of this file is not lost: it is the old half of this file's rewrite pair in
// `design/ai-rebuild/ai-carry-ledger.json`, so a reversal brings it back whole the day the harness
// lands. What this tier's 28 `@guarantees/*/integration/` specs and 12 fault specs DID keep is their
// ability to typecheck, because the four thin kit modules they import (`real_pg`, `fault_infra`,
// `eval_set` and `required_run`) were carried beside sol's unit harness.
//
// `check-optional-tiers-in-ci.mjs` is the guard that owns this gap, and its register row says in its
// own words that there is no integration, fault or evaluation tier in this repository at all.
console.error(
  'ai: the integration tier has no runner here yet. sol carried the unit half of the satellite test ' +
    'kit and not the stack half, so `runIntegrationSuite`, the integration globs and the resolver ' +
    'baseline have no home. This refuses with exit 2 rather than reporting a tier that ran and found ' +
    'nothing, which is the one outcome that would be worse than not running. See the comment in this ' +
    'file for the three blockers and where the frozen runner is kept.'
)
process.exit(2)
