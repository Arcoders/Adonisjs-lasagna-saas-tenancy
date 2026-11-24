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
 * ## AND RULE 6 HAS NO HOME FOR THE REVIEW MIRROR EITHER, BY THE OTHER ROUTE
 *
 * D4-I4 repairs two sites and the round filed ONE. `review_gate.ts` is the unfiled mirror, so
 * the anchor census names no location in it and rule 6 refuses a mutant there, exactly as it
 * refuses one in a file a repair created. The plant was still made and watched, and it is where
 * `check-ai-invariant-17.mjs` proved itself: restoring the truncation behind a cast reddened the
 * spec AND the guard. Two instances of this limit in one rail is the measurement: the census
 * counts FINDINGS, and a corpus keyed to it can only hold mutants for defects somebody filed.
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
      // THIS ROW GAINED A SCANNER FROM A LATER RAIL AND THE CATCH IS INCIDENTAL, which is worth
      // reading before trusting it. B7 of `13-config-boot.md` classifies
      // `tools.registry[].requiresConfirmation` as read by this module, and the anchored line is
      // the ONLY read of that identifier here: the other three mentions are a docblock, a comment
      // and a string, none of which an AST reading counts. So planting this defect deletes the
      // classified read and `check-ai-config-consumers.mjs` reddens by name.
      //
      // IT IS NOT A CONTROL FOR THIS INVARIANT and the ticket below stays as the argument. B7's
      // rule answers "does anything still read this config field", not "does the predicate carry
      // its three clauses", and a refactor that moved the read one line out of this function would
      // leave the defect catchable only by the spec. The guard is named because the corpus holds
      // that a `none` arm something catches must be re-declared, so the count of declared-uncaught
      // mutants falls when a guard really does fire; the sentences that follow are why the spec is
      // still the oracle a reader should go to.
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-config-consumers.mjs',
        auditor: 'checkReadRowsNameARealReader',
      },
      why:
        'The advertise filter re-derived the refusal rule from two of its three clauses and ' +
        'omitted `requiresConfirmation`, so a tool the executor refuses was advertised to the ' +
        'model, the model proposed it, and the user was shown a failure the operator could have ' +
        'prevented. D4-I3 makes the two sides one predicate, and this mutant removes the clause ' +
        'from that one predicate, which is the same defect reached through the repair: the ' +
        'omission is now a single edit in a single place rather than a divergence, and that is ' +
        'the improvement, not an absence of risk. ' +
        'THE SPEC IS STILL THE ORACLE A READER SHOULD GO TO, which is why the argument that was ' +
        'this row’s ticket is kept here. No scanner refuses this defect on purpose: which ' +
        'clauses the predicate carries is a question about behaviour, not a pattern in a line, ' +
        'and the oracle is ' +
        '`security_tool_registry_advertise_equals_execute.spec.ts`. WHICH of its tests reddens ' +
        'is the thing to know: the agreement row STAYS GREEN, because with the clause gone both ' +
        'readers admit the tool and the two sides still agree, agreement being cheap once there ' +
        'is one function. What reddens is `the predicate is what both sides read`, which carries ' +
        'an absolute expected answer per row, plus `each refusal carries its own message`. Both ' +
        'were watched. That is the measured argument for why `07-tools-hitl.md` asks contract ' +
        'specs for absolute verdicts rather than agreement checks.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: 'e920095',
    },
  ],
  'D4-I8': [
    {
      id: 'mut.ai_d4_i8_sanitize_instead_of_a_door',
      pattern: 'D4-I8',
      location: 'packages/ai/src/gateway/tool_input.ts',
      anchor: '      return admitHostParsedArgs(validated)',
      replacement: '      return deepSanitize(validated) as Record<string, unknown>',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner refuses this and section 6 gives T8 none, deliberately: the mechanism is ' +
          'a narrowed return type plus a function that throws, and a scan asserting either ' +
          'would be the redundant device this bundle punishes. The oracle is the suite, and ' +
          'EIGHT tests reddened with this planted, which is the measurement: three rows of ' +
          '`security_tool_input_validation.spec.ts` (the async validator, the hand-rolled ' +
          'thenable, the Date at depth), the rewritten pollution row of ' +
          '`security_tool_args_fuzz.spec.ts`, the identity row asserting a plain object comes ' +
          'back unchanged, and three rows of the choke-point spec including the one counting ' +
          '`deepSanitize` calls in this file. All watched.',
      },
      why:
        "The shipped line, and the whole shape of the defect: a repair wearing a check's " +
        "clothes. `deepSanitize` of an async validator's promise has no own enumerable keys, " +
        'so it answered `{}` and the handler ran with NO ARGUMENTS, silently; and a `Date` at ' +
        'any depth flattened to `{}`, so the handler saw an empty object where the host had put ' +
        'a date and `argsHash` was computed over that. Both were reproduced by running the real ' +
        'sanitizer before the repair rather than read off its source.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: '1cf966c',
    },
    {
      id: 'mut.ai_d4_i8_refusal_leaves_the_rejection_unhandled',
      pattern: 'D4-I8',
      location: 'packages/ai/src/gateway/tool_input.ts',
      anchor:
        '    void (value as PromiseLike<unknown>).then(\n      () => {},\n      () => {}\n    )\n',
      replacement: '    // the no-op rejection handler, removed\n',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `a REJECTING async parseInput is refused without an unhandled ' +
          "rejection`, which observes a `process.on('unhandledRejection')` listener rather " +
          'than arguing from the code, and it was watched reddening with this planted. That ' +
          'check was written suspecting itself: a listener-based test passes for the wrong ' +
          'reason very easily, and asserting synchronously would have passed with the handler ' +
          'absent, since an unhandled rejection is reported only after the microtask queue ' +
          'drains. It waits one macrotask for that reason.',
      },
      why:
        'THE HALF A REFUSAL DOES NOT CLOSE, and finding 208 names it: "an unhandled rejection" ' +
        "beside the empty arguments. By the time the door runs, the host's promise exists with " +
        'nothing attached to it, so refusing the call leaves a rejection that takes the process ' +
        'down through `unhandledRejection` wherever a deployment treats it as fatal. Refusing ' +
        'correctly and still crashing is a worse outcome than the original defect on such a ' +
        'host, which is why this arm is not decoration.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: '1cf966c',
    },
    {
      id: 'mut.ai_d4_i8_door_judges_only_the_top_level',
      pattern: 'D4-I8',
      location: 'packages/ai/src/gateway/tool_input.ts',
      anchor: "  if (!isPlainObject(value)) refuseHostParse('not_an_object')\n  admitDeep(value)\n",
      replacement: "  if (!isPlainObject(value)) refuseHostParse('not_an_object')\n",
      caughtBy: {
        kind: 'none',
        ticket:
          'Four tests reddened, watched: the Date-at-depth row, the dangerous-key-at-depth row, ' +
          'the rewritten pollution row in the fuzz spec, and the vocabulary row that drives ' +
          'every reason and so loses two of the five. A top-level-only door is the most ' +
          'plausible simplification somebody will make here, because the shapes it admits all ' +
          'LOOK like plain objects at the top.',
      },
      why:
        'The depth is the point. `parseInput` SUPERSEDES the shipped whitelist checker, so its ' +
        "return is the last thing between the model-derived arguments and the host's handler, " +
        'and a nested `Date`, `Map` or prototype-polluting key is exactly what the old ' +
        'sanitizer flattened or stripped at every level. A door judging only the top rebuilds ' +
        'the hole one level down, where it is harder to see and where the shipped specs already ' +
        'had a row proving somebody thought about depth once.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: '1cf966c',
    },
  ],
  'D4-I6': [
    {
      id: 'mut.ai_d4_i6_no_bound_at_the_boundary',
      pattern: 'D4-I6',
      location: 'packages/ai/src/services/ai_audit_writer.ts',
      anchor: '    const row = boundAuditStrings(unbounded)',
      replacement: '    const row = unbounded',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `contracts_ai_audit_column_bounds.spec.ts`, whose chain row and ' +
          'end-to-end row both reddened with this planted, watched. The end-to-end row is the ' +
          'one worth the sentence: it was INERT when first written, asserting that a row landed ' +
          'on a fake that accepts any length, and this exact plant left it GREEN. The fake was ' +
          'given an opt-in `varcharWidths` raising 22001 like a real column, with the widths ' +
          'parsed from the migration stubs by the caller rather than read from ' +
          '`AI_AUDIT_COLUMN_BOUNDS`, because the second would make the witness pass by ' +
          'construction. No scanner holds this and none should: the compile-forced half is the ' +
          '`Record` over the column list, and a scan asserting a function is called would be ' +
          'the redundant device this bundle punishes.',
      },
      why:
        'Finding 211: a model-authored tool name reached a `varchar(255)` audit column ' +
        'untruncated, the insert raised 22001, `#auditToolSafe` swallowed it by design, and a ' +
        'long-name probe therefore left NO audit row at all. The producer is the model, so no ' +
        'amount of care at the call sites reaches it; the bound has to live once at the durable ' +
        'boundary. Removing it restores the exact sequence, and the swallow is what makes it ' +
        'silent rather than loud.',
      severity: 'medium',
      reviewed: '2026-11-12',
      closedBy: 'ed72391',
    },
    {
      id: 'mut.ai_d4_i6_bound_after_the_checksum',
      pattern: 'D4-I6',
      location: 'packages/ai/src/services/ai_audit_writer.ts',
      anchor: '          const values = entryColumns(entry)',
      replacement:
        '          const values = entryColumns({ ...entry, ...boundAuditStrings(entry) })',
      caughtBy: {
        kind: 'none',
        ticket:
          "The oracle is the same spec's chain row, `a reason past its column is truncated and " +
          'the chain still VERIFIES`, watched going red with this planted. It is the mutant that ' +
          'matters most here because the plant is the OBVIOUS implementation: bounding where the ' +
          'row becomes columns reads better than bounding at the top of `append`, and the first ' +
          'draft of this repair nearly went there.',
      },
      why:
        'THE REPAIR IN THE WRONG PLACE, which is a different defect from no repair at all and a ' +
        'worse one. `auditChecksum` hashes the row and `verify` recomputes from the STORED row, ' +
        'so a value bounded after the hash is a row whose checksum covers text that is no longer ' +
        'in the column: every truncated row reports as a chain break, and audit verify goes red ' +
        'on a deployment where nothing is wrong. A guard that reports tampering over a long ' +
        'diagnostic string is worse than one that reports nothing, because it is the signal ' +
        'somebody is supposed to trust.',
      severity: 'medium',
      reviewed: '2026-11-12',
      closedBy: 'ed72391',
    },
  ],
  'D4-I4': [
    {
      id: 'mut.ai_d4_i4_tool_summary_truncated_behind_a_cast',
      pattern: 'D4-I4',
      location: 'packages/ai/src/gateway/tool_gate.ts',
      anchor: "  if (verdict.kind === 'whole') return verdict.text\n",
      replacement:
        "  if (verdict.kind === 'whole') return verdict.text\n" +
        "  if (verdict.reason === 'over_bound') {\n" +
        '    return String(text).slice(0, AI_TOOL_ARGS_SUMMARY_MAX_CHARS) as WholeHumanText\n' +
        '  }\n',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-invariant-17.mjs',
        auditor: 'checkNoForeignCast',
      },
      why:
        'THE PLANT THE TYPE CANNOT REFUSE, which is the only reason this invariant has a scan at ' +
        'all. Returning a shortened string does not compile, measured against three spellings; ' +
        'returning a shortened string THROUGH A CAST compiles cleanly and restores the exact ' +
        'defect, a person shown a sentence cut off mid-clause and asked to authorize the ' +
        'mutation it describes. Every brand has this hole and the rule is what closes it: the ' +
        'claim `WholeHumanText` makes is that the text reached its reader entire, and a cast ' +
        'makes that claim without checking it.',
      severity: 'low',
      reviewed: '2026-11-12',
      closedBy: '4e915bf',
    },
    {
      id: 'mut.ai_d4_i4_mint_shortens_instead_of_refusing',
      pattern: 'D4-I4',
      location: 'packages/ai/src/gateway/tool_gate.ts',
      anchor: '  const verdict = boundedHumanText(text)\n',
      replacement:
        '  const verdict = boundedHumanText(\n' +
        "    typeof text === 'string' ? text.slice(0, AI_TOOL_ARGS_SUMMARY_MAX_CHARS) : text\n" +
        '  )\n',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner refuses this and none should: shortening the INPUT before the mint is ' +
          'indistinguishable, to any source rule, from passing a value that happens to fit. ' +
          'The oracle is ' +
          '`security_human_text_whole_or_refused.spec.ts`, whose over-bound row reddens because ' +
          'the refusal never fires, and it is the subtlest of the three plants here: the brand ' +
          'is intact, the cast rule is satisfied, the types all hold, and the person is still ' +
          'shown half a sentence. What the type buys is that the shortening has to be written ' +
          'somewhere a reader can see it, not that nobody can write it.',
      },
      why:
        'The defect moved one line UP, which is the most likely way somebody restores it while ' +
        'believing they are respecting the invariant: feed the mint something that fits and it ' +
        'answers `whole` honestly. The brand says the text reached its reader entire and that ' +
        'stays true; what stops being true is that the text is the one the host wrote. It is ' +
        'the honest limit of a brand on a string and the reason the acceptance rows assert the ' +
        'REFUSAL rather than the length.',
      severity: 'low',
      reviewed: '2026-11-12',
      closedBy: '4e915bf',
    },
  ],
  'D4-I5': [
    {
      id: 'mut.ai_d4_i5_indeterminate_writes_a_definite_failure',
      pattern: 'D4-I5',
      location: 'packages/ai/src/services/tool_executor.ts',
      anchor: "  indeterminate: 'none',",
      replacement: "  indeterminate: 'fail',",
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner refuses this and none should: which ledger action an outcome maps to is a ' +
          'row in a table, and a scan asserting the value of a table entry is the table. The ' +
          "oracle is `behavior_tool_executor.spec.ts`'s `an ABORTED handler writes NO definite " +
          'verdict`, watched going red. That row needed a LEDGER WIRED to exist at all, which is ' +
          'why the shipped suite could not see this: its one timeout test drove a read tool.',
      },
      why:
        'The shipped behaviour, restored in one word. A handler the composed signal aborted is ' +
        'still running DETACHED and may yet write, so a row saying `failed` is a durable record ' +
        'asserting more than the code knows, in the one direction that costs money: the human ' +
        'who is told the mutation failed retries it, and that is the double execution this ' +
        'corpus exhibits. The fence stops the package re-running the effect; it cannot stop a ' +
        'person acting on a record that lies.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: 'b2c839a',
    },
    {
      id: 'mut.ai_d4_i5_not_started_becomes_unknown',
      pattern: 'D4-I5',
      location: 'packages/ai/src/services/tool_executor.ts',
      anchor: "  not_started: 'fail',",
      replacement: "  not_started: 'none',",
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `a handler that NEVER RAN writes a definite failure, because that is ' +
          'knowable`, watched going red. It is the row that stops the repair from ' +
          'OVER-CORRECTING, and that is why this mutant is here rather than only its opposite: ' +
          "a fix that made every abort indeterminate passes the sibling mutant's oracle and " +
          'loses this one, leaving a row at `claimed` for an effect nobody attempted, which no ' +
          'sweep can ever resolve.',
      },
      why:
        'THE PLAUSIBLE OVER-CORRECTION, which is a different defect from the one D4-I5 repairs ' +
        'and is reached by believing harder in the same idea. An abort that arrives BEFORE the ' +
        'handler is called is a knowable did-not-run: the signal was already aborted, the ' +
        'handler was never invoked, nothing can have happened. Recording a definite failure ' +
        "there is honest and is today's behaviour kept on purpose. Declining to record it " +
        'converts a resolvable row into a permanent unknown.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: 'b2c839a',
    },
    {
      id: 'mut.ai_d4_i5_pre_effect_refusal_for_a_post_effect_failure',
      pattern: 'D4-I5',
      location: 'packages/ai/src/services/action_ledger.ts',
      // Two spaces of indent, not four: prettier reflowed the `Record`'s annotation onto its own
      // line when the union got long, which pulled the whole literal left. Caught by rule 1
      // refusing the anchor rather than by reading the file.
      anchor: "  settle: 'tool_action_indeterminate',",
      replacement: "  settle: 'tool_action_unavailable',",
      caughtBy: {
        kind: 'none',
        ticket:
          "The oracle is `security_action_ledger_at_most_once.spec.ts`'s settle row, which " +
          'PINNED this defect before being rewritten and now asserts the code, the ' +
          'retryability, and that the pre-effect advice does not appear in a post-effect ' +
          'message. Watched going red. No scanner holds it because the mechanism is a `Record` ' +
          'over the closed stage vocabulary, which the compiler already holds.',
      },
      why:
        'One retryable code for all four ledger stages, which is what shipped. Three of the ' +
        'four mean nothing ran and the advice "retry once the store recovers" is true and ' +
        'useful. `settle` means the effect ALREADY RAN and only its record failed, so the same ' +
        'advice invites a client to perform the mutation a second time, and the retryable ' +
        'classification means an automated client takes it without asking anybody. The two ' +
        'codes sit adjacent in `AI_ERROR_CODES` and classify oppositely, which is the same ' +
        'shape the two confirmation codes one line above already have.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: 'b2c839a',
    },
  ],
} as const satisfies Readonly<Record<string, readonly [Mutant, ...Mutant[]]>>
