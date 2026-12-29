import type { Job } from 'bullmq'
import type { MatchQueueJobData } from '@/queues/matchQueueQueue'
import { syncAllDatingProfiles, syncProfile, type SyncChanges } from '@/services/matchQueue.service'
import { percentProgress } from './percentProgress'

export async function processMatchQueueSyncJob(job: Job<MatchQueueJobData>): Promise<void> {
  const logSynced = async (
    profileId: string,
    { added, enabled, disabled, closed }: SyncChanges
  ) => {
    await job.log(
      `synced ${profileId}: ${added} added, ${enabled} enabled, ${disabled} disabled, ${closed} closed`
    )
  }

  const { profileId } = job.data
  if (profileId) {
    await logSynced(profileId, await syncProfile(profileId))
    return
  }
  const count = await syncAllDatingProfiles({
    onSynced: logSynced,
    onProgress: percentProgress(job),
  })
  await job.log(`Done — ${count} profile(s)`)
}
