import type { Mutant } from '../closed_patterns.js'

/**
 * D5, the cost and quota rail. One pattern has mutants today, `D5-I4`, and it has three because
 * three of its four locations are closed: MTR-02 retired `isCarriedReservation` in `ec2cc0f` and
 * `carriedReservation` over sol's `parseQuotaReservation` is what stands there now.
 *
 * `D5-I4` is also the pattern that makes rule 4's floor measurable rather than assumed. The floor
 * asks for at least two mutants from different call sites for a critical or high pattern, and this
 * one can meet it because its repair touched three sites. Its sibling `D5-I3` cannot: the census
 * gives it exactly ONE location, the critical at `embedding_ingestion_service.ts:280`, so a second
 * mutant would have to be planted at a site nobody chose, which rule 1 forbids in those words. That
 * is declared in `mutant-coverage.debt.json` rather than papered over, and it is not a property of
 * this rail: 17 of the 47 critical-or-high patterns have a single location.
 *
 * The three below are the defect's three faces and the finding named all three: a hand-rolled check
 * that was wrong in BOTH directions at once, rejecting the documented inert handle while accepting a
 * reservation that settles nothing, plus the tenant-pairing half that belongs to this package rather
 * than to sol.
 */
export const D5_MUTANTS = {
  'D5-I4': [
    {
      id: 'mut.ai_d5_i4_hand_rolled_shape_check',
      pattern: 'D5-I4',
      location: 'packages/ai/src/services/ingestion_offload.ts',
      anchor: 'const parsed = parseQuotaReservation(value)',
      replacement:
        'const parsed = isNonEmptyString((value as { id?: unknown }).id) ? (value as QuotaReservation) : undefined',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scan refuses a hand-rolled shape check standing in for a published parser. The rule ' +
          'belongs with the reserve choke `D5-I2` creates in wave 7, which is also where the sole-mint ' +
          'rule for reservations lands.',
      },
      why:
        'The exact defect MTR-02 retired: a 4-of-7 shape check guessing at a type the owning package ' +
        'now parses, which was wrong in both directions. It required a non-empty `id`, so it REJECTED ' +
        'the documented inert handle and refused an unbudgeted tenant a valid job at this boundary, ' +
        'and it never read `day`, `ttl` or `op`, which are the three the key builders and the TTL ' +
        'arithmetic use, so it ACCEPTED a reservation that settles nothing. Both follow from having to ' +
        'guess the shape, which is what a parser beside the type removes.',
      severity: 'critical',
      reviewed: '2026-11-11',
      closedBy: 'ec2cc0f',
    },
    {
      id: 'mut.ai_d5_i4_tenant_pairing_dropped',
      pattern: 'D5-I4',
      location: 'packages/ai/src/services/ingestion_offload.ts',
      anchor: 'return parsed.tenantId === tenantId ? parsed : undefined',
      replacement: 'return parsed',
      caughtBy: {
        kind: 'none',
        ticket:
          'Nothing refuses a queue payload whose reservation names another tenant. It is the isolation ' +
          'half of `D5-I4` and it has no scan of its own, because the check is about the PAIR and not ' +
          'about either value, which no source rule can see.',
      },
      why:
        'The half that stays this package’s question after MTR-02 moved the other one to sol. "Is ' +
        'this a reservation" is the owning package’s and `parseQuotaReservation` answers it; "does it ' +
        'name MY tenant" is a rule about the payload, because a reservation is plain data by the time ' +
        'it reaches Redis. Dropping the comparison lets a job settle one tenant’s budget against ' +
        'another tenant’s work, and a mismatched pair is either a bug or somebody editing keys.',
      severity: 'high',
      reviewed: '2026-11-11',
      closedBy: 'ec2cc0f',
    },
    {
      id: 'mut.ai_d5_i4_inert_handle_refused',
      pattern: 'D5-I4',
      location: 'packages/ai/src/services/ingestion_offload.ts',
      anchor: 'const tokenReservation = carriedReservation(body.tokenReservation, body.tenantId)',
      replacement:
        'const tokenReservation = isNonEmptyString((body.tokenReservation as { id?: unknown })?.id)\n' +
        '    ? carriedReservation(body.tokenReservation, body.tenantId)\n' +
        '    : undefined',
      caughtBy: {
        kind: 'none',
        ticket:
          'The inert handle has no scan protecting it anywhere in this package. `02-boundary.md` makes ' +
          'the unbudgeted posture supported and boot accepts it with severity `info`, so the rule that ' +
          'nothing may test a reservation for a non-empty id belongs with the reserve choke in wave 7.',
      },
      why:
        'The first direction of the original defect, re-introduced at the CALL SITE rather than inside ' +
        'the parser, which is the shape a repair is most likely to leave open: the parser is correct ' +
        'and a caller adds a non-empty-id guard in front of it because an empty id reads like missing ' +
        "data. An unbudgeted tenant is a supported posture whose handle carries `id: ''`, so every " +
        'one of its async ingests answers 202 and can then never run, which is the failure the row ' +
        'calls completely silent.',
      severity: 'high',
      reviewed: '2026-11-11',
      closedBy: 'ec2cc0f',
    },
  ],
} as const
