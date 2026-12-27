import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { privateDirectory, readPrivateFile } from './privateDirectory'

const draftDirectory = (path?: string) => privateDirectory('LUMINFRAME_DRAFT_DIR', path)

test('drafts require explicit private storage outside the checkout, including symlinked parents', t => {
  const temp = mkdtempSync(join(tmpdir(), 'luminframe-location-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  symlinkSync(process.cwd(), join(temp, 'alias'), 'dir')
  assert.equal(draftDirectory(), undefined)
  assert.throws(() => draftDirectory('drafts'), /absolute/)
  assert.throws(() => draftDirectory(join(process.cwd(), 'public')), /outside/)
  assert.throws(() => draftDirectory(join(temp, 'alias', 'new', 'drafts')), /outside/)
  assert.equal(draftDirectory(join(temp, 'new', 'drafts')), join(realpathSync(temp), 'new', 'drafts'))
})

test('bounded reads reject external paths, oversized files and links', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'luminframe-file-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, '1.wav'), 'bytes', { mode: 0o600 })
  symlinkSync(join(dir, '1.wav'), join(dir, '2.wav'))
  await assert.rejects(readPrivateFile(dir, '../1.wav', 5))
  await assert.rejects(readPrivateFile(dir, '2.wav', 5))
  await assert.rejects(readPrivateFile(dir, '1.wav', 4))
  await assert.rejects(readPrivateFile(dir, '1.wav', 5, AbortSignal.abort()), { name: 'AbortError' })
  assert.equal((await readPrivateFile(dir, '1.wav', 5)).toString(), 'bytes')
})
