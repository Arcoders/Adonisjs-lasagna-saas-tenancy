#!/usr/bin/env node
// check-ai-host-seams-raced: Q6's derived corpus, which is the half that is not crude.
//
// Q6 of `08-cost-quota.md` (D5-I6): "Every host callback this package awaits has a deadline signal
// IN ITS SIGNATURE, and the set of host callbacks is derived from the config types rather than
// remembered."
//
// THE DEFECT WAS A CONVENTION, NOT A MISSING WRAPPER. Racing a host callback was opt-in by
// remembering to add a `*TimeoutMs` field beside it, and three separate findings in the audit each
// claimed to be "the only unraced host seam", which is what a per-claim panel looks like from the
// outside. So the invariant is not "wrap the price book". It is that the ENUMERATION stops being
// something somebody holds in their head.
//
//   1. EVERY FUNCTION-TYPED FIELD OF A HOST-CONFIG INTERFACE IS IN `HOST_CALLBACKS`, in both
//      directions. A field the config grows tomorrow is a red build until somebody classifies it,
//      and a row whose field is gone is red too, because a table that still names a seam nobody
//      can configure describes a package that no longer exists.
//
//      THE CORPUS IS DERIVED AND THE DERIVATION HAS A HOLE IT DECLARES. A field's type may be a
//      name IMPORTED from another module, and whether that name is a function is not visible in
//      `define_config.ts`. One hop is resolved, through the relative import map, which covers every
//      such field in the tree today. A name that resolves no further is reported as UNDECIDABLE
//      rather than assumed either way, and an undecidable field needs a row like any other. That is
//      the difference between a scan that is honest about its reach and one that quietly answers
//      "not a callback" to everything it cannot read.
//
//   2. A ROW SAYS WHETHER THE SEAM IS RACED, AND AN UNRACED ONE CARRIES ITS OWNER. Four rows are
//      `raced: false` with a ticket naming the rail that closes them, which is the point of the
//      scan rather than a failure of it: Q6's own honesty bound says the derived half makes the
//      omission LOUD rather than closing it. A row with `raced: false` and no ticket is red.
//
//   3. THE PRICE BOOK IS ACTUALLY RACED, and this rule is DECLARED CRUDE. It is a proximity read
//      over the comment-stripped source of the one file I10 already proves is the only
//      `.priceBook(` caller: every call must sit inside a `raceDeadline(` and the file must compose
//      a deadline from the configured timeout. A future author can hold a signal and still `await`
//      bare, and nothing here would see it. What is not crude is rule 1.
//
// WHAT THIS CANNOT DO, in those words. It cannot tell whether a host callback's signal is honoured
// by the host, which nothing inside this process can: racing frees the request, the connection and
// the liveness handle, and `host_deadline.ts`'s own docblock says it cannot stop code that is
// already running. It cannot see a callback a host passes somewhere other than through
// `config.ai`. And rule 3 is one file deep by design, because I10 is what makes that file the only
// one worth reading.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner reads the real files.

import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module every host callback is declared on. */
export const CONFIG_MODULE = 'packages/ai/src/config/define_config.ts'

/** The one file that may call the price book, which I10's scan is what proves. */
export const PRICE_BOOK_CALLER = 'packages/ai/src/cost/cost_gate.ts'

/**
 * Every function-typed field a host may configure, and what races it.
 *
 * `raced: true` means a deadline bounds the await. `raced: false` means nothing does, and the
 * `ticket` names who closes it; those rows are the enumeration doing its job, not a gate being
 * lenient. `kind: 'not-awaited'` is for a callback this package calls synchronously or hands
 * straight to another seam, where a deadline would bound nothing.
 */
export const HOST_CALLBACKS = Object.freeze({
  // Mechanism A, `composeDeadlineSignal` plus `raceDeadline`, with the file that does it named so a
  // reader can check rather than believe. Mechanism B is a hand-rolled `Promise.race`, which two
  // seams use for reasons of their own. `not-awaited` means nothing waits on the answer, so a
  // deadline would bound nothing. `none` is awaited and unbounded, and carries the rail that closes
  // it: those rows are the enumeration doing its job, not this gate being lenient.
  'AICostConfig.priceBook': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/cost/cost_gate.ts',
    why: "Q6's own subject, raced against `cost.priceBookTimeoutMs` at the gate's await and inside `resolveModelPriceVerdict`, which the router's budget filter probes once per candidate.",
  },
  'AIModelsConfig.catalog': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/egress/model_catalog.ts',
    why: 'Raced against `models.resolverTimeoutMs`. It runs before a model is chosen, so an unbounded one is a held connection for a request that may end in a refusal. An OBJECT seam with a `resolve` method rather than a function-typed field, which is the shape this scan had to learn to see.',
  },
  'AIVisionConfig.preparer': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/images/image_prepare.ts',
    why: 'Raced against `vision.prepareTimeoutMs`. Another object seam.',
  },
  'AIDocumentsConfig.paginator': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/extraction/document_paginate.ts',
    why: 'Raced against the paginate deadline. Another object seam.',
  },
  'AIExtractConfig.parseOutput': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/extraction/structured_output.ts',
    why: 'Raced against `extract.parseTimeoutMs`.',
  },
  'AIExtractConfig.resolveReference': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/extraction/reference_gate.ts',
    why: 'Raced against `extract.referenceTimeoutMs`.',
  },
  'AIProviderCircuitConfig.rerouteResolver': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/egress/reroute_consent.ts',
    why: 'Raced. Consent is asked on the path where the preferred provider is already down, so the wait is paid exactly when the request can least afford it.',
  },
  'AIToolHostDefinition.handler': {
    mechanism: 'own-race',
    where: 'packages/ai/src/tools/tool_executor.ts',
    why: 'Bounded by `runWithAbort` over the executor\u2019s own abort controller rather than by `raceDeadline`, because the handler also has to be cancellable by the round and by the request, and D4 gave its elapsed time a brand so a settled row cannot report the gate\u2019s time as the handler\u2019s.',
  },
  'AIAuditReplicationConfig.sink': {
    mechanism: 'own-race',
    where: 'packages/ai/src/audit/ai_audit_replicator.ts',
    why: 'Bounded by a hand-rolled `Promise.race` against `AI_AUDIT_REPLICATION_TIMEOUT_MS`, off the request path, in a command that owns its own clock. Measured rather than assumed: the race is at `:198`.',
  },
  'AIAuditConfig.onAnomaly': {
    mechanism: 'not-awaited',
    why: 'Fire-and-forget notification on a path that has already decided. Nothing reads the answer, so a deadline would bound nothing.',
  },
  'AiConfig.resolvePrincipal': {
    mechanism: 'not-awaited',
    why: 'Synchronous by type: it reads the request context and returns a value, so there is no await to race.',
  },
  'AiConfig.redactOutput': {
    mechanism: 'not-awaited',
    why: 'Synchronous by type, returning `string | null`, applied to a chunk on its way out.',
  },
  'AIToolHostDefinition.summarizeArgs': {
    mechanism: 'not-awaited',
    why: 'Synchronous by type, and D4-I4 made its return a branded whole string rather than a timed one.',
  },
  'AIToolHostDefinition.parseInput': {
    mechanism: 'not-awaited',
    why: 'Synchronous by type.',
  },
  // The two rows below are the price of the reader being honest about its reach. Widening the
  // import map to see bare specifiers also made two DATA fields undecidable, because their types
  // come from the kernel and from AdonisJS and this scan reads neither. The header's own rule is
  // that an undecidable field needs a row, so they get one, and `not-a-callback` is a fifth
  // mechanism rather than a silent skip: a field nobody can read is a judgement somebody made,
  // and a judgement recorded as an exemption list is the thing S5 forbids.
  'ToolContext.tenant': {
    mechanism: 'not-a-callback',
    why: "The resolved tenant row, `TenantModelContract` from the kernel's `/types`. A data field on the argument object a tool handler is given, not a callback: there is nothing here for a deadline to bound.",
  },
  'ToolContext.ctx': {
    mechanism: 'not-a-callback',
    why: "The request context, `HttpContext` from AdonisJS. The same judgement as the row above and for the same reason: it is what the handler is given, not something this package calls.",
  },
  'AiConfig.residency': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/runtime/host_seam.ts',
    why: "W4 closed it. Raced against `residencyResolverTimeoutMs` inside `callHostSeam`, which is the only door a seam can be run through, and memoized per request so the three resolver calls the chat re-route path used to make are one. Not raced at the gate, deliberately: the gate is one of eleven call sites and a race at each of them is the convention this invariant replaced.",
  },
  'AiConfig.authorizeAIAccess': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/runtime/host_seam.ts',
    why: "Deferral U1 of `11-host-seams.md`, which named no owner at all, closed by W4 because its declaration site is `AiConfig` itself and that is W4's corpus. Raced against `accessAuthorizerTimeoutMs` through `askAuthorizer`, and a fired deadline is the 403 a throwing authorizer already produced.",
  },
  'AIAuditConfig.authorizeAudit': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/runtime/host_seam.ts',
    why: "The same type asked the same question at the third of three sites in one file, and a sibling NO deferral had filed, because the reader below could not see any of the three. Raced with `authorizeAIAccess` under one field, through one helper.",
  },
  'AIEmbeddingConfig.authorizeIngestion': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/runtime/host_seam.ts',
    why: "The second of the three, and the one whose call site had to grow the whole config rather than the embedding block, because the deadline lives on `AiConfig`. The compiler found both call sites; one of them had been hidden behind an `as never` in a spec and was silently finding no hook at all.",
  },
  'AIInjectionConfig.classifier': {
    mechanism: 'raceDeadline',
    where: 'packages/ai/src/runtime/host_seam.ts',
    why: "CLOSED BY B4 OF `13-config-boot.md`, field and race in one commit, which is the order this row's own ticket insisted on: a timeout field with no race is worse than no field, because the operator then believes the classifier is bounded. It was the last `mechanism: 'none'` row whose owner was the config rail. The repair is NOT the one B4 specifies: that invariant asks for a required `signal` on the classifier's third argument object, and the tree had since shipped something stronger, so the type became a `HostSeam` and `await classifier(...)` stopped compiling anywhere rather than only at the sites that forgot a property. The deadline is `config.ai.injection.classifierTimeoutMs`, clamped by `MAX_AI_INJECTION_CLASSIFIER_TIMEOUT_MS`, and the outcome reaches the gate as a four-member union, because `runHostCallback` separates a client hang-up from this seam running out of time and B4 folds those two into one.",
  },
  'AICompanionConfig.authorizeHandoff': {
    mechanism: 'none',
    ticket:
      "`14-companion.md`'s rail owns it. Its signature already carries a `signal` that no caller composes, which is the shape Q6 makes visible rather than the shape it closes.",
    why: 'Awaited, unbounded, owned by the companion rail.',
  },
  'AIRetrievalConfig.retrievalFilter': {
    mechanism: 'none',
    ticket:
      "FOLDED INTO Q6 by the user's decision of 2026-11-18, which reverses this rail's known-uncaught row. What separates it from `authorizeAIAccess` is structural and is the reason the fold was recommended: it is a member of a NESTED host-config interface, which only Q6's wider corpus reaches. The cost is that this row is red with this rail's name on it rather than silent with nobody's.",
    why: 'Awaited on the retrieval path, unbounded. Q6 owns it and has not closed it.',
  },
  'AIToolsConfig.resolveTools': {
    mechanism: 'none',
    ticket:
      'FOLDED INTO Q6 by the same decision and for the same structural reason, a member of a nested interface. It is awaited once per round before any tool is advertised, so a resolver that hangs holds the whole loop.',
    why: 'Awaited, unbounded, this rail now owns the ticket.',
  },
  'AIToolsConfig.authorizeTool': {
    mechanism: 'none',
    ticket:
      'FOLDED INTO Q6 by the same decision. It is the default-deny authorization seam, awaited per tool call, so an unbounded one holds a round that has already been admitted.',
    why: 'Awaited, unbounded, this rail now owns the ticket.',
  },
})

/** Strip block and line comments, so prose is never a finding and never a subject. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * The type aliases in one source whose right-hand side is a function type.
 *
 * The body runs to the next top-level declaration, NOT to the next `;` and not to the next line
 * beginning with `}`. Both shorter readings were tried and both lost real aliases: an inline object
 * parameter carries semicolons between its members (`lookup: { readonly provider: string; ... }`),
 * and such a parameter's closing brace starts its own line (`}) => boolean`), so stopping at either
 * cuts the body off before the `=>` that makes it a function.
 */
export function functionAliases(source) {
  const lines = stripComments(source).split('\n')
  const found = new Set()
  let at = 0
  while (at < lines.length) {
    const head = /^export type (\w+)(?:<.*>)?\s*=(.*)$/.exec(lines[at])
    if (head === null) {
      at += 1
      continue
    }
    const body = [head[2]]
    let next = at + 1
    while (next < lines.length && !/^(export |declare )/.test(lines[next])) {
      body.push(lines[next])
      next += 1
    }
    if (body.join(' ').includes('=>')) found.add(head[1])
    at = next
  }
  // AN OBJECT SEAM IS A HOST CALLBACK TOO, AND MISSING THAT WAS THIS SCAN'S OWN FIRST DEFECT.
  // Written to find function types only, the derivation saw 16 fields and silently dropped six
  // raced ones: `models.catalog`, `vision.preparer`, `extract.paginator`, `extract.parser` and the
  // two extract rules are declared as INTERFACES carrying a method plus a `contractVersion`, which
  // is this package's own shape for a versioned seam. A field whose type is one of those is a host
  // callback by every reading that matters, and a rule that cannot see one would have let the next
  // object seam ship unclassified, which is the exact failure Q6 exists to prevent.
  //
  // So a declaration is a seam when it carries a bare call signature, `(args): R`, or a method,
  // `name(args): R`. Conservative in the safe direction on purpose: a data interface that grows a
  // method becomes a row somebody has to write, and writing one costs a sentence.
  const bare = stripComments(source)
  const blocks = bare.matchAll(/export interface (\w+)[^{]*\{([\s\S]*?)\n\}/g)
  for (const block of blocks) {
    const members = block[2]
    if (/^\s{2}(?:readonly\s+)?\(/m.test(members) || /^\s{2}\w+\s*\(/m.test(members)) {
      found.add(block[1])
    }
  }
  // A LOCAL ALIAS MAY NAME ANOTHER LOCAL ALIAS, which W4 made true of the two that matter:
  // `ResidencySeam = HostSeam<...>` and `TenantAccessSeam = HostSeam<...>`, where `HostSeam`
  // is itself a union of two aliases and only the innermost one carries a `=>`. A one-level
  // read lost all four fields that use them, and lost them SILENTLY in the direction that
  // empties the corpus, which is the same failure the bare-specifier hole had. So the walk is
  // transitive, to a fixed point, and a cycle cannot extend it because a name already in the
  // set is never re-examined.
  const aliasBodies = new Map()
  let at2 = 0
  const lines2 = bare.split('\n')
  while (at2 < lines2.length) {
    const head = /^export type (\w+)(?:<.*>)?\s*=(.*)$/.exec(lines2[at2])
    if (head === null) {
      at2 += 1
      continue
    }
    const body = [head[2]]
    let next = at2 + 1
    while (next < lines2.length && !/^(export |declare )/.test(lines2[next])) {
      body.push(lines2[next])
      next += 1
    }
    aliasBodies.set(head[1], body.join(' '))
    at2 = next
  }
  let grew = true
  while (grew) {
    grew = false
    for (const [name, body] of aliasBodies) {
      if (found.has(name)) continue
      for (const other of body.matchAll(/\b([A-Z]\w*)\b/g)) {
        if (found.has(other[1])) {
          found.add(name)
          grew = true
          break
        }
      }
    }
  }
  return found
}

/**
 * Declarations in the config module that are the SEAM VOCABULARY rather than a host's config.
 *
 * `HostSeamRunner` carries a `run` method, so the reader above correctly calls it seam-shaped,
 * and `interfaceFields` then offers `HostSeamRunner.run` as a host-config field needing a row.
 * It is not one: it is the shape a host callback is DECLARED with, one level up from any
 * particular callback, and a row for it would name a seam nobody can configure. Declared here
 * rather than skipped by a name pattern, so a second vocabulary interface with a method is a red
 * run until somebody says which it is.
 */
export const SEAM_VOCABULARY = Object.freeze({
  HostSeamRunner: 'The object arm of `HostSeam`, not a configurable seam: it is what a seam IS.',
})

/**
 * The import map of one source: every imported name to the specifier it came from.
 *
 * IT USED TO READ RELATIVE SPECIFIERS ONLY, AND THAT WAS A HOLE THIS SCAN DECLARED IT DID NOT
 * HAVE. The header promises that a type name it cannot read is reported as UNDECIDABLE rather
 * than assumed either way, and for a name imported from a BARE specifier the caller silently
 * took the other branch and answered "not a callback". Measured on 2026-11-20, while W4 was
 * being built: `AiConfig.authorizeAIAccess`, `AIAuditConfig.authorizeAudit` and
 * `AIEmbeddingConfig.authorizeIngestion` were all typed `TenantAccessAuthorizer`, imported from
 * the kernel's `@adonisjs-lasagna/sol/types`, and all three were awaited bare at three sites in
 * one file. The enumeration that exists so that no host callback ships unclassified was green
 * over three of them, and one was `11-host-seams.md`'s deferral U1.
 *
 * Every specifier is captured now. A relative one is read; a bare one cannot be, so the caller
 * reports it undecidable and it needs a row like any other.
 */
export function importedFrom(source) {
  const map = new Map()
  for (const hit of stripComments(source).matchAll(
    /import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+'([^']+)'/g
  )) {
    for (const name of hit[1].split(',')) {
      const bare = name.replace(/\btype\b/, '').trim()
      if (bare.length > 0) map.set(bare, hit[2])
    }
  }
  return map
}

/**
 * Every field of every exported interface, as `{ iface, field, line, type }`.
 *
 * A field's type is read across continuation lines, because an inline function type spans several
 * and a one-line read would call it something else.
 */
export function interfaceFields(source) {
  const lines = stripComments(source).split('\n')
  const rows = []
  let iface = null
  let at = 0
  while (at < lines.length) {
    const open = /^export interface (\w+)/.exec(lines[at])
    if (open !== null) {
      iface = open[1]
      at += 1
      continue
    }
    if (/^\}/.test(lines[at])) {
      iface = null
      at += 1
      continue
    }
    const field = iface === null ? null : /^ {2}(?:readonly\s+)?(\w+)\??\s*:\s*(.+?)$/.exec(lines[at])
    if (field === null) {
      at += 1
      continue
    }
    const text = [field[2]]
    let next = at + 1
    // A type spills over while the lines are deeper-indented OR close a bracket this type
    // opened: `  ) => void` sits at two spaces and is still part of the field above it, which a
    // depth-only rule cut off before the `=>` that makes the field a callback.
    while (
      next < lines.length &&
      (/^ {4}\S/.test(lines[next]) || /^ {2}[)}\]]/.test(lines[next])) &&
      !/^ {2}(?:readonly\s+)?\w+\??\s*:/.test(lines[next])
    ) {
      text.push(lines[next])
      next += 1
    }
    rows.push({
      iface,
      field: field[1],
      line: at + 1,
      type: text.map((line) => line.trim()).join(' '),
    })
    at = next
  }
  return rows
}

/**
 * Rule 1: the derived corpus and the table agree, in both directions.
 *
 * `read` resolves a relative specifier to a source, or returns `null`. The runner reads the disk;
 * the self-test hands over a map, which is what keeps this auditor pure.
 */
export function checkCorpusIsDeclared(configSource, read, table = HOST_CALLBACKS) {
  const problems = []
  const local = functionAliases(configSource)
  const imports = importedFrom(configSource)
  const resolved = new Map()
  const derived = new Set()
  const undecidable = []

  for (const row of interfaceFields(configSource)) {
    if (Object.hasOwn(SEAM_VOCABULARY, row.iface)) continue
    const key = `${row.iface}.${row.field}`
    const base = row.type.replace(/[|?\s,<].*$/, '')
    if (row.type.includes('=>')) {
      derived.add(key)
      continue
    }
    if (local.has(base)) {
      derived.add(key)
      continue
    }
    const from = imports.get(base)
    if (from === undefined) continue
    if (!resolved.has(from)) resolved.set(from, from.startsWith('.') ? read(from) : null)
    const source = resolved.get(from)
    if (source === null || source === undefined) {
      // One hop and no further. Reported rather than assumed, because "not a callback" is the
      // answer that makes this scan decorative.
      undecidable.push({ key, base, from, line: row.line })
      continue
    }
    if (functionAliases(source).has(base)) derived.add(key)
  }

  for (const row of undecidable) {
    if (!Object.hasOwn(table, row.key)) {
      problems.push(
        `${CONFIG_MODULE}:${row.line}: \`${row.key}\` has type \`${row.base}\`, imported from ` +
          `'${row.from}', which this scan cannot read, so whether it is a host callback is ` +
          'UNDECIDABLE here. Give it a row in HOST_CALLBACKS, even one saying it is not a callback.'
      )
    }
  }

  for (const key of derived) {
    if (!Object.hasOwn(table, key)) {
      problems.push(
        `${CONFIG_MODULE}: \`${key}\` is a function-typed host-config field with no row in ` +
          'HOST_CALLBACKS. Every host callback is classified before it ships: raced, not awaited, ' +
          'or unraced with a ticket naming the rail that closes it.'
      )
    }
  }

  const known = new Set([...derived, ...undecidable.map((row) => row.key)])
  for (const key of Object.keys(table)) {
    if (!known.has(key)) {
      problems.push(
        `HOST_CALLBACKS names \`${key}\`, which is not a function-typed field of any host-config ` +
          'interface. Either it was renamed, in which case the row follows it, or it is gone, in ' +
          'which case delete the row: a table naming a seam nobody can configure describes a ' +
          'package that no longer exists.'
      )
    }
  }

  return problems
}

/** Rule 2: an unraced row names who closes it. */
export function checkUnracedRowsHaveOwners(table = HOST_CALLBACKS) {
  const problems = []
  const mechanisms = ['raceDeadline', 'own-race', 'not-awaited', 'none', 'not-a-callback']
  for (const [key, row] of Object.entries(table)) {
    if (!mechanisms.includes(row.mechanism)) {
      problems.push(
        `HOST_CALLBACKS['${key}'] declares mechanism ${JSON.stringify(row.mechanism)}, which is ` +
          `not one of ${mechanisms.join(', ')}. The row says nothing about the thing this scan ` +
          'exists to enumerate.'
      )
      continue
    }
    if (row.mechanism === 'none' && (typeof row.ticket !== 'string' || row.ticket.trim().length < 40)) {
      problems.push(
        `HOST_CALLBACKS['${key}'] is unbounded and carries no ticket. An unraced seam with no ` +
          'owner is the convention this invariant replaced, written down.'
      )
    }
    if (
      (row.mechanism === 'raceDeadline' || row.mechanism === 'own-race') &&
      (typeof row.where !== 'string' || row.where.length === 0)
    ) {
      problems.push(
        `HOST_CALLBACKS['${key}'] claims to be raced and does not say WHERE, so a reader has to ` +
          'take it on trust.'
      )
    }
    if (typeof row.why !== 'string' || row.why.trim().length < 20) {
      problems.push(`HOST_CALLBACKS['${key}'] has no readable \`why\`.`)
    }
  }
  return problems
}

/** Rule 3, declared crude: the price book is raced where it is called. */
export function checkPriceBookIsRaced(callerSource) {
  const problems = []
  const bare = stripComments(callerSource)
  const calls = [...bare.matchAll(/\.priceBook\s*\(/g)]
  if (calls.length === 0) {
    problems.push(
      `${PRICE_BOOK_CALLER}: no \`.priceBook(\` call at all. This rule was written for the one ` +
        'file I10 proves is the only caller, so an empty subject means the rule is watching the ' +
        'wrong file rather than that nothing is wrong.'
    )
    return problems
  }
  if (!COMPOSING_SPELLINGS.some((spelling) => spelling.test(bare))) {
    problems.push(
      `${PRICE_BOOK_CALLER}: calls the price book and never composes a deadline. Racing is what ` +
        'makes the required signal worth more than a parameter nobody fires.'
    )
  }
  for (const call of calls) {
    // The proximity read: the enclosing expression must be a racing call opened within the
    // preceding few lines. Crude, and declared so in the header.
    const before = bare.slice(Math.max(0, call.index - 400), call.index)
    if (!RACING_SPELLINGS.some((spelling) => new RegExp(spelling.source + '[\\s\\S]*$').test(before))) {
      const line = bare.slice(0, call.index).split('\n').length
      problems.push(
        `${PRICE_BOOK_CALLER}:${line}: this \`.priceBook(\` is not inside a racing call ` +
          `(${RACING_NAMES.join(' or ')}). A host callback that ignores its signal still cannot ` +
          'hold the request open only if the wait is raced; a bare await is a promise that the ' +
          'host behaves.'
      )
    }
  }
  return problems
}

/**
 * The names that mean "this wait is raced".
 *
 * TWO SPELLINGS AND NOT ONE, and the second was added by X2 rather than by a refactor, which is
 * the distinction that matters here. This rule pinned the literal `raceDeadline(`, and X2 made
 * `raceDeadline` module-private inside `host_deadline.ts` and put the race behind
 * `runHostCallback`, so the rule went red at two call sites over code that is strictly STRONGER
 * than what it was written for: the race can no longer be forgotten by a caller, because there is
 * no longer a caller that assembles it.
 *
 * That is the failure D4 measured in two guards of this bundle and recorded in the project's own
 * notes: a rule that pins a SPELLING goes red over a refactor while the invariant it names stays
 * true. It is kept as a spelling list rather than rewritten into an import-graph question because
 * the subject is one file and one call, and a list of two names that has to be edited when the
 * seam moves is honest about being a list; what it must not do is name only the older one.
 */
const RACING_SPELLINGS = [/raceDeadline\s*\(/, /runHostCallback\s*\(/]

/** The same, for the message, so a reader is told what would have satisfied the rule. */
const RACING_NAMES = ['raceDeadline(', 'runHostCallback(']

/**
 * The names that mean "this file composes a deadline at all".
 *
 * A SEPARATE LIST FROM THE ONE ABOVE, and the first version of this edit conflated them, which
 * the suite caught: composing and racing are two properties, and the fixture that proves it is
 * `raceDeadline(...)` with no composition anywhere, which must stay a finding. They coincide for
 * `runHostCallback`, because it does both in one call, and that is precisely why it appears in
 * both lists rather than why the lists can be one.
 */
const COMPOSING_SPELLINGS = [/composeDeadlineSignal\s*\(/, /runHostCallback\s*\(/]

/** Every rule, given the two sources and a reader for one-hop imports. */
export function auditHostSeams(configSource, callerSource, read) {
  return [
    ...checkCorpusIsDeclared(configSource, read),
    ...checkUnracedRowsHaveOwners(),
    ...checkPriceBookIsRaced(callerSource),
  ]
}

function run() {
  const configPath = join(repoRoot, CONFIG_MODULE)
  const callerPath = join(repoRoot, PRICE_BOOK_CALLER)
  for (const path of [configPath, callerPath]) {
    if (!existsSync(path)) {
      console.error(`check-ai-host-seams-raced: ${path} is missing, so this scan has no subject.`)
      process.exit(1)
    }
  }
  const read = (specifier) => {
    const resolved = join(dirname(configPath), specifier.replace(/\.js$/, '.ts'))
    return existsSync(resolved) ? readFileSync(resolved, 'utf8') : null
  }
  const configSource = readFileSync(configPath, 'utf8')
  const problems = auditHostSeams(configSource, readFileSync(callerPath, 'utf8'), read)
  const rows = Object.values(HOST_CALLBACKS)
  const count = (mechanism) => rows.filter((row) => row.mechanism === mechanism).length
  console.log(
    `check-ai-host-seams-raced: ${rows.length} declared host callback(s), ` +
      `${count('raceDeadline')} raced by deadline, ${count('own-race')} by their own race, ` +
      `${count('not-awaited')} not awaited, ${count('none')} unbounded with a ticket, ` +
      `${count('not-a-callback')} declared not a callback.`
  )
  if (problems.length > 0) {
    console.error(
      `check-ai-host-seams-raced: ${problems.length} Q6 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    'check-ai-host-seams-raced: OK (every function-typed host-config field is classified, every ' +
      'unraced one names its owner, and the price book is raced where it is called).'
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (name, ok) => {
    if (ok) pass += 1
    else {
      fail += 1
      console.error(`  FAIL ${name}`)
    }
  }
  const noRead = () => null

  // --- the readers ------------------------------------------------------------------------------
  check(
    'alias: an inline function type is one',
    functionAliases('export type F = (a: number) => void\n').has('F')
  )
  check(
    'alias: a semicolon inside an object PARAMETER does not end the body',
    functionAliases(
      'export type P = (\n  t: T,\n  lookup: { readonly a: string; readonly b: string }\n) => number\n'
    ).has('P')
  )
  check(
    "alias: a parameter's closing brace at the start of a line does not end the body",
    functionAliases(
      'export type A = (options: {\n  readonly x: string\n}) => boolean | Promise<boolean>\n'
    ).has('A')
  )
  check(
    'alias: a plain object type is not a function',
    !functionAliases('export type O = {\n  readonly a: string\n}\n').has('O')
  )
  check(
    'alias: a callable interface is a function type',
    functionAliases('export interface C {\n  (a: number): string\n}\n').has('C')
  )
  check(
    'alias: a comment naming => is not a function type',
    !functionAliases('/** a => b */\nexport type O = {\n  readonly a: string\n}\n').has('O')
  )
  // THIS CASE USED TO PIN THE HOLE. It asserted `!map.has('C')`, that a name imported from a
  // bare specifier is absent from the map, which is what let the caller answer "not a callback"
  // to three real host authorizers for as long as this scan has existed. Both are mapped now and
  // the caller decides: a relative one is read, a bare one is undecidable.
  check(
    'imports: every specifier is mapped, relative and bare alike',
    (() => {
      const map = importedFrom(
        "import type { A, B } from './x.js'\nimport type { C } from '@scope/pkg'\n"
      )
      return (
        map.get('A') === './x.js' && map.get('B') === './x.js' && map.get('C') === '@scope/pkg'
      )
    })()
  )
  check(
    'alias: a GENERIC head is read, which W4 is why',
    functionAliases(
      "export type F<A extends readonly unknown[], R> = (\n  ...args: A\n) => R\n"
    ).has('F')
  )
  check(
    'alias: a chain of aliases reaches the one that carries the arrow',
    (() => {
      const found = functionAliases(
        "export type Fn<A, R> = (a: A) => R\n" +
          "export type Seam<A, R> = { readonly run: (a: A) => R } | Fn<A, R>\n" +
          "export type Mine = Seam<string, number>\n"
      )
      return found.has('Fn') && found.has('Seam') && found.has('Mine')
    })()
  )
  check(
    'corpus: a bare-specifier type is UNDECIDABLE and needs a row',
    checkCorpusIsDeclared(
      "import type { Foreign } from '@scope/pkg'\n" +
        "export interface AiConfig {\n  hook?: Foreign\n}\n",
      noRead,
      {}
    ).some((problem) => problem.includes('UNDECIDABLE'))
  )
  check(
    'corpus: the seam vocabulary is not a host-config interface',
    checkCorpusIsDeclared(
      "export interface HostSeamRunner<A, R> {\n  readonly run: (a: A) => R\n}\n",
      noRead,
      {}
    ).length === 0
  )
  check(
    'imports: an inline `type` qualifier is stripped',
    importedFrom("import { type A, b } from './x.js'\n").get('A') === './x.js'
  )
  check(
    'fields: a type spilling over lines is read whole',
    (() => {
      const rows = interfaceFields(
        'export interface I {\n  f: (\n    a: number\n  ) => void\n  g: string\n}\n'
      )
      return rows.length === 2 && rows[0].type.includes('=>') && rows[1].type === 'string'
    })()
  )
  check(
    'fields: a nested interface closes at its own brace',
    (() => {
      const rows = interfaceFields('export interface A {\n  x: string\n}\nconst y = 1\n')
      return rows.length === 1 && rows[0].iface === 'A'
    })()
  )

  // --- rule 1 -----------------------------------------------------------------------------------
  const clean = 'export interface AICostConfig {\n  priceBook: ModelPriceResolver\n}\n'
  const withAlias =
    'export type ModelPriceResolver = (t: T, l: L, d: D) => P\n' +
    'export interface AICostConfig {\n  priceBook: ModelPriceResolver\n}\n'
  check(
    '1 a declared callback passes',
    checkCorpusIsDeclared(withAlias, noRead, { 'AICostConfig.priceBook': {} }).length === 0
  )
  check(
    '1 an OBJECT seam with a method is a callback too',
    checkCorpusIsDeclared(
      'export interface Seam {\n  resolve(r: R): Promise<X>\n}\n' +
        'export interface AIModelsConfig {\n  catalog: Seam\n}\n',
      noRead,
      {}
    ).length === 1
  )
  check(
    '1 a data interface with no member signature is not a callback',
    checkCorpusIsDeclared(
      'export interface Plain {\n  readonly a: string\n}\n' +
        'export interface AIModelsConfig {\n  thing: Plain\n}\n',
      noRead,
      {}
    ).length === 0
  )
  check(
    '1 an UNDECLARED inline callback is a finding',
    (() => {
      const problems = checkCorpusIsDeclared(
        'export interface AINewConfig {\n  onThing: (a: number) => void\n}\n',
        noRead,
        {}
      )
      return problems.length === 1 && problems[0].includes('AINewConfig.onThing')
    })()
  )
  check(
    '1 a non-function field is not a subject',
    checkCorpusIsDeclared('export interface AINewConfig {\n  size: number\n}\n', noRead, {})
      .length === 0
  )
  check(
    '1 an IMPORTED type this scan cannot read is UNDECIDABLE, not assumed',
    (() => {
      const problems = checkCorpusIsDeclared(
        "import type { Mystery } from './nowhere.js'\n" +
          'export interface AINewConfig {\n  thing: Mystery\n}\n',
        noRead,
        {}
      )
      return problems.length === 1 && problems[0].includes('UNDECIDABLE')
    })()
  )
  check(
    '1 one hop resolves an imported function type',
    (() => {
      const problems = checkCorpusIsDeclared(
        "import type { Far } from './far.js'\n" +
          'export interface AINewConfig {\n  thing: Far\n}\n',
        () => 'export type Far = (a: number) => void\n',
        {}
      )
      return problems.length === 1 && problems[0].includes('AINewConfig.thing')
    })()
  )
  check(
    '1 one hop that resolves a NON-function type reports nothing',
    checkCorpusIsDeclared(
      "import type { Far } from './far.js'\nexport interface AINewConfig {\n  thing: Far\n}\n",
      () => 'export type Far = { readonly a: string }\n',
      {}
    ).length === 0
  )
  check(
    '1 a row naming no field at all is a finding, which is the reverse direction',
    (() => {
      const problems = checkCorpusIsDeclared(clean, noRead, { 'AiConfig.gone': { raced: true } })
      return problems.length === 1 && problems[0].includes('AiConfig.gone')
    })()
  )

  // --- rule 2 -----------------------------------------------------------------------------------
  check('2 the shipped table passes', checkUnracedRowsHaveOwners().length === 0)
  check(
    '2 every unbounded row carries a ticket of real length',
    Object.values(HOST_CALLBACKS)
      .filter((row) => row.mechanism === 'none')
      .every((row) => row.ticket.length >= 40)
  )
  check(
    '2 every raced row says where',
    Object.values(HOST_CALLBACKS)
      .filter((row) => row.mechanism === 'raceDeadline' || row.mechanism === 'own-race')
      .every((row) => typeof row.where === 'string' && row.where.length > 0)
  )
  check(
    '2 an unknown mechanism is a finding',
    checkUnracedRowsHaveOwners({ 'A.b': { mechanism: 'maybe', why: 'twenty characters or so' } })
      .length === 1
  )
  check(
    '2 an unbounded row with no ticket is a finding',
    checkUnracedRowsHaveOwners({ 'A.b': { mechanism: 'none', why: 'twenty characters or so' } })
      .length === 1
  )
  check(
    '2 a raced row with no `where` is a finding',
    checkUnracedRowsHaveOwners({
      'A.b': { mechanism: 'raceDeadline', why: 'twenty characters or so' },
    }).length === 1
  )

  // --- rule 3 -----------------------------------------------------------------------------------
  const raced =
    'const { signal: deadline, dispose } = composeDeadlineSignal(input.signal, ms)\n' +
    'const r = await raceDeadline(\n  () => Promise.resolve(cost.priceBook(t, l, { signal: deadline })),\n  deadline,\n  "ai price book"\n)\n'
  check('3 a raced call passes', checkPriceBookIsRaced(raced).length === 0)
  check(
    '3 a bare await is a finding',
    (() => {
      const problems = checkPriceBookIsRaced(
        'const { signal: deadline } = composeDeadlineSignal(a, b)\nconst r = await cost.priceBook(t, l, { signal: deadline })\n'
      )
      return problems.length === 1 && problems[0].includes('not inside a racing call')
    })()
  )
  check(
    '3 no deadline composed at all is a finding',
    checkPriceBookIsRaced('const r = await raceDeadline(() => cost.priceBook(t, l, d), s, "x")\n')
      .length === 1
  )
  check(
    '3 NO call site at all is a finding rather than a pass',
    (() => {
      const problems = checkPriceBookIsRaced('const nothing = 1\n')
      return problems.length === 1 && problems[0].includes('watching the wrong file')
    })()
  )
  check(
    '3 a call named in a COMMENT is not a subject',
    checkPriceBookIsRaced('// cost.priceBook( is called below\nconst nothing = 1\n').length === 1
  )
  check(
    '3 TWO raced calls both pass',
    checkPriceBookIsRaced(raced + raced).length === 0
  )

  console.log(`check-ai-host-seams-raced self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
