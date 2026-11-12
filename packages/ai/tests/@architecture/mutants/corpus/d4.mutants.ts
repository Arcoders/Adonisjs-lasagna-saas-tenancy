import type { Mutant } from '../closed_patterns.js'

/**
 * D4, the tools and human-in-the-loop rail. One pattern so far, D4-I2.
 *
 * It lands in the commit AFTER the repair for the reason D1's file already records and the anchors
 * census shares: `closedBy` names a commit and a commit cannot name itself, so the window is one
 * commit long and cannot be zero. Inside that window `mutant-coverage.debt.json` was exact, D4-I2
 * still listed as owing a mutant, which is what makes the window honest rather than inert.
 *
 * ## TWO MUTANTS OVER TWO SITES, AND A THIRD THAT RULE 6 HAS NO HOME FOR
 *
 * The pattern is not "a field went unchecked", it is "two standards", so it has two sites and both
 * are planted: the request path keeping a weaker predicate, and the boot validator keeping a chain
 * of its own. Each restores the shipped code rather than a sketch of it.
 *
 * The third plant worth making has nowhere to live. D4-I2's defect has a general form, a field of
 * the composed type that no check reads, and the plant for it is a shorter
 * `TOOL_DEFINITION_FIELDS`. Rule 6 requires a mutant's location to be a file the anchor census
 * NAMES, and the repair moved the check into `config/tool_definition_shape.ts`, a file that did not
 * exist when the round was taken and that no location can ever name. **That is a measured limit of
 * rule 6 rather than a gap in this corpus, and it will bite every rail whose repair extracts a
 * control into a new module.** It is recorded rather than worked around: widening rule 6 would
 * weaken the one property it buys, that a mutant is tied to the work list, and parking the checker
 * in a file the census happens to name would place code by where a gate can see it instead of by
 * what it is.
 *
 * The plant was still made and watched, which is what section 8's honesty bound asks. Dropping
 * `parseInput` from the field list reddens tsc in four places: `NoStaleField` with TS2344 naming
 * `"parseInput"`, the `FIELD_CHECKS` literal with TS2353 for a key the `Record` no longer has, the
 * implicit `any` that follows, and the contract spec where the row stops being assignable. The
 * symmetric direction was watched too: adding `costHint` to the PARENT interface in
 * `ai_provider_contract.ts`, a different file with a different owner, reddens `NoUnnamedField` in
 * the checker's module and nowhere else.
 *
 * ## BOTH SAY `none` AND THAT IS THE HONEST ANSWER
 *
 * No scanner refuses either and none should. "One checker, both entry points" is a fact about call
 * sites rather than a pattern in a line, and the oracle is
 * `tests/@architecture/contracts/ai_tool_definition_shape_total.spec.ts`. A `GuardRef` with a
 * `spec` arm would let a reading pass as a planting, so the observations live in the tickets. This
 * corpus plants text and runs the exported auditors; it does not run `tsc` and it does not run the
 * suite.
 */
export const D4_MUTANTS = {
  'D4-I2': [
    {
      id: 'mut.ai_d4_i2_second_weaker_checker_on_the_request_path',
      pattern: 'D4-I2',
      location: 'packages/ai/src/gateway/tool_gate.ts',
      anchor: '      const verdict = checkToolDefinition(tool)',
      replacement: `      const t = tool as Partial<AIToolHostDefinition> | null
      const verdict = {
        kind:
          typeof t === 'object' &&
          t !== null &&
          typeof t.name === 'string' &&
          t.name.length > 0 &&
          typeof t.description === 'string' &&
          typeof t.inputSchema === 'object' &&
          t.inputSchema !== null &&
          typeof t.handler === 'function'
            ? ('ok' as const)
            : ('malformed' as const),
        field: 'definition' as const,
      }`,
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is the contract spec, whose THIRD test drives `resolveToolRegistry` row by ' +
          'row, and it was watched going red on the first of the four rows this predicate admits, ' +
          'the empty `description`, kept where it should have been dropped. The other three, the ' +
          "array `inputSchema`, the `mode: 'write'` and the string `summarizeArgs`, are admitted " +
          'too and are not reported, because an assertion throws and the row loop stops; that is ' +
          'worth stating rather than claiming four reds. THE FIRST VERSION OF THIS REPLACEMENT ' +
          'WAS NOT THE SHIPPED DEFECT and the spec caught it by CRASHING rather than failing: it ' +
          "omitted the shipped predicate's `typeof tool !== 'object' || tool === null` guard, so " +
          'it threw a `TypeError` on the `null` row. A red for the wrong reason would have shipped ' +
          "a mutant that tests nothing it claims. `behavior_tool_gate.spec.ts`'s malformed-entry " +
          'row reddens too, which is why it was de-inerted in the repairing commit: its only ' +
          "malformation had been `{ name: '' }`, which this very predicate catches, so it stayed " +
          'green over the whole divergence. What the row buys with no guard named is the anchor: ' +
          'the day somebody reintroduces a local shape check on this path, rule 1 reports that ' +
          'the repaired text is gone.',
      },
      why:
        'The request path and the boot validator shipped two different shape checkers and the ' +
        'request path had the weaker one: four fields against nine. Five shapes the boot refused ' +
        'therefore arrived through `resolveTools` admitted, and `mode` is the one that reaches ' +
        "every control this rail has: a tool carrying `mode: 'write'` answered \"not an action " +
        'tool" to every predicate that asks, so it was advertised to the model AND executable ' +
        'with no kill-switch check, no host `summarizeArgs` for a human to read and no ' +
        'confirmation. This mutant restores the shipped predicate rather than a sketch of it, so ' +
        'what goes red is what went wrong.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: '11d0a6a',
    },
    {
      id: 'mut.ai_d4_i2_boot_validator_keeps_its_own_chain',
      pattern: 'D4-I2',
      location: 'packages/ai/src/validate_config.ts',
      anchor: '  const verdict = checkToolDefinition(tool)',
      replacement: `  const t = tool as Record<string, unknown>
  const verdict =
    typeof t === 'object' &&
    t !== null &&
    typeof t.name === 'string' &&
    t.name.length > 0 &&
    typeof t.description === 'string' &&
    t.description.length > 0 &&
    typeof t.inputSchema === 'object' &&
    t.inputSchema !== null &&
    !Array.isArray(t.inputSchema) &&
    typeof t.handler === 'function' &&
    (t.mode === undefined || t.mode === 'read' || t.mode === 'action') &&
    (t.requiresConfirmation === undefined || typeof t.requiresConfirmation === 'boolean') &&
    (t.parseInput === undefined || typeof t.parseInput === 'function')
      ? ({ kind: 'ok' } as const)
      : ({
          kind: 'malformed',
          field: 'definition',
          clause: ' must be a tool definition object',
        } as const)`,
      caughtBy: {
        kind: 'none',
        ticket:
          'The same contract spec, whose SECOND test drives the boot validator row by row, and it ' +
          'was watched going red, by assertion, on the `no name` row: the collapsed verdict says ' +
          '"must be a tool definition object" where the row requires the message to name the ' +
          'field. Stated precisely because it is not where one would guess: the `summarizeArgs` ' +
          'row is the one the restored chain ADMITS, since the shipped chain never looked at that ' +
          'field, but the loop stops at the first failing row and that row is earlier. ' +
          '`behavior_ai_config.spec.ts` reddens too, on the row added in the repairing commit. ' +
          'The anchor is what this buys with no guard named: the day the boot validator stops ' +
          'reading the shared checker, rule 1 reports that the repaired text is gone.',
      },
      why:
        'The second site of the same pattern, reproducing the original asymmetry from the other ' +
        'end. It carries the field NEITHER side ever checked, `summarizeArgs`, which is the ' +
        'evidence that the two chains were maintained independently and both drifted. A host ' +
        'registering its tools statically was held to one standard and the same object arriving ' +
        'through `resolveTools` to another, so which standard bound depended on where the tool ' +
        'came from rather than on what it was.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: '11d0a6a',
    },
  ],
  'D4-I3': [
    {
      id: 'mut.ai_d4_i3_second_cap_in_the_reader',
      pattern: 'D4-I3',
      location: 'packages/ai/src/gateway/tool_gate.ts',
      anchor: '    .filter((tool) => actionRefusalFor(tool, toolsConfig) === null)\n',
      replacement:
        '    .filter((tool) => actionRefusalFor(tool, toolsConfig) === null)\n' +
        '    .slice(0, MAX_TOOL_DEFS)\n',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-invariant-18.mjs',
        auditor: 'checkCappedOnce',
      },
      why:
        'A cap applied by a READER as well as by the mint, which is the shape the shipped defect ' +
        'had: before D4-I3 the only cap was here, so a tool past `MAX_TOOL_DEFS` was never named ' +
        'to the model and `resolveKnownTool` still found it. Unadvertised and executable is the ' +
        'worst of the two states, because the operator reads a list that says the tool is over ' +
        'the limit while a model that learned the name any other way reaches the handler. The ' +
        'repair is one cap inside the mint, and this mutant restores the second number that can ' +
        'disagree with it.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: 'e920095',
    },
    {
      id: 'mut.ai_d4_i3_second_producer_of_the_brand',
      pattern: 'D4-I3',
      location: 'packages/ai/src/gateway/tool_gate.ts',
      anchor: 'export function resolveKnownTool(\n',
      replacement:
        'export function registryOf(tools: readonly AIToolHostDefinition[]): ToolRegistry {\n' +
        '  return mintToolRegistry(tools)\n' +
        '}\n\n' +
        'export function resolveKnownTool(\n',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-invariant-18.mjs',
        auditor: 'checkOneMint',
      },
      why:
        'A second place a tool set becomes a registry, which is what the brand exists to prevent ' +
        'and what the one-caller rule holds. The mint is EXPORTED, because the specs need a ' +
        'registry and a test-only seam would be a second producer nothing checks, so the ' +
        'property has to be a scan rather than a visibility: a wrapper like this compiles, ' +
        'typechecks, reads helpfully, and reintroduces exactly the state where advertise and ' +
        'execute can be handed different sets.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: 'e920095',
    },
    {
      id: 'mut.ai_d4_i3_predicate_drops_the_confirmation_clause',
      pattern: 'D4-I3',
      location: 'packages/ai/src/gateway/tool_gate.ts',
      anchor:
        "  if ((tool.requiresConfirmation as unknown) === false) return 'auto_execute_unsupported'",
      replacement: '  // the clause the shipped advertise filter omitted',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner refuses this and none should: which clauses the predicate carries is a ' +
          'question about behaviour, not a pattern in a line. The oracle is ' +
          '`tests/@guarantees/security/unit/security_tool_registry_advertise_equals_execute.spec.ts`, ' +
          'and WHICH of its tests reddens is the thing to know. The agreement row STAYS GREEN, ' +
          'because with the clause gone both readers admit the tool and the two sides still ' +
          'agree: agreement is cheap once there is one function. What reddens is `the predicate ' +
          'is what both sides read`, which carries an absolute expected answer per row, plus ' +
          '`each refusal carries its own message`. Both were watched. That is the measured ' +
          'argument for why `07-tools-hitl.md` asks contract specs for absolute verdicts rather ' +
          'than agreement checks, and the spec docblock says so to stop somebody deleting the ' +
          'absolute test as redundant.',
      },
      why:
        'The advertise filter re-derived the refusal rule from two of its three clauses and ' +
        'omitted `requiresConfirmation`, so a tool the executor refuses was advertised to the ' +
        'model, the model proposed it, and the user was shown a failure the operator could have ' +
        'prevented. D4-I3 makes the two sides one predicate, and this mutant removes the clause ' +
        'from that one predicate, which is the same defect reached through the repair: the ' +
        'omission is now a single edit in a single place rather than a divergence, and that is ' +
        'the improvement, not an absence of risk.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: 'e920095',
    },
  ],
} as const satisfies Readonly<Record<string, readonly [Mutant, ...Mutant[]]>>
