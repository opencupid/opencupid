import type { Job } from 'bullmq'
import type { MatchQueueJobData } from '@/queues/matchQueueQueue'
import { syncAllDatingProfiles, syncProfile } from '@/services/matchQueue.service'

export async function processMatchQueueSyncJob(job: Job<MatchQueueJobData>): Promise<void> {
  const { profileId } = job.data
  if (profileId) {
    await syncProfile(profileId)
    return
  }
  const count = await syncAllDatingProfiles()
  await job.log(`Synced ${count} profile(s)`)
}
