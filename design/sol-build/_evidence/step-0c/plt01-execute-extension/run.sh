#!/usr/bin/env bash
# Runs every probe compile, records exit codes and full tsc output under tsc-output/.
cd "$(dirname "$0")"
mkdir -p tsc-output
node strip_directives.mjs | tee tsc-output/strip.txt
echo "tsc $(./node_modules/.bin/tsc --version)" | tee tsc-output/version.txt
summary=tsc-output/SUMMARY.txt
: > "$summary"
for v in smoke a b c mutants mutants_raw negative residue; do
  ./node_modules/.bin/tsc -p tsconfig.$v.json > tsc-output/$v.txt 2>&1
  code=$?
  errs=$(grep -c 'error TS' tsc-output/$v.txt)
  printf '%-12s exit=%s errors=%s\n' "$v" "$code" "$errs" | tee -a "$summary"
done
