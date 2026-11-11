# expected/

Tracked. One `<case>.json` per document, plus `floors.json`.

The format, what each field means and why there are only two comparison modes are
documented one directory up, in `../README.md`. Nothing is shipped here: an
expectation names a document under `golden/`, and `golden/` is git-ignored, so a
tracked example would be a reviewed expectation with no file behind it — which is
exactly the drift the loader refuses to start with.

An empty directory is the normal state. The tier reports itself skipped, and
`REQUIRE_EVAL_SET=1` is what turns that skip into a failure on a job that owns a
corpus.
