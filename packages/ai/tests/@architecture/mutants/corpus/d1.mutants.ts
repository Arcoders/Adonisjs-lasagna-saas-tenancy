import type { Mutant } from '../closed_patterns.js'

/**
 * D1, the wire and providers rail. Two patterns now, and the second is the first a RAIL has closed.
 *
 * D1-I2 came first and for the reason the ledger's docblock gives: a mutant needs a site where the
 * repair has landed, and the embedding provider's unbounded buffered read was the only one D1 had,
 * closed by EGR-01 in `daf3c5e`. It is also the one mutant in this corpus with a real guard rather
 * than a ticket, and that is not luck: the repair came with `check-bounded-reads.mjs`, so the pattern
 * acquired a mechanism and a mutant on the same day.
 *
 * D1-I1 copies that shape, which is what the ledger asks of every rail, with one divergence it
 * cannot avoid. The rule is that a rail writes its pattern's mutant IN the commit that repairs it,
 * and `closedBy` names a commit: a commit cannot name itself, so the repair is `1616dcf` and these
 * rows are the commit after it. The anchors census is in the same position for the same reason, and
 * the two move together. The window is one commit long and the debt ledger is accurate inside it,
 * which is the difference from the inert corpus the rule was written against.
 *
 * ## ONE OF THE THREE HAS A REAL GUARD AND TWO HAVE THE COMPILER
 *
 * The framer mutant reddens `check-ai-wire-bound.mjs`, the scan W1 asks for, so it is named. The two
 * dialect mutants have no scanner and `kind: 'none'` says so, because their oracle is the TYPECHECK:
 * `WireAccumulator` has no `+`, so restoring the `+=` is a compile error on that line and a scan
 * holding the same thing would be the redundant device this bundle punishes. This corpus plants text
 * and runs the exported auditors; it does not run `tsc`, so what it can honestly say about those two
 * is that no scanner catches them and that the type does. The planting was done by hand and watched,
 * both arms, which is what section 8's honesty bound asks for.
 */
export const D1_MUTANTS = {
  'D1-I1': [
    {
      id: 'mut.ai_d1_i1_unbounded_framer_tail',
      pattern: 'D1-I1',
      location: 'packages/ai/src/providers/wire/sse_frames.ts',
      anchor: 'const pending = budgetOf(source).frameBuffer(AI_WIRE_FRAME_MAX_CHARS)',
      replacement:
        "let pending = ''\n  const grow = (chunk: string): void => {\n    pending += chunk\n  }",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-wire-bound.mjs',
        auditor: 'checkNoGrownLocals',
      },
      why:
        'The framer held `buffer = buffer + decoder.decode(chunk)` and shrank it only when a frame ' +
        'boundary arrived, so a response carrying none grew one string to the size of the whole ' +
        'body while every per-frame bound read green. The repair makes the ceiling apply to what is ' +
        'PENDING rather than to the response, which is why 2 MB with no boundary refuses and 2 MB of ' +
        'ordinary frames passes. This mutant restores the SHAPE rather than the whole historical ' +
        'body, and the bound is worth stating: a single anchor cannot rewrite two places, so the ' +
        'growth is reached from a helper instead of from the loop. The shape is what the scan judges, ' +
        'a local declared empty and then grown, and both halves are required so the one-character ' +
        '`carry` one line below stays clean, which was verified by planting this against the real ' +
        'tree and watching exactly one row appear.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: '1616dcf',
    },
    {
      id: 'mut.ai_d1_i1_anthropic_tool_args_plus_equals',
      pattern: 'D1-I1',
      location: 'packages/ai/src/providers/wire/anthropic_sse.ts',
      anchor: 'if (block) block.args.append(delta.partial_json)',
      replacement: 'if (block) block.args += delta.partial_json',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner refuses this and none should. `ToolBlock.args` is a `WireAccumulator`, an ' +
          'interface with no `+`, so the oracle is the typecheck: with the field left typed, this ' +
          'replacement reddens tsc ON THIS LINE and on no other, which was measured by planting ' +
          'and is the exact claim W1 makes. A scan asserting what the compiler already asserts is ' +
          'the redundant device this bundle punishes, so the row says `none` rather than inventing ' +
          'a guard. What this corpus adds is the anchor: the day somebody widens the field back to ' +
          '`string`, rule 1 reports that the repaired text is gone.',
      },
      why:
        'The Anthropic dialect accumulated tool arguments across `input_json_delta` chunks with no ' +
        'ceiling, which is one of the four confirmed wire OOMs and the one a forced tool call ' +
        'reaches most cheaply. The repair is a type rather than a check: the accumulator is minted ' +
        'only with a required cap, so an unbounded one has no spelling, and the refusal is ' +
        'fail-closed because handing the tool loop half a JSON document is what ' +
        '`tool_input.ts` already refuses to do.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: '1616dcf',
    },
    {
      id: 'mut.ai_d1_i1_openai_tool_args_plus_equals',
      pattern: 'D1-I1',
      location: 'packages/ai/src/providers/wire/openai_sse.ts',
      anchor: 'existing.args.append(entry.function.arguments)',
      replacement: 'existing.args += entry.function.arguments',
      caughtBy: {
        kind: 'none',
        ticket:
          'The same reasoning as its Anthropic twin: the oracle is the typecheck and a scanner ' +
          'holding it would be redundant. It is a SECOND row rather than a note on the first ' +
          'because rule 4 asks for two mutants from different call sites, and because the two ' +
          'dialects are the two sites: their own error-classification comment says these two must ' +
          'not diverge, and an accumulator bounded in one and not the other is precisely the next ' +
          'unbounded accumulator W1 warns about.',
      },
      why:
        'The OpenAI-compatible dialect grew `existing.args` across `delta.tool_calls[]` chunks with ' +
        'no ceiling, the same defect one directory over. Closed by the same mint in the same commit, ' +
        'and kept as its own mutant so a repair that lands in one parser and not the other is a red ' +
        'run rather than a half-finished invariant nobody measured.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: '1616dcf',
    },
  ],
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
