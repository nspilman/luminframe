import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { draftDirectory } from './draftDirectory'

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
