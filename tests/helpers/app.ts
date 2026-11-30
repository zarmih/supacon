import { vi } from 'vitest'
import { startApp, type AppHandle } from '../../src/ui/controller'
import { memoryStore, STORAGE_KEY, type KeyValue } from '../../src/store/storage'
import type { Database } from '../../src/domain/types'

/**
 * Drives the real controller in happy-dom through the DOM, the way a person does: clicks on
 * [data-action] elements, typing into fields, hash navigation and timers. Every listener the app
 * adds to window or document is removed afterwards, so one test cannot hear another's app.
 */
export interface Harness {
  root: HTMLElement
  kv: KeyValue
  handle: AppHandle
  /** Current database as stored. */
  stored(): Database | null
  html(): string
  text(): string
  heading(): string
  /** Clicks the first element with this data-action (and data-value / data-path when given). */
  act(action: string, value?: string, attr?: 'value' | 'path'): void
  /** Clicks any element by selector. */
  click(selector: string): void
  has(selector: string): boolean
  type(id: string, value: string): void
  change(id: string, value: string): void
  submit(selector?: string): void
  key(key: string, init?: KeyboardEventInit): void
  go(hash: string): void
  advance(ms: number): void
  dispose(): void
}

type Listener = [EventTarget, string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined]

export function mountApp(options: { kv?: KeyValue; hash?: string; seed?: Database } = {}): Harness {
  const kv = options.kv ?? memoryStore()
  if (options.seed) kv.set(STORAGE_KEY, JSON.stringify(options.seed))
  const listeners: Listener[] = []
  for (const target of [window, document] as EventTarget[]) {
    const original = target.addEventListener.bind(target)
    vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, opts) => {
      if (listener) listeners.push([target, type, listener, opts])
      original(type, listener, opts)
    })
  }
  document.head.innerHTML = '<meta name="theme-color" content="#100e0c">'
  document.body.innerHTML = '<div id="app"></div>'
  history.replaceState(null, '', options.hash ?? '#/today')
  const root = document.getElementById('app') as HTMLElement
  const handle = startApp(root, kv)

  const find = (selector: string): HTMLElement => {
    const element = root.querySelector<HTMLElement>(selector) ?? document.querySelector<HTMLElement>(selector)
    if (!element) throw new Error(`No element for ${selector} on "${heading()}"`)
    return element
  }
  /**
   * happy-dom fires hashchange from its own (real) timer, after the test has moved on. Fire it
   * synchronously instead whenever the app changed the hash; the late native event then finds the
   * route unchanged and only redraws.
   */
  let lastHash = location.hash
  const settle = () => {
    if (location.hash !== lastHash) {
      lastHash = location.hash
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    }
  }
  const heading = () => root.querySelector('h1')?.textContent?.trim() ?? ''
  const harness: Harness = {
    root,
    kv,
    handle,
    stored: () => {
      const raw = kv.get(STORAGE_KEY)
      return raw ? (JSON.parse(raw) as Database) : null
    },
    html: () => root.innerHTML,
    text: () => root.textContent ?? '',
    heading,
    act(action, value, attr = 'value') {
      const extra = value === undefined ? '' : `[data-${attr}="${CSS.escape(value)}"]`
      find(`[data-action="${action}"]${extra}`).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      settle()
    },
    click(selector) {
      find(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      settle()
    },
    has: (selector) => root.querySelector(selector) !== null,
    type(id, value) {
      const element = find(`#${id}`) as HTMLInputElement
      element.value = value
      element.dispatchEvent(new Event('input', { bubbles: true }))
    },
    change(id, value) {
      const element = find(`#${id}`) as HTMLInputElement
      element.value = value
      element.dispatchEvent(new Event('change', { bubbles: true }))
    },
    submit(selector = 'form') {
      find(selector).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      settle()
    },
    key(key, init = {}) {
      const target = (document.activeElement as HTMLElement | null) ?? document.body
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
      settle()
    },
    go(hash) {
      history.replaceState(null, '', hash)
      lastHash = location.hash
      window.dispatchEvent(new HashChangeEvent('hashchange'))
      settle()
    },
    advance(ms) {
      vi.advanceTimersByTime(ms)
      settle()
    },
    dispose() {
      for (const [target, type, listener, opts] of listeners) target.removeEventListener(type, listener, opts)
      vi.clearAllTimers()
      vi.restoreAllMocks()
      document.body.innerHTML = ''
    },
  }
  return harness
}

/** Onboards with the given presets and returns on Today. */
export function onboard(h: Harness, presets: string[] = ['instagram'], path: 'protocol' | 'free' = 'protocol'): void {
  for (const id of presets) h.act('preset', id)
  h.act('begin', path, 'path')
}
