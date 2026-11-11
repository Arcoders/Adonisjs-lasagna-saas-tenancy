// The unit runner is one line, and the line is sol's harness rather than a copy of it.
//
// Importing the kernel's runner by a relative source path is the shape the frozen
// `satellite-template` used against `satellite-test-kit`, and sol's copy of that kit carries
// the note that its other consumers rewire to this home later. Writing a fresh runner here
// instead would have reintroduced what this one already repairs: a glob matching no spec
// exits 0, and japa's error printer crashes on this tree and takes the failure tally with
// it. `allowEmpty` stays at its default of false, so a satellite whose specs stop being
// discovered fails rather than passing over nothing.
//
// The tally it prints carries the `sol test harness:` marker. That marker counts RUNS, so a
// cadence over four packages prints four of them, one per run, which is what it is for even
// though the word names the kernel.
import { runUnitSuite } from '../../sol/tests/helpers/runner_entries.js'

runUnitSuite()
