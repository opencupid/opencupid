import type { Job } from 'bullmq'

/**
 * An `onProgress` callback that shows the job's progress in Bull Board as a
 * percentage, with one Redis write per percent rather than per item.
 */
export function percentProgress(job: Pick<Job, 'updateProgress'>) {
  let reported = 0
  return async (done: number, total: number): Promise<void> => {
    const percent = Math.floor((done / total) * 100)
    if (percent > reported) {
      reported = percent
      await job.updateProgress(percent)
    }
  }
}
