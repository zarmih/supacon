import { describe, expect, it, vi } from 'vitest'
import { createPersistRequester, estimate, persist, persisted, type StorageManagerLike } from '../src/store/durability'

function manager(overrides: Partial<StorageManagerLike> = {}): StorageManagerLike {
  return {
    persisted: vi.fn(async () => false),
    persist: vi.fn(async () => true),
    estimate: vi.fn(async () => ({ usage: 1200, quota: 5_000_000 })),
    ...overrides,
  }
}

describe('storage durability wrapper', () => {
  it('answers "unavailable" without the API', async () => {
    expect(await persisted(null)).toBe('unavailable')
    expect(await persist(null)).toBe('unavailable')
    expect(await estimate(null)).toBeNull()
    expect(await persisted({})).toBe('unavailable')
    expect(await persist({})).toBe('unavailable')
    expect(await estimate({})).toBeNull()
  })

  it('maps the browser answer to protected / best-effort', async () => {
    expect(await persisted(manager({ persisted: async () => true }))).toBe('protected')
    expect(await persisted(manager())).toBe('best-effort')
    expect(await persist(manager())).toBe('protected')
    expect(await persist(manager({ persist: async () => false }))).toBe('best-effort')
  })

  it('never throws when the browser rejects', async () => {
    const broken = manager({
      persisted: async () => Promise.reject(new Error('denied')),
      persist: async () => Promise.reject(new Error('denied')),
      estimate: async () => Promise.reject(new Error('denied')),
    })
    expect(await persisted(broken)).toBe('unavailable')
    expect(await persist(broken)).toBe('unavailable')
    expect(await estimate(broken)).toBeNull()
  })

  it('returns usage and quota only when both are numbers', async () => {
    expect(await estimate(manager())).toEqual({ usage: 1200, quota: 5_000_000 })
    expect(await estimate(manager({ estimate: async () => ({ usage: 10 }) }))).toBeNull()
  })

  it('keeps `this` bound to the manager', async () => {
    const real = {
      granted: true,
      async persisted(this: { granted: boolean }) {
        return this.granted
      },
    }
    expect(await persisted(real)).toBe('protected')
  })

  it('calls persist() at most once', async () => {
    const m = manager()
    const request = createPersistRequester(m)
    const answers = await Promise.all([request(), request(), request()])
    expect(answers).toEqual(['protected', 'protected', 'protected'])
    expect(await request()).toBe('protected')
    expect(m.persist).toHaveBeenCalledTimes(1)
  })

  it('does not call persist() when the data is already protected', async () => {
    const m = manager({ persisted: vi.fn(async () => true) })
    expect(await createPersistRequester(m)()).toBe('protected')
    expect(m.persist).not.toHaveBeenCalled()
  })
})
