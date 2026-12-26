import { AtpAgent } from '@atproto/api'
import { EFFECT_COLLECTION, FEATURED_COLLECTION_URI, LUMINFRAME_DID as did } from '../src/effects-contract'
import { resolveIdentity, readRecordPages } from '../src/infrastructure/atproto/publicNetwork'
import { readRecordByUri, type RawRecord } from '../src/infrastructure/atproto/repoRecords'
import { featuredPlan } from './featuredPlan'
import { loginFromEnv } from './atp'

async function run() {
  const args = process.argv.slice(2)
  const pack = args[0] === '--essentials' ? 'essentials' : 'revisions'
  if (pack === 'essentials') args.shift()
  const mode = args[0] ?? '--check'
  if (args.length > 1 || !['--check', '--stage', '--activate'].includes(mode)) {
    throw Error('Expected --check, --stage or --activate.')
  }
  const { pds, handle } = await resolveIdentity(did)
  if (!pds || handle !== 'luminframe.com') throw Error('Cannot verify the luminframe.com publisher.')
  const reader = new AtpAgent({ service: pds })
  const inspect = async () => {
    const { data: { cid } } = await reader.com.atproto.sync.getLatestCommit({ did })
    if (!cid) throw Error('Missing repository version.')
    const [featured, records] = await Promise.all([
      readRecordByUri(FEATURED_COLLECTION_URI), readRecordPages<RawRecord>(pds, did, EFFECT_COLLECTION),
    ])
    if (!featured) throw Error('Missing featured collection.')
    const plan = featuredPlan(featured, records, new Date().toISOString(), pack)
    console.log(`@${handle} has ${records.length} effects and would feature ${plan.update.value.effects.length}.`)
    console.log(`${plan.creates.length} new records, ${plan.additions.length} additions, ${plan.replacements.length} featured replacements pending.`)
    console.log(`${plan.update.value.categories.length} categorized effects. Collection update ${plan.updateNeeded ? 'pending' : 'complete'}.`)
    if (plan.replacements.length) console.log(plan.replacements.join(', '))
    return { ...plan, cid }
  }
  const plan = await inspect()
  if (mode === '--check') return console.log('Read-only check complete.')
  if (mode === '--activate' && plan.creates.length) throw Error('Stage and verify all versions before activation.')
  const writes = mode === '--stage' ? plan.creates : (plan.updateNeeded ? [plan.update] : [])
  if (!writes.length) return console.log('Already up to date.')
  const agent = await loginFromEnv()
  if (agent.assertDid !== did) throw Error('Only the luminframe.com account can publish this migration.')
  await agent.com.atproto.repo.applyWrites({ repo: did, writes, swapCommit: plan.cid })
  const after = await inspect()
  if (after.creates.length || (mode === '--activate' && after.updateNeeded)) {
    throw Error('Could not verify the published changes. Run the read-only check before retrying.')
  }
  console.log('Public records verified.')
}

run().catch(error => {
  console.error(error instanceof Error ? error.message : 'Publishing failed.')
  process.exitCode = 1
})
