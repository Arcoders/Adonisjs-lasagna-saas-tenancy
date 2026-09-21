// Corrected instrument. A content hash cannot see an idempotent overwrite, so the
// write is detected by a SENTINEL (the file cannot come back as a census unless
// something wrote it) and, independently, by mtime. Both, because either alone
// has a way of being wrong.
import { cpSync, mkdtempSync, rmSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const REPO = 'C:/LASAGNA'
const SENTINEL = 'SENTINEL-NOT-A-CENSUS\n'

function run(label, { plantSentinel }) {
  const scratch = mkdtempSync(join(tmpdir(), 'repro-d1b-'))
  cpSync(join(REPO, 'design'), join(scratch, 'design'), { recursive: true })
  const out = join(scratch, 'design/sol-build/_evidence/abi-partition.json')
  if (plantSentinel) writeFileSync(out, SENTINEL)
  const before = { size: statSync(out).size, mtime: statSync(out).mtimeMs }
  const script = join(scratch, 'design/sol-build/_evidence/abi-partition.mjs')
  let status = 0
  try {
    execFileSync(process.execPath, [script, '--corpus', scratch, '--print'],
      { encoding: 'utf8', stdio: 'pipe', cwd: REPO })
  } catch (e) { status = e.status ?? -1 }
  const after = { size: statSync(out).size, mtime: statSync(out).mtimeMs }
  const body = readFileSync(out, 'utf8')
  console.log(`\n### ${label}`)
  console.log(`  exit               : ${status}`)
  console.log(`  bytes  ${before.size} -> ${after.size}`)
  console.log(`  mtime moved        : ${before.mtime !== after.mtime}`)
  console.log(`  still the sentinel : ${body === SENTINEL}`)
  console.log(`  VERDICT            : ${before.mtime !== after.mtime ? 'THE --print RUN WROTE' : 'no write'}`)
  rmSync(scratch, { recursive: true, force: true })
}

// A. the real committed census in place: an idempotent overwrite, which is the
//    shape a path:size fingerprint and a content hash both miss.
run('A. census in place, identical bytes written back', { plantSentinel: false })
// B. a sentinel in its place: the write becomes undeniable.
run('B. sentinel in its place', { plantSentinel: true })
