import type { Mutant } from '../closed_patterns.js'

/**
 * D1, the wire and providers rail. One pattern has a mutant today and the reason is in the ledger's
 * docblock: a mutant needs a site where the repair has landed, and D1 has exactly one, the embedding
 * provider's unbounded buffered read that EGR-01 closed in `daf3c5e`.
 *
 * It is also the only mutant in this corpus with a REAL guard rather than a ticket, and that is not
 * luck: the repair that closed it came with `check-bounded-reads.mjs`, so the pattern acquired a
 * mechanism and a mutant on the same day. That is the shape every other rail is meant to copy, and
 * the ledger says so: a rail writes its pattern's mutant IN the commit that repairs it.
 */
export const D1_MUTANTS = {
  'D1-I2': [
    {
      id: 'mut.ai_d1_i2_unbounded_embedding_body',
      pattern: 'D1-I2',
      location: 'packages/ai/src/providers/openai_compatible_embedding_provider.ts',
      anchor: 'return parseOpenAiEmbeddings(JSON.parse(bounded), model)',
      replacement: 'return parseOpenAiEmbeddings(await res.json(), model)',
      caughtBy: { kind: 'scanner', script: 'check-bounded-reads.mjs', auditor: 'judge' },
      why:
        'The one violation `check-bounded-reads.mjs` found on its first run over the real workspace, ' +
        'and the site `FIXORDER.md` names when it says the buffered path leaves this provider OOMing ' +
        'on a 2 GB 200. `.json()` takes no ceiling from the caller at all, so a site reading that way ' +
        'has silently adopted whatever the dial passed. Re-introducing it must turn that scan red, ' +
        'which is the half of EGR-01 the compiler cannot hold: `maxBytes` being required makes the ' +
        'TRANSPORT unavoidable, and nothing in the type system stops a caller reaching past it for ' +
        'the standard `Response` methods, which cannot be removed.',
      severity: 'medium',
      reviewed: '2026-11-11',
      closedBy: 'daf3c5e',
    },
  ],
} as const
