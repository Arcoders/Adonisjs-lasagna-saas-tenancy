# Adversarial review of 19-exactness - VERDICT: rework

## What is genuinely good (keep it)
The code citations are accurate on every one I checked — EXACT_NUMERAL and isExactNumeral at schema_check.ts:124/127 with the docblock reasoning quoted correctly, the auditExactness "raw parsed value first" rule at :330-343, isPriceComponent's missing integrality against ModelPrice's own docblock at define_config.ts:515-519, tenant_metric.ts:16-23's Number(v) consume hook over bigInteger columns, internal.ts:13-19's "must ALSO live on a stable surface" rule, encrypted_columns.ts's lucidColumn({serializeAs:null}) composition, tracked-files.mjs's empty-corpus throw, check-ai-invariant-1.mjs's zero-count inert floor, the existing saas-tenancy.sdk.api.md golden, and definePlugin's real boot?(app) hook. Nothing was fabricated.

Four pieces of genuine engineering. (1) §2.4 and the honesty bound on VALUES (40.2): numeric->int8 IS an assignment-context cast in pg_cast and it DOES round before any domain or CHECK is consulted. That is correct PG14, it is the thing most reviewers get wrong, and putting it in the honesty bound instead of claiming closure is the right call. (2) The ::text projection in §3.3, so the oid-20 parser is never consulted, is genuinely the strongest move available on that boundary and it costs one cast. (3) Refusing to ship a default tax band in §5.2, with the D1 / check-conto-no-baked-tax reasoning and the fail-closes-a-high-excise-jurisdiction argument, is exactly right and matches the finding's own adversarial verdict. (4) It refutes rather than inflates: it says out loud that Number.isInteger(40.2) is already false so F41's headline case does not survive, that commission_exceeds_total already exists so half of F33 is refuted, and that CheckResult carries no amount so F20's --json crash story overstates. A document that argues against its own findings pack is one a reviewer can trust.

The MoneyWire scale-redundancy-as-detectability argument and the deliberate separation of moneyWire from invariant 35's chain canonicaliser (§4.5) are both correct and correctly reasoned.

## PostgreSQL errors (several were VERIFIED on a live server - reproduce before you disagree)
1. §2.2 specifies CREATE DOMAIN conto_minor once, 'Wave 1a, before the first money column exists', and never names the schema it is created in or how it reaches the columns that carry it. A domain is a schema-qualified object. Invariant 33b says money tables exist IN THE TENANT SCHEMA ('the schema is the scope') and 03-ledger-and-data.md:104 discusses tables landing 'in every tenant schema'. Verified in core: the schema-pg tenant search_path is [tenant, extensions] (pgvector_extension_check.ts:12) and tenant_adapter.ts:53-57 says the package writes backoffice tables QUALIFIED precisely because backoffice is not on that path — so an unqualified specificType('amount','conto_minor') in a tenant-schema migration does not resolve. Worse, database_pg_driver.ts:53-57 deletes searchPath and overrides connection.database: under that shipped driver each tenant is a separate DATABASE containing no domain at all. NEW-19-b is listed as engine tier and 'cannot be retrofitted'; as written it holds only in whichever single schema of one database the CREATE DOMAIN ran in.

2. §3.2's minorFromRow 'admits a bigint and a canonical decimal string, and refuses everything else' says nothing about sign, and §1.1's grammar is /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/ — the leading minus is IN the grammar. minorFromRow is therefore a second route to a Minor that does not refuse a negative, which falsifies §2.3's central claim that 'the only route to a Minor is a constructor that refuses a negative' and with it NEW-19-c's compile tier. Not academic: invariant 10 says an externally-caused negative balance is legitimately recorded, so signed columns must hydrate as negatives.

3. Following from that: @minorColumn() is one decorator with consume: minorFromRow for every money column, while §2.2 keeps balance and checkpoint deltas as signed plain bigint. There is no signedMinorColumn(). Either minorFromRow admits negatives (and the sign guarantee is gone) or the signed columns fall back to a bare @column (and 'A money column is never a bare @column' is false for exactly the two columns invariant 9's refold depends on).

4. §2.4's third mutation is correct — a parameter bound as '40.2' does die with 22P02, because node-postgres sends parameters as text and int8 input conversion rejects it — but the row is labelled 'the engine backstop for §1' while the two mutations above it prove only the domain and the CHECK. Nothing in the mutation table exercises the numeric->int8 assignment cast the honesty bound identifies as the real hole, so no test would notice if someone later 'fixed' a bare-literal path by casting.


## Duplications
1. parseDecimal is not retired and becomes a second string->Money codec. 02-money-and-parties.md:34 declares parseDecimal(currency, text: string): Money with a fail posture at 02:153, and 21-outbound-containment.md:401 depends on it live ('validated by parseDecimal against the currency's declared minor-unit scale'). Doc 19 calls parseExact 'the ONLY entry for an exact amount that did not originate here' and never mentions parseDecimal. Two string parsers, both validating against currency scale, in the same directory — §1.1's own words apply verbatim: 'two things measuring the same thing, with the added insult that the two would be one character apart and nobody would notice for a year'. NEW-19-a's 'one codec' is false while parseDecimal stands, and §1.5's scan cannot see it because it lives inside src/money/.

2. addSigned/compareSigned are a second reducer over currency-tagged amounts. Invariant 17 is held by 'MoneyBag as the only reducer'; §2.3 adds addSigned(a: SignedMoney, b: SignedMoney) without naming MoneyBag once. Either invariant 17's mechanism is born red on src/money/signed.ts or it never covered summation at all; the document must say which.

3. The §1.5 Number(/parseInt(/parseFloat( scan re-implements a control MONEY_CRITICAL_MODULES already has, worse. SR2 lists the eslint block (TS3) as consumer one of six. ESLint over the same module list matches Number(x) as a CallExpression and unary + as a UnaryExpression with AST precision; a regex over source text matches the first unreliably and the second not at all. Adding a seventh consumer that duplicates the first with a weaker matcher is a second validator by any name.


## Inert guards: controls that read green while the defect is present
1. §3.4 boot probe, acceptance condition: the SQL selects as_int8, as_text, as_numeric and as_plain_text, but the refusal condition is 'unless as_text and as_int8 are both the sentinel string'. as_numeric (oid 1700) and as_plain_text (oid 25) are computed and never compared. §3.1 names oid 1700 explicitly as money-carrying, setTypeParser(1700, parseFloat) is the most common override in the wild because pg returns numeric as a string, and sum(bigint) returns numeric. The probe reads green on a host whose every numeric money read is lossy — while NEW-19-f claims it refuses 'when an int8/numeric/text round trip does not return its sentinel exactly'. The invariant row and the mechanism disagree.

2. §3.4 boot probe, the other direction: 'refuses unless as_text and as_int8 are both the sentinel string, byte for byte' fail-closes a host that ran setTypeParser(20, BigInt) — the exactness-PRESERVING override. as_int8 would be 9223372036854775807n, not a string, and boot aborts. §3.2 explicitly says minorFromRow 'admits a bigint', so the hydration path accepts the parser the boot probe refuses to start beside. A control that refuses the correct configuration is an outage, and the operator's cheapest fix is to remove the safe parser.

3. §1.5's token set cannot match the defect shape F2 names. Tokens are BigInt(, Number(, parseInt(, parseFloat(. F2's poison path is 'UnitRate.scaled must then be built via the exact Math.round(n * 10**scale) pattern T3 condemns' — Math.round( and ** are in no token list. Nor is unary plus: `+entry.amount` is a two-character egress to a number the egress half structurally cannot see, and `row.amount * 1` likewise. The scan bans the workaround a careful developer reaches for and misses the two a hurried one does.

4. §3.3 raw-SQL cast rule: 'A scan over src/ledger/ enforces it', fixture `sum(amount) AS total`. Money reads here go through Lucid/knex as often as through a SQL string, and `.sum('amount')` or `db.from('billing_ledger_entries').sum('amount as total')` never produces the literal token `sum(amount)` in source — the house's own named shape, a raw builder instead of the text the pattern assumes. Separately the prose rule covers 'every money column AND every sum() of one', but both fixtures are sum() fixtures: a raw `SELECT amount FROM billing_ledger_entries` has no token and no fixture.

5. §1.5 and §4.4 ship control fixtures 'in the scanner's --self-test' and register the scan 'in scripts/check.mjs'. Verified: scripts/check.mjs:45 invokes check-no-silent-catch.mjs with no arguments, no package.json script or CI step passes --self-test, and no spec under packages/*/tests invokes it. The flag exists in ten scanners and is executed by nothing. Shipping the fixtures behind it means the detector's calibration is a file, not a check.

6. §4.3 'A scan asserts that every file under src/events/ contains an assertJsonSafe<…>() call' is a PRESENCE check where COVERAGE is claimed. A module with two payload types and one assertJsonSafe<PayloadA>() passes while PayloadB is unchecked; assertJsonSafe<any>() passes outright. Its control fixture, 'an event module with a payload and no call', proves only the zero case. NEW-19-d claims 'No published payload type contains a bigint'.

7. §4.3's discovery-based stringify spec 'constructs each with a fixture payload'. The defect it exists to catch is Number(m.minor) written inside a payload BUILDER; a spec that constructs the event directly with a fixture never runs the builder — it proves the fixture. And 'any position an exact amount occupies' is undecidable for a module the spec discovered rather than knows. Its anti-inert floor is a count of discovered modules, which stays green over a payload of the wrong shape.

8. §1.5's floor, 'an empty intersection is a failure', is satisfied by one file overlapping MONEY_CRITICAL_MODULES out of thirteen. It catches the directory moving; it does not catch twelve of thirteen money modules falling out of scope, which per SR2 is 'exactly what nobody would see today'.


## Hardwiring (D1 violations)
1. MAX_CONTO_CURRENCY_SCALE = 6, marked 'Not host-tunable', justified as 'ISO 4217's widest is 4 (CLF)'. That bakes ISO 4217 into a package whose own sibling treats a currency as opaque (packages/ai/src/validate_config.ts calls cost.currency 'an opaque accounting label such as USD'). A scale-8 asset (satoshi) or scale-18 one is refused permanently at boot with no knob, in a bundle titled universal monetization. D1's list is 'not provider prices, not countries, not tax rates' — a hard non-tunable ceiling derived from one registry is the same species. If 6 is right it belongs as a DEFAULT_/MAX_ pair per 00-foundation §5.8, not a hard cap.

2. §1.3 specifies assertBoundedInteger('scale', …, MAX_RATE_SCALE) at rate-card registration and §5.3 asserts every declared currency's scale against MAX_CONTO_CURRENCY_SCALE. Verified in packages/ai/src/validate_config.ts: assertBoundedInteger fails on value <= 0. Scale 0 is legitimate on both counts — JPY, KRW, VND, CLP and XOF are zero-decimal, and a whole-minor-unit rate has scale 0. The named helper refuses them. A baked assumption that money has decimals, hidden inside a helper reuse.

3. §1.4's justification for DEFAULT_CONTO_MAX_AMOUNT_MINOR = 10n**15n is 'far enough below int8 max that a SUM of them still fits'. 9.22e18 / 1e15 is 9,223 addends; at MAX (1e17) it is 92. The balance column is a plain bigint written by the trigger and a ledger has more than 9,223 entries. The number may still be right; the stated reason is arithmetic that does not hold, and the 'Why that number' column is all a future maintainer will have when they consider raising it.


## AdonisJS / house-obligation violations (D8)
1. §1.3 points 2 and 3 violate 00-foundation §5.9 head-on: 'Every new host seam ships BOTH a typeof === function boot check AND a request-time fail-closed consumer. Boot validation NEVER inspects a hook's return value: the return-shape guarantee is the request-time gate.' The document calls config.ai.cost.priceBook at boot against the model catalogue, inspects every returned component, and fails boot on a null answer or a zero-priced probe. The precedent next door says the opposite in code — assertResidencyConfig's docblock in packages/ai/src/validate_config.ts: 'Its return shape is resolved and validated at request time, fail-closed, by the residency gate; a malformed return there refuses remote egress rather than aborting the boot.' Either §5.9 is amended here with its reasoning, or the probe moves to request time.

2. The same boot-time host-hook invocation carries no deadline and no posture for a hook that throws, hangs or does network I/O. The house pattern is explicit at packages/ai/src/define_config.ts:503-511 — RerouteResolver is 'raced against a fixed one-second deadline rather than merely cancelled'. A priceBook that awaits a remote price sheet now hangs the deploy and the document does not say what happens.

3. D7's 'named options in every public signature' is not applied to the new surface: parseExact(currency, value, ctx), fromMinor(currency, minor), fromWire(w, ctx), minorFromRow(value, ctx) and signedDelta(type, direction, amount) are positional, while the one signature written with an options bag is isExactNumeral(text, { maxDigits }) — inconsistently, in the same document. parseExact already demonstrates the growth D7 exists to survive: it grew a third parameter over 02's two.

4. AMOUNT_SEAMS is declared a closed union of six ('config' | 'rate-card' | 'tax-resolver' | 'policy-resolver' | 'wire' | 'row') with a total Record<AmountSeam, RunbookAnchor> so 'a new seam without a runbook anchor does not compile' — but §1.3 specifies three run sites and the third, the AI cost bridge, has no member. Its refusal has no seam to name, or is misfiled under 'config', which defeats the stated purpose.


## Findings claimed closed that are not
1. F15 is not closed at the root for its named source. Its verdict says in terms: 'UnitRate is the only money type with NO entry constructor and no fail-posture row'. Doc 19 gives Money a constructor with a sign refusal and gives UnitRate a check at REGISTRATION — a place, not a funnel. applyRate(rate: UnitRate, …) still takes a structurally-typed object, so a UnitRate literal built anywhere but the registry reaches the pricing path unvalidated, which is the scaled = -3n vector exactly. UnitRate still has no constructor and still has no fail-posture row.

2. F2's specific mechanism survives. The finding names Math.round(n * 10**scale) as the conversion an implementer writes to satisfy scaled: bigint from a host's fractional number. Nothing forbids it: it is not a scan token (§1.5), it is inside src/money/ where the BigInt( ban does not apply, and it operates on a value that never passed parseExact because it originated in our own arithmetic.

3. F41's wording fix is written into doc 19 and never applied to doc 04. §5.1 is titled 'The wording fix' and restates the check in the bigint domain here, but nothing says 04-extension-and-adoption.md's sentence 'the library verifies structure (finite integer, coherent sign, lines summing to the total)' is amended. An implementer reads 04 for the resolver contract and still writes Number.isInteger. The house shape of correcting the value while the door stays open.

4. F41/§5.1 re-inscribes 'the lines summing to the declared total' after the finding's verdict flagged the vacuity concern ('the corpus never specifies the tax decision's shape'). §5.1 now DOES specify the shape — TaxDecision { contractVersion, lines }, with no total field — which makes the total derived from the lines and the check tautological, exactly as feared. The document answered the open question in the vacuous direction without noticing.

5. F20's second leg is claimed closed in the header and deferred in §4.5. The finding is two-legged: no wire encoding AND invariant 35 versions the field set but never the byte encoding of a bigint, with no golden fixture per fields_version. §4.5 says that belongs to 18-… and 'this document deliberately does not touch it'. Honest, but the header says the document closes F20; it closes one leg.

6. F33 is honestly left open by the honesty bound, which is defensible — but §5.2's premise contradicts §1.2. §5.2 argues 'there is no default here to relax' and its warn doctor row tells the operator 'nothing bounds the amounts entering sealed documents'. §1.2 already routes every tax-resolver amount through parseExact against config.conto.money.maxAmountMinor, default 10n**15n. There IS a library default magnitude bound on that seam, so conto.tax_band_declared reports a falsehood to the operator it exists to inform.


## MUST FIX, ordered
1. §3.4: state the acceptance condition over all four probe columns, not two — as_numeric must equal the sentinel as a string (oid 1700 is a money-carrying oid this document itself names) and as_plain_text must equal 'conto'. Otherwise delete the two unchecked columns from the SQL and correct NEW-19-f, which claims an int8/numeric/text round trip.

2. §3.4: make the accept condition 'the sentinel string OR the exact BigInt of the sentinel', so a host that registered setTypeParser(20, BigInt) boots. As written the probe refuses the safest configuration while §3.2 accepts it, and the operator's cheapest fix is to remove the safe parser.

3. §2.2: name the schema the domain is created in and the mechanism that puts it in every schema — and, under database_pg_driver, every database — a money table lands in, citing invariant 33b and the tenant provisioning path. Until that is written NEW-19-b is not engine tier, and the 'cannot be retrofitted' note is misdirected: it says the constraint must arrive first, when the constraint may not arrive at all where the column lives.

4. §3.2: specify minorFromRow's sign posture and split it. Either it refuses a leading minus and a separate signedMinorFromRow with its own @signedMinorColumn() serves balance and checkpoint deltas, or it does not and §2.3's 'the only route to a Minor is a constructor that refuses a negative' plus NEW-19-c's compile tier are both withdrawn. The document currently asserts both.

5. §1.3 points 2 and 3: move the priceBook return-shape probe to request time per 00-foundation §5.9, or amend §5.9 here with the reason this one hook must be inspected at boot and give the invocation a bounded deadline on the RerouteResolver mould (define_config.ts:503-511).

6. §1.1/§1.2: state what happens to parseDecimal. It is declared at 02:34, has a fail posture at 02:153 and is depended on live at 21:401. Make it a thin wrapper over parseExact or delete it in wave 1a — either way say so, because NEW-19-a's 'one codec' is untrue while two exist and §1.5's scan cannot see the second.

7. §1.5/§4.4: add unary plus and multiplicative coercion to the token set (`+row.`, `* 1`), add Math.round( inside src/money/ (F2's named vector), and prefer the eslint block SR2 already single-sources against MONEY_CRITICAL_MODULES — an AST rule matches Number(x) and UnaryExpression '+' correctly; a regex matches neither.

8. §1.5/§4.4: say how the control fixtures RUN. check.mjs invokes the scanners without --self-test, no npm script or CI step passes it, and no spec invokes it. Pair each scan with an architectural spec that calls its pure detector against both fixtures — the pattern check-no-silent-catch.mjs's own header points at.

9. §3.3: give the raw-SQL cast rule a detector that can see the real shape. A token scan for `sum(amount)` cannot see .sum('amount') or a knex-composed aggregate, and the rule's stated scope ('every money column and every sum() of one') has no fixture for the bare-column case. Either restrict the rule to literal SQL strings and say so as an honest limit, or specify a builder-aware check.

10. §4.3: change the events scan from 'contains an assertJsonSafe<…> call' to 'every exported payload type in the file appears as a type argument to assertJsonSafe', and add a control fixture with TWO payload types and one call.

11. §4.3: extend the assertJsonSafe scan and the stringify spec beyond src/events/. §4.1 names five machine surfaces (events, --json, the portal read model, the preview quote, exports); one gets a mechanism, while NEW-19-d is scoped to 'no published payload type'.

12. §4.3: note that JsonSafe<T> passes functions, Map and Set — a function type extends object, the mapped type over its keyof yields {}, and stringify silently drops the key. State it as a limit or add `T extends Function ? never`.

13. §2.3: reconcile SignedMinor and SignedMoney. signedDelta returns SignedMinor and toEntry consumes SignedMinor, while addSigned/negate/compareSigned/absolute all take SignedMoney, and no bridge is declared. As printed nothing produced by 'the ONLY producer' can be fed to any operation in the algebra, and the invariant-38 use ('compareSigned over difference') needs a zero the surface does not offer.

14. §1.3/§5.3: assertBoundedInteger fails on value <= 0 (verified in packages/ai/src/validate_config.ts). Scale 0 is legitimate for JPY/KRW/VND/CLP/XOF and for a whole-minor-unit rate. Specify a non-negative variant for both scale assertions, or boot refuses every zero-decimal currency.

15. §1.4: make MAX_CONTO_CURRENCY_SCALE a DEFAULT_/MAX_ pair per 00-foundation §5.8, or justify the hard cap on something other than ISO 4217 — a hardwired assumption about what a currency is, in a bundle named universal monetization.

16. §1.4: fix the DEFAULT_CONTO_MAX_AMOUNT_MINOR rationale. 'A sum of them still fits' is false at 9,223 addends (default) and 92 (max) against a bigint balance column. Re-derive from an expected entry count, or state the ceiling as a per-movement bound only and give the balance column's overflow posture as 22003.

17. §5.2: the doctor row conto.tax_band_declared must not tell the operator that 'nothing bounds the amounts entering sealed documents' when §1.2 applies maxAmountMinor to seam 'tax-resolver'. Reword it to what is actually unbounded — the share of line net — and drop 'there is no default here to relax', which is what makes §5.2 read stronger than it is.

18. §5.1: say explicitly that 04-extension-and-adoption.md's 'finite integer, coherent sign, lines summing to the total' sentence is REPLACED, and give the replacement text. While there, resolve whether TaxDecision carries a declared total — as typed it does not, which makes 'lines summing to the declared total' the tautology the finding's verdict warned about.

19. §1.2: add an 'ai-cost' (or 'price-book') member to AmountSeam. The union is declared closed with a total Record<AmountSeam, RunbookAnchor> and does not cover the third run site §1.3 specifies.

20. §1.1/Blast radius: note that adding isExactNumeral to core's /sdk is a one-way door under D7 — /sdk is stable and goldened, so 'deprecation with a date, never withdrawal' applies and the core tenancy package owns a money grammar permanently. 'A reviewable diff rather than a silent one' describes the review, not the commitment.

21. Correct the §3.4 citation: the RLS probe is gated on the isolation.rowScopeRls config flag (isolation_wiring.ts:87-101), not on 'a driver choice'. The contrast the paragraph draws still holds; the fact as stated does not.

