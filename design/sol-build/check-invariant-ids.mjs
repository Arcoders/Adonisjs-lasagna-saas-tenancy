/**
 * Checks that every invariant ID in this bundle is well formed, unique, owned by the document its
 * family names, and that every reference to one resolves.
 *
 * WHY THIS EXISTS, MEASURED. The bundle used to assign IDs per document from one or two letters plus
 * a digit. Six were ambiguous: `B1`, `B2` and `B3` opened blocks in both `02-boundary.md` and
 * `17-background.md`, `C1`, `C2` and `C3` in both `04-crosswalk.md` and `11-config-boot.md`. The
 * bundle carried 706 references to an invariant ID in its prose, of which 78 named the document they
 * meant and 35 pointed at one of the six. `demand-coverage.map.json` worked around the collision by
 * keying on `<document>#<ID>`, which fixed the one table that noticed and nothing else.
 *
 * RULE 5 IS WHY THIS FILE IS WORTH MORE THAN THE RENAME. Nothing in this repository has ever checked
 * that a reference to an invariant resolves. `build-invariants.mjs` reads blocks and never reads
 * references; `check-crossrefs.mjs` reads document names and deferrals. So prose could name an
 * invariant that does not exist, forever, and read as a citation. It did: `18-testing.md` said
 * "section 4's P1" while section 4 of that document held T1 to T7 and no P1 at all. That is the same
 * inert-guard shape the bundle exists to delete, at the layer nobody instrumented, and one grep at
 * the right altitude found it after the document had been reviewed by three passes.
 *
 * THE SIX RULES, and the different failure each one catches.
 *
 *  1. A block opener is `**<FAM>-<NN>.` with FAM in `design/invariant-families.json`. Catches a new
 *     invariant written in the old scheme, or in a family nobody declared.
 *  2. The family's `document` is the document the block sits in. Catches an invariant pasted into
 *     the wrong file, which the old scheme could not express at all because the ID carried no
 *     domain.
 *  3. No ID opens two blocks, anywhere. Catches the collision this file was written to end.
 *  4. No family code is claimed twice, and none collides with a reserved code. Catches conto or ai
 *     taking a code sol is already using, which is what makes the bare ID safe as a key.
 *  5. Every `<FAM>-<NN>` reference in the prose resolves to a block that exists. Catches the dangling
 *     citation.
 *  6. No legacy-shaped ID survives, except where the text is ABOUT the old scheme. Catches a
 *     reference the migration missed, and it is the reason the migration could be trusted at all.
 *  7. Every exempted token is still used by its document. Added 2026-09-15 after the panel over the
 *     audit's step 0b: an exemption that outlives its sentence is invisible to every other rule, the
 *     way a filled gap was invisible in invariant-debt.json before the rule that fails it, so the
 *     list below can only carry what is used and shrinks when a sentence goes.
 *
 * THE EXEMPTIONS ARE THE HONEST PART. Twenty-eight tokens in this bundle look like old invariant IDs
 * and are not: `R4` and `R6` are the two defect shapes `01-diagnosis.md` names, `R1` to `R9` in
 * `20-execution.md` are its risk register, `T1` to `T3` in `02-boundary.md` are its membership
 * criteria, `L1` and `L2` in `12-contracts.md` are the two cache layers, `F4` is the fail-mode
 * doctrine, `F66` and `F108` are FINDINGS.md rows, `G5` and `G6` belong to the AI bundle, and `T11`
 * is a core-inventory defect. Each was read in context before it was listed here. A blanket rename
 * would have corrupted all of them silently.
 *
 * ON 2026-09-15 THE LIST GREW, for a reason the audit of 2026-09-14 forced. The step 0b amendments
 * name, per carried control and per corrected claim, the FINDINGS.md rows the design inherits (F31,
 * F32, F94 in the adapter, F85 to F89 in the pool, F7 and the taxonomy's four escapes in egress, F26
 * and F81 on the plugin seams, F65 beside the config choke, F3 and F4 on the metering rail), quote the
 * TypeScript diagnostic codes step 0c compiled against the old core, and copy the old registry's own
 * `I1` inside a seal row's evidence. Every entry below carries its document and its reason, as before.
 * The paragraph above says twenty-eight, which was true when it was written; the list carries
 * fifty-five distinct tokens on 2026-09-15, each still read in context before it was listed, and
 * since rule 7 of the same day a token no document uses fails the run, so the count is one the gate
 * defends rather than one a docblock asserts. The first run after the last step 0b edit was red on
 * `F32` in `06-isolation.md`, a token one lane wrote after the gates had last been run, which is the
 * reason the final gate run of a pass follows its last edit and not the other way round.
 *
 * Run:  node design/sol-build/check-invariant-ids.mjs
 * Test: node design/sol-build/check-invariant-ids.mjs --self-test
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'design/sol-build'
const FAMILIES = 'design/invariant-families.json'

/** A block opener. The same shape the other three gates parse, so the four cannot disagree. */
export const OPENER = /^\*\*([A-Z]{3}-\d{2})\.\s+([^*]+?)\*\*/gm

/** A reference in prose, backticked or bare. The trailing class stops `ISO-8601` matching `ISO-86`. */
export const REFERENCE = /(?<![A-Za-z0-9-])([A-Z]{3})-(\d{2})(?![0-9A-Za-z-])/g

/** The old scheme, for rule 6. */
export const LEGACY = /(?<![A-Za-z0-9-])([A-Z]{1,2}\d+)(?![0-9A-Za-z-])/g

/**
 * Tokens that look like old invariant IDs and are not. Every entry was read in its own context.
 * `reason` is required: an exemption whose reason is empty is itself a violation, because a
 * suppression nobody had to justify is how an allowlist becomes a place to hide things.
 */
export const EXEMPT = [
  { doc: '01-diagnosis.md', tokens: ['R4', 'R6'], reason: 'the two defect shapes this document names' },
  { doc: '02-boundary.md', tokens: ['T1', 'T2', 'T3'], reason: 'the three membership criteria of this document' },
  { doc: '02-boundary.md', tokens: ['R2', 'R5'], reason: 'risk rows quoted from the conto and extraction plans' },
  { doc: '02-boundary.md', tokens: ['B3'], reason: 'a section title quoted from conto 14-execution-plan.md' },
  { doc: '03-abi.md', tokens: ['D4'], reason: 'defect D4 in the 16 August plan' },
  { doc: '02-boundary.md', tokens: ['R4'], reason: "the defect shape, cited by BND-01's note as what an invariant landed by no wave is" },
  { doc: '03-abi.md', tokens: ['R4'], reason: 'the defect shape' },
  { doc: '03-abi.md', tokens: ['F42'], reason: 'FINDINGS.md row id, the PluginException family the /plugin row publishes since 2026-09-29' },
  { doc: '24-layout.md', tokens: ['F42'], reason: 'FINDINGS.md row id, the thrown class exported from no entry that rule 5 publishes from /plugin since 2026-09-29' },
  { doc: '24-layout.md', tokens: ['TS2308'], reason: "TypeScript's diagnostic for an ambiguous export *, which section 9 records a refuted claim about since 2026-09-29" },
  { doc: '03-abi.md', tokens: ['TS2305', 'TS2339'], reason: 'TypeScript diagnostic codes a host received in the rounds of 2026-10-01, quoted in ABI-01 and ABI-09 as what each rule prevents' },
  { doc: '20-execution.md', tokens: ['TS2339', 'TS2664', 'TS2883'], reason: "TypeScript diagnostic codes measured on 2026-10-01 for wave 2 items 7 and 11: a host's missing member, an augmentation module that does not load its own subject, and a satellite's inferred provider type that cannot be named" },
  { doc: '06-isolation.md', tokens: ['F31', 'F32', 'F66', 'F94', 'F108'], reason: 'FINDINGS.md row ids; F31, F32 and F94 are the adapter routing rows section 1 and ISO-01 name since the audit of 2026-09-14' },
  { doc: '06-isolation.md', tokens: ['R4', 'R6'], reason: 'the two defect shapes; R6 is the absence the old core folded into a plane with declared ?? tenant' },
  { doc: '07-lifecycle.md', tokens: ['G5', 'G6'], reason: "design/ai-rebuild/10-compliance-erasure.md's invariants" },
  { doc: '09-isthmus.md', tokens: ['F4'], reason: 'the F4 fail-mode doctrine' },
  { doc: '09-isthmus.md', tokens: ['F65'], reason: 'FINDINGS.md row id, the bare throw beside the config-bounds choke that the emission gate owes a rule for since 2026-09-15' },
  { doc: '09-isthmus.md', tokens: ['R6'], reason: 'the defect shape, cited by GRD-06 as what an optional silence field would be' },
  { doc: '09-isthmus.md', tokens: ['K6'], reason: "design/ai-rebuild/12-conformance-and-guards.md's invariant, whose required-at-construction absence field GRD-06 borrows rather than reinventing" },
  { doc: '12-contracts.md', tokens: ['L1', 'L2'], reason: 'the two cache layers, in-process and shared' },
  { doc: '12-contracts.md', tokens: ['R4', 'R6'], reason: 'the two defect shapes' },
  { doc: '16-health-doctor.md', tokens: ['T3'], reason: "02-boundary.md's third membership criterion" },
  { doc: '20-execution.md', tokens: ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9'], reason: 'the risk register rows of this document' },
  { doc: '21-demand-coverage.md', tokens: ['B1', 'B2', 'B3', 'C1', 'C2', 'C3'], reason: 'section 2d, whose subject is the old scheme it names' },
  { doc: '21-demand-coverage.md', tokens: ['L2'], reason: 'the shared cache layer, in "the L2 seam"' },
  { doc: '21-demand-coverage.md', tokens: ['T11'], reason: 'a T-defect id from the core inventory' },
  { doc: '22-manifest.md', tokens: ['R4', 'R6'], reason: 'the two defect shapes' },
  // Added 2026-09-17 by the hardening pass. SCP-05's third weak place argues that dropping a grant
  // rather than refusing it produces an absence conflated with a value, which is R6 by name.
  { doc: '08-scope.md', tokens: ['R6'], reason: "the defect shape 01-diagnosis.md names, cited in SCP-05's weak field" },
  { doc: '23-invariant-anchors.md', tokens: ['B1', 'B2', 'B3', 'C1', 'C2', 'C3'], reason: 'section 2a, whose subject is the six ambiguous IDs of the old scheme' },
  { doc: '23-invariant-anchors.md', tokens: ['R4', 'R6'], reason: 'the two defect shapes' },
  { doc: '23-invariant-anchors.md', tokens: ['D7', 'P1', 'T1', 'T7'], reason: 'sections 2b and 2d, quoting the old IDs of the dangling-citation finding' },
  // Added on 2026-09-15 by the audit's step 0b. Every F token is a row id of design/core-readiness/FINDINGS.md,
  // cited where a carried control or a corrected claim names the defect it inherits; every TS token is a
  // TypeScript diagnostic code quoted from step 0c's compile against the old core and Lucid 22.4.2.
  { doc: '00-foundation.md', tokens: ['F31', 'F32', 'F94', 'F85', 'F86', 'F87', 'F88', 'F89'], reason: 'FINDINGS.md row ids, the ledger rows section 3 lists against the two carried controls per audit finding 26' },
  { doc: '08-scope.md', tokens: ['F94'], reason: 'FINDINGS.md row id, the explicit-client route SCP-04 closes' },
  { doc: '09-isthmus.md', tokens: ['I1'], reason: "the old core's own invariant numbering, quoted verbatim inside seal.tenant_context's evidence.ref in the rows copied from registry.ts at e861abd" },
  { doc: '10-platform.md', tokens: ['F26', 'F81'], reason: 'FINDINGS.md row ids, the two callback families that bypass the invoker per audit finding 28' },
  { doc: '10-platform.md', tokens: ['TS2554', 'TS2673', 'TS1361', 'TS2741', 'TS2724', 'TS2322'], reason: "TypeScript diagnostic codes from step 0c's compile of PLT-01 against the old core, quoted in PLT-01 and section 7 decision 4" },
  { doc: '11-config-boot.md', tokens: ['F65'], reason: 'FINDINGS.md row id, the direct throw beside the config-bounds choke per audit finding 30' },
  { doc: '12-contracts.md', tokens: ['F26', 'F81'], reason: "FINDINGS.md row ids, the two callback families CTR-05's guard field does not reach per audit finding 28" },
  { doc: '14-metering.md', tokens: ['F3', 'F4'], reason: 'FINDINGS.md row ids, the two critical rows MTR-06 and MTR-07 close' },
  { doc: '15-egress.md', tokens: ['F7', 'F38', 'F97', 'F99', 'F117'], reason: 'FINDINGS.md row ids, the buffered pinned path and the four escapes from the failure taxonomy per audit finding 27' },
  { doc: '15-egress.md', tokens: ['D9'], reason: "design/ai-rebuild/15-async-idempotency.md's rail, cited by EGR-05 for check-ai-no-count-cast.mjs's correction about blanking quote forms before a match, on the same footing as 07-lifecycle.md's G5 and G6. FOUND IN HEAD by the first whole-cadence run of wave 9 rather than by the commit that wrote it, which is the third red this wave has found that way" },
  { doc: '20-execution.md', tokens: ['F31', 'F32', 'F94', 'F85', 'F86', 'F87', 'F88', 'F89', 'F26', 'F81', 'F38', 'F97', 'F99', 'F117', 'F65'], reason: 'FINDINGS.md row ids carried as wave items per audit findings 26, 27 and 28' },
  { doc: '21-demand-coverage.md', tokens: ['F94'], reason: 'FINDINGS.md row id, the explicit-client route SCP-04 closes, named in section 6 to say why the map has no row for it' },
  // Added on 2026-09-16 by the cross-tenant review. ISO-13, ISO-14, ISO-15 and SCP-05 cite each engine
  // claim by the identifier its assertion or mutant prints in the review's engine run, so a reader can
  // find the line that observed it. Every token below was checked against that run's RESULT.txt by a
  // script that refuses a legacy-shaped token the run does not print; the run's section formerly named R
  // was renamed K before these were written, because R6 already means the defect shape in 06-isolation.md.
  { doc: '06-isolation.md', tokens: ['A10', 'A11', 'D1', 'D2', 'D3', 'K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'K8', 'K9', 'K10', 'K11', 'K12', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M10', 'M11', 'M12', 'M13', 'M14', 'M15', 'M16', 'M17', 'N2', 'N3', 'N4', 'N6', 'N7', 'N8', 'N9', 'N10', 'N11', 'N12', 'N13', 'N14', 'N15', 'N16', 'N17', 'N18', 'N19', 'N20', 'N21', 'N22', 'N23', 'P1', 'U1', 'U2', 'U3', 'U4', 'U5', 'U6', 'U7'], reason: "assertion and mutant identifiers of the cross-tenant review's engine run, _evidence/review-2026-09-16/engine/RESULT.txt" },
  { doc: '08-scope.md', tokens: ['N16', 'N17', 'N20'], reason: "assertion identifiers of the cross-tenant review's engine run, _evidence/review-2026-09-16/engine/RESULT.txt" },
  { doc: '13-audit-worm.md', tokens: ['A10', 'A11', 'M8', 'M9', 'M16', 'M17'], reason: "assertion, mutant and control identifiers of the cross-tenant review's engine run, _evidence/review-2026-09-16/engine/RESULT.txt" },
  { doc: '13-audit-worm.md', tokens: ['P7', 'C3'], reason: "the first and last claim of the chain-owner probe's provisioning range, _evidence/hardening-2026-09-17/engine/e2_chain_owner.mjs, which WRM-11's ledger half cites for the one-function shape it did NOT take" },
  { doc: '13-audit-worm.md', tokens: ['R4', 'R6'], reason: "the two defect shapes. R4 is cited by WRM-02's landing note as what a published vocabulary with no reader is, since the commit that landed the verdict published WORM_VERDICT_KINDS for a consumer sol does not have until WRM-03, and by WRM-09's as what an emission nobody reads is. R6 is cited by WRM-09's for the outcome its boot check needed and the block does not have: a catalog read that FAILED is neither of the three states it refuses on, and passing silently would fold 'I could not ask' into 'it is fine'" },
  { doc: '13-audit-worm.md', tokens: ['TS1360', 'TS2322', 'TS2353', 'TS2741'], reason: "TypeScript diagnostic codes measured on 2026-12-02 when WRM-08's two compile-time controls were planted in isolation, plus one measured on 2026-12-03: TS1360 is the `satisfies Record<keyof WormLedgerEntry, ChecksumDisposition>` refusing a column with no disposition, TS2322 is the set-equality assertion refusing a canonical key the array lacks, TS2353 is what the FIRST cut of that mutant also produced, which is why the re-cut is recorded, and TS2741 is what BOTH spellings of WRM-05's enablement `Record` give when an arm is removed, which is how that invariant's discipline-rule-12 argument was measured false" },
]

/**
 * The gate. Pure over its inputs so `--self-test` plants each violation against a patched input
 * rather than against the filesystem, which is `19-verification.md`'s VRF-02: a mutant is a patched
 * input, never a flag the production path reads.
 */
export function validate({ docs, families, reserved = [], exempt = EXEMPT }) {
  const v = []
  const byCode = new Map()
  for (const f of families) {
    if (byCode.has(f.code)) v.push(`family ${f.code} is claimed twice, by ${byCode.get(f.code).bundle} and ${f.bundle}`)
    byCode.set(f.code, f)
    if (reserved.includes(f.code)) v.push(`family ${f.code} collides with a reserved code`)
  }

  const allow = new Map()
  for (const e of exempt) {
    if (!(e.reason ?? '').trim()) v.push(`exemption for ${e.doc} lists ${e.tokens.join(', ')} with no reason`)
    for (const t of e.tokens) allow.set(e.doc + '|' + t, e.reason)
  }

  // @sol-invariant ANC-01 scan
  // Rules 1 to 3: the blocks.
  const owner = new Map()
  for (const [doc, text] of docs) {
    for (const line of text.split('\n')) {
      const legacyOpen = /^\*\*([A-Z]{1,2}\d+)\.\s/.exec(line)
      if (legacyOpen) v.push(`${doc}: block ${legacyOpen[1]} still uses the old ID scheme`)
    }
    for (const m of text.matchAll(OPENER)) {
      const id = m[1]
      const fam = id.slice(0, 3)
      const decl = byCode.get(fam)
      if (!decl) v.push(`${doc}: ${id} uses family ${fam}, which ${FAMILIES} does not declare`)
      else if (decl.document !== doc) {
        v.push(`${doc}: ${id} belongs to family ${fam}, whose document is ${decl.document}`)
      }
      if (owner.has(id)) v.push(`${id} opens a block in both ${owner.get(id)} and ${doc}`)
      else owner.set(id, doc)
    }
  }

  // @sol-invariant-end ANC-01

  // @sol-invariant ANC-02 scan
  // Rules 5 and 6: the references.
  let refs = 0
  let exemptions = 0
  const used = new Set()
  for (const [doc, text] of docs) {
    text.split('\n').forEach((line, i) => {
      const at = `${doc}:${i + 1}`
      if (/^\*\*[A-Z]{3}-\d{2}\.\s/.test(line)) return
      for (const m of line.matchAll(REFERENCE)) {
        const id = m[1] + '-' + m[2]
        if (reserved.includes(m[1])) continue
        refs++
        if (!owner.has(id)) v.push(`${at}: names ${id}, which opens no block in this bundle`)
      }
      for (const m of line.matchAll(LEGACY)) {
        if (allow.has(doc + '|' + m[1])) { exemptions++; used.add(doc + '|' + m[1]); continue }
        v.push(`${at}: ${m[1]} is shaped like an old invariant ID and is neither renamed nor exempted`)
      }
    })
  }
  // Rule 7: an exemption the document no longer uses. Only over documents the run read, so a
  // self-test fixture that names one document does not fail every exemption of the others.
  for (const e of exempt) {
    if (!docs.has(e.doc)) continue
    for (const t of e.tokens) {
      if (!used.has(e.doc + '|' + t)) v.push(`exemption for ${e.doc} lists ${t}, which the document no longer uses`)
    }
  }
  // @sol-invariant-end ANC-02
  return { violations: v, invariants: owner.size, references: refs, exemptions }
}

function selfTest() {
  const families = [
    { code: 'AAA', bundle: 'x', document: 'a.md', domain: 'd' },
    { code: 'BBB', bundle: 'x', document: 'b.md', domain: 'd' },
  ]
  const base = {
    families,
    reserved: ['ZZZ'],
    exempt: [{ doc: 'a.md', tokens: ['R4'], reason: 'the defect shape' }],
    docs: new Map([
      ['a.md', '**AAA-01. A claim.**\n\nText citing AAA-01 and the R4 shape and ZZZ-99.\n'],
      ['b.md', '**BBB-01. Another claim.**\n\nText citing AAA-01.\n'],
    ]),
  }
  const patch = (fn) => { const d = new Map(base.docs); fn(d); return { ...base, docs: d } }
  const cases = [
    ['the clean bundle passes', base, 0],
    ['a dangling reference fails', patch((d) => d.set('b.md', '**BBB-01. X.**\n\nSee AAA-09.\n')), 1],
    // The duplicate sits in the SAME document, so rule 3 fires alone. Put it in the other document
    // and rule 2 fires too, which is correct and makes the case measure two things at once.
    // The fixture keeps `R4` in the text, or rule 7 fires beside rule 3 and the case measures two things.
    ['a duplicate ID fails', patch((d) => d.set('a.md', '**AAA-01. A.**\n\n**AAA-01. B.**\n\nThe R4 shape.\n')), 1],
    ['an invariant in the wrong document fails', patch((d) => d.set('b.md', '**AAA-02. X.**\n')), 1],
    ['an undeclared family fails', patch((d) => d.set('b.md', '**QQQ-01. X.**\n')), 1],
    ['a block left in the old scheme fails', patch((d) => d.set('b.md', '**B1. X.**\n')), 2],
    ['an unexempted legacy token fails', patch((d) => d.set('b.md', '**BBB-01. X.**\n\nThe C2 rule.\n')), 1],
    ['an exemption in the wrong document does not travel', patch((d) => d.set('b.md', '**BBB-01. X.**\n\nThe R4 shape.\n')), 1],
    ['a reserved family collides', { ...base, families: [...families, { code: 'ZZZ', bundle: 'y', document: 'c.md', domain: 'd' }] }, 1],
    ['a family claimed twice fails', { ...base, families: [...families, { code: 'AAA', bundle: 'y', document: 'c.md', domain: 'd' }] }, 2],
    ['an exemption with no reason fails', { ...base, exempt: [{ doc: 'a.md', tokens: ['R4'], reason: '' }] }, 1],
    ['an exemption whose token the document no longer uses fails', { ...base, exempt: [{ doc: 'a.md', tokens: ['R4', 'C9'], reason: 'x' }] }, 1],
    ['an exemption fails once per unused token, and a used one beside them passes', { ...base, exempt: [{ doc: 'a.md', tokens: ['R4'], reason: 'x' }, { doc: 'b.md', tokens: ['C9', 'D9'], reason: 'y' }] }, 2],
  ]
  let bad = 0
  for (const [name, input, want] of cases) {
    const { violations } = validate(input)
    const ok = violations.length === want
    if (!ok) bad++
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${name}  (violaciones: ${violations.length}, esperadas: ${want})`)
    if (!ok) for (const x of violations) console.log(`        ${x}`)
  }
  process.exitCode = bad > 0 ? 1 : 0
}

// Guarded, because this module exports helpers that its own self-test and other tools import, and
// an unguarded body means importing one gate silently runs a whole gate pass with whatever argv the
// importer happens to carry. Found on 2026-09-19 when a script that imported parseDeclared printed
// this gate's report instead of its own. The body below is unchanged and deliberately not
// re-indented, so the diff is this comment plus two lines.
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
if (process.argv.includes('--self-test')) {
  selfTest()
} else {
  const reg = JSON.parse(readFileSync(FAMILIES, 'utf8'))
  const docs = new Map(
    readdirSync(DIR)
      .filter((f) => /^\d\d-.*\.md$/.test(f))
      .sort()
      .map((f) => [f, readFileSync(join(DIR, f), 'utf8')])
  )
  const r = validate({ docs, families: reg.families, reserved: reg.reserved ?? [] })
  console.log(
    `invariantes: ${r.invariants}   referencias resueltas: ${r.references}   exenciones usadas: ${r.exemptions}`
  )
  for (const x of r.violations) console.log(`VIOLACION  ${x}`)
  process.exitCode = r.violations.length > 0 ? 1 : 0
}
}
