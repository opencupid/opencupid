import type { Job } from 'bullmq'
import { sendSmileDigests } from '@/services/smileDigest.service'

export async function processSmileDigestJob(job: Pick<Job, 'log'>): Promise<void> {
  const count = await sendSmileDigests(new Date(), async (profileId, smiles) => {
    await job.log(`queued email for ${profileId}: ${smiles} new`)
  })
  await job.log(`Done — ${count} email(s)`)
}
