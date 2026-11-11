// The AI satellite's fault-injection and chaos tier (`tests/@integration/fault_injection/`): twelve
// specs that inject real mid-flight faults into the tool loop, a provider that drops mid `tool_use`,
// a tool handler whose database is unreachable, a Redis outage on a round's rate limit, a client that
// disconnects while a tool runs. Slow, deliberately hostile and never gating.
//
// THERE IS NO RUNNER FOR IT IN THIS REPOSITORY. The three blockers are the ones
// `bin/test.integration.ts` names, and this tier adds nothing new to them: it reads
// `guaranteeGlobs().fault`, which sol's narrowed `guaranteeGlobs` does not return, through the same
// `runIntegrationSuite` that has no bootstrap here.
//
// WHAT IT KEEPS, and it is the half worth keeping: `faultInfraRequired()` and
// `failLoudIfFaultInfraRequired()` ARE carried, in `packages/sol/tests/helpers/fault_infra.ts`, so
// the twelve specs typecheck and each one still names the prerequisite it could not reach. What is
// absent is the tier-wide backstop this file carried, `requireNoSkips: faultInfraRequired()`, which
// is what stopped a run declared mandatory from reporting success having skipped every fault. That
// loss is the reason this refuses rather than quietly doing nothing.
//
// The frozen body is the old half of this file's rewrite pair in `ai-carry-ledger.json`.
console.error(
  'ai: the fault-injection tier has no runner here yet, for the three reasons bin/test.integration.ts ' +
    'names. Its specs and their per-site `failLoudIfFaultInfraRequired` are carried and typecheck; the ' +
    'tier-wide `requireNoSkips` backstop is what has no home, so a run here could only report success ' +
    'having injected nothing. Exit 2, not exit 0.'
)
process.exit(2)
