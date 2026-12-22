// The one-time userData seed (1.31.19): EQ Zera moved out of %APPDATA%\everquest-companion,
// which it shared with the upstream EverQuest Companion. These pin what gets copied, that the
// old dir is never touched, and that it can only ever run once.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SEED_STAMP, seedUserData } from '../src/main/userDataSeed.ts'

function fixture(): {
  base: string
  prev: string
  legacy: string
  target: string
} {
  const base = mkdtempSync(join(tmpdir(), 'eqz-seed-'))
  const prev = join(base, 'everquest-companion')
  mkdirSync(join(prev, 'checkpoints'), { recursive: true })
  writeFileSync(join(prev, 'checkpoints', 'a.ckpt'), 'ckpt')
  writeFileSync(join(prev, 'everquest-companion-progress.json'), '{"v":15}')
  writeFileSync(join(prev, 'resist-ledger.json'), '{}')
  mkdirSync(join(prev, 'Local Storage', 'leveldb'), { recursive: true })
  writeFileSync(join(prev, 'Local Storage', 'leveldb', '000003.log'), 'ls')
  writeFileSync(join(prev, 'Local Storage', 'leveldb', 'LOCK'), '')
  mkdirSync(join(prev, 'GPUCache'))
  writeFileSync(join(prev, 'GPUCache', 'data_0'), 'x')
  writeFileSync(join(prev, 'errors.log'), 'old errors')
  writeFileSync(join(prev, 'lockfile'), '')
  const legacy = join(base, 'eq-tools')
  mkdirSync(legacy)
  writeFileSync(join(legacy, 'eq-tools-progress.json'), '{"legacy":true}')
  writeFileSync(join(legacy, 'message-overlay.json'), '{}')
  writeFileSync(join(legacy, 'junk.bin'), 'x')
  return { base, prev, legacy, target: join(base, 'eq-zera') }
}

const sources = (f: ReturnType<typeof fixture>) => [
  { dir: f.prev, mode: 'all' as const },
  {
    dir: f.legacy,
    mode: 'allowlist' as const,
    entries: ['eq-tools-progress.json', 'message-overlay.json'],
    rename: { 'eq-tools-progress.json': 'everquest-companion-progress.json' }
  }
]

test('copies state from the previous dir and skips Chromium noise', () => {
  const f = fixture()
  const before = readdirSync(f.prev).sort()
  const r = seedUserData(f.target, sources(f))
  assert.equal(r.from, f.prev)
  assert.deepEqual(r.failed, [])
  assert.equal(
    readFileSync(join(f.target, 'everquest-companion-progress.json'), 'utf8'),
    '{"v":15}'
  )
  assert.equal(readFileSync(join(f.target, 'checkpoints', 'a.ckpt'), 'utf8'), 'ckpt')
  assert.ok(existsSync(join(f.target, 'resist-ledger.json')))
  assert.ok(existsSync(join(f.target, 'Local Storage', 'leveldb', '000003.log')))
  assert.ok(!existsSync(join(f.target, 'Local Storage', 'leveldb', 'LOCK')))
  for (const skipped of ['GPUCache', 'errors.log', 'lockfile']) {
    assert.ok(!existsSync(join(f.target, skipped)), `${skipped} should not be copied`)
  }
  assert.ok(existsSync(join(f.target, SEED_STAMP)))
  // The old dir is left exactly as it was.
  assert.deepEqual(readdirSync(f.prev).sort(), before)
})

test('never runs twice: an existing target is left alone', () => {
  const f = fixture()
  mkdirSync(f.target)
  writeFileSync(join(f.target, 'everquest-companion-progress.json'), '{"mine":1}')
  const r = seedUserData(f.target, sources(f))
  assert.equal(r.from, null)
  assert.equal(
    readFileSync(join(f.target, 'everquest-companion-progress.json'), 'utf8'),
    '{"mine":1}'
  )
})

test('falls back to the eq-tools allowlist, renaming the store file', () => {
  const f = fixture()
  const r = seedUserData(
    f.target,
    sources(f).map((s) => (s.mode === 'all' ? { ...s, dir: join(f.base, 'missing') } : s))
  )
  assert.equal(r.from, f.legacy)
  assert.equal(
    readFileSync(join(f.target, 'everquest-companion-progress.json'), 'utf8'),
    '{"legacy":true}'
  )
  assert.ok(existsSync(join(f.target, 'message-overlay.json')))
  assert.ok(!existsSync(join(f.target, 'junk.bin')))
})

test('a fresh machine gets nothing and no target dir is created', () => {
  const base = mkdtempSync(join(tmpdir(), 'eqz-seed-'))
  const target = join(base, 'eq-zera')
  const r = seedUserData(target, [{ dir: join(base, 'everquest-companion'), mode: 'all' }])
  assert.equal(r.from, null)
  assert.ok(!existsSync(target))
})
