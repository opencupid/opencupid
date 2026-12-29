import { vi } from 'vitest'

// Services enqueue jobs, so importing one opens a queue. Unit tests must never
// connect to Redis or add jobs that a running worker would pick up.
vi.mock('@/lib/redis', () => ({ bullConnection: {} }))
vi.mock('bullmq', () => ({
  Queue: class {
    add = vi.fn()
    upsertJobScheduler = vi.fn()
  },
}))
