# @integration/evals

The scored evaluation tier. It asks a **real model** to read documents whose right
answer somebody already checked by hand, and reports precision and recall per
document family.

It exists because production telemetry cannot answer the question. Telemetry
measures **drift**: it can tell you the answers changed, never that they were
right, because nothing in a live request knows the truth. The only thing that does
is a corpus a human reviewed.

## What it measures, and what it does not

The turns are built by `buildExtractTurns` and the answer is validated and re-asked
by `extractWithRepair` — the same two functions the extract controller calls. So
this tier measures **the model, the schema and the prompt**.

It does not measure the HTTP gates, the budget, the router or the audit chain.
Those have their own tiers, and putting them in this path would score a quota
refusal as a model that could not read an invoice.

## Running it

```bash
npm run test:evals:run --workspace @adonisjs-lasagna/ai
EVAL_MODEL=<a model id> npm run test:evals:run --workspace @adonisjs-lasagna/ai
```

Two prerequisites, and the tier self-skips without either:

- **The corpus**, under `golden/` (git-ignored) with expectations in `expected/`.
- **A provider key**, `ANTHROPIC_API_KEY`. Every run costs money.

A job that owns a corpus sets `REQUIRE_EVAL_SET=1`, which turns any skip in the
tier into a hard failure. Without it, a machine with no corpus reports the tier
green having scored nothing, and that green is indistinguishable from a perfect
model.

## The layout, and why the split is where it is

```
expected/            TRACKED     what a human decided
  floors.json                    the bar each family must clear
  <case>.json                    one document's right answer
golden/              IGNORED     the documents themselves
schemas.ts           TRACKED     the schemas the corpus is read with
```

The documents are ignored because a corpus worth scoring against is made of real
papers with real names and real amounts on them, and a public repository is the
last place those belong. The expectations are tracked because they are a decision,
and a decision belongs in code review.

That split has a consequence worth stating plainly rather than discovering: **this
tier can only run where the corpus is.** In a fork's CI it skips, and its green
means "skipped". `REQUIRE_EVAL_SET=1` is the only thing that makes the green mean
anything, and it is the corpus owner's job to set it.

`schemas.ts` is tracked for a different reason: a `.ts` under `tests/` is
typechecked by the package tsconfig, so a git-ignored one would be checked locally
and invisible to CI. Data can be ignored; code that has to compile cannot.

## Writing an expectation

One JSON file per document, named however you like.

```json
{
  "document": "acme-2026-03.txt",
  "family": "invoices",
  "schema": "invoice",
  "value": {
    "supplier": "Acme Ltd",
    "invoiceNumber": "A-2026-0031",
    "issuedOn": "2026-03-14",
    "total": "1234.10",
    "lines": [{ "label": "Widget", "quantity": "2", "amount": "617.05" }]
  },
  "comparisons": { "supplier": "normalized" }
}
```

- `document` is a plain file name inside `golden/`. Text is sent as text; a `.png`,
  `.jpg`, `.jpeg`, `.webp` or `.gif` goes through the same image gate a request
  does, so a file whose extension lies about its bytes is refused here too.
- `family` is **your** word for the group. The package never decides that invoices
  and delivery notes are different things; you do, in your vocabulary.
- `value` is the right answer in the shape the extraction returns. `null` means
  "there is nothing here to find", and a model that fills it anyway is scored as a
  precision failure.
- `comparisons` is optional and per index-free path. Only `exact` (the default) and
  `normalized` (trim, collapse whitespace, case-fold) exist. There is no third
  mode on purpose: anything fuzzier is a guess about what counts as the same
  answer, and a guess in a scorer does not make the model better, it makes the
  number bigger.
- A path the schema marks `x-exact` **cannot** be compared `normalized`. That is an
  error rather than a silent downgrade, because the mark is a claim that a digit
  matters.

## Floors

`expected/floors.json` declares the bar, per family:

```json
{
  "invoices": { "minPrecision": 0.95, "minRecall": 0.9 }
}
```

Every family present in the corpus **must** have one. A family that is scored but
never asserted turns this tier into a report, and a report cannot go red: the run
would pass having watched a model get worse. So an unfloored family fails the load.

The numbers are yours. The package ships none, because a floor is a statement about
what your business can tolerate being wrong, and nobody else can make it.

## Reading the output

Precision and recall are reported **separately**, at every level, because they fail
differently and are fixed differently:

- **Recall** is low when the model leaves fields null. That points at the prompt or
  at the document.
- **Precision** is low when the model fills fields with things that are not true.
  That points at the model.

A single blended number hides which one you have. `exact drift` is called out on
its own line for the same reason: an amount off by a cent and a wrong company name
are both wrong answers, but the first is a number that went through a float and the
second is a comprehension failure, and only one of them is fixed by rewriting a
prompt.

## Choosing a model with it

Point `EVAL_MODEL` at a different model and run the same corpus. That answers the
question no published benchmark can — not "which model is best" but "which model is
best **at my documents**" — and it is the only defence that keeps working as the
shortlist grows.
