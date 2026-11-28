import { describe, expect, it } from 'vitest'
import {
  cspPlugin,
  DEV_CSP_DIRECTIVES,
  getDevMetaCsp,
  getHeaderCsp,
  getMetaCsp,
  serializeCsp,
  STRICT_CSP_DIRECTIVES,
  STRICT_CSP_HEADER_DIRECTIVES,
} from '../src/security/csp'

describe('Content Security Policy (CSP)', () => {
  describe('Directives and Serializer', () => {
    it('serializes directive dictionary into valid CSP format', () => {
      const serialized = serializeCsp({
        'default-src': ["'self'"],
        'object-src': ["'none'"],
      })
      expect(serialized).toBe("default-src 'self'; object-src 'none'")
    })

    it('handles string directive sources and filters out empty directives', () => {
      const serialized = serializeCsp({
        'default-src': "'self'",
        'img-src': ["'self'", 'data:'],
        'empty-src': [],
      })
      expect(serialized).toBe("default-src 'self'; img-src 'self' data:")
    })

    it('contains no unsafe-eval anywhere in any directive', () => {
      for (const [directive, sources] of Object.entries(STRICT_CSP_DIRECTIVES)) {
        for (const source of sources) {
          expect(source, `Directive ${directive} contains unsafe-eval`).not.toContain('unsafe-eval')
        }
      }

      for (const [directive, sources] of Object.entries(STRICT_CSP_HEADER_DIRECTIVES)) {
        for (const source of sources) {
          expect(source, `Header directive ${directive} contains unsafe-eval`).not.toContain('unsafe-eval')
        }
      }
    })

    it('script-src does not contain unsafe-inline', () => {
      const scriptSrc = STRICT_CSP_DIRECTIVES['script-src']
      expect(scriptSrc).toBeDefined()
      expect(scriptSrc).toContain("'self'")
      expect(scriptSrc).not.toContain("'unsafe-inline'")

      const headerScriptSrc = STRICT_CSP_HEADER_DIRECTIVES['script-src']
      expect(headerScriptSrc).not.toContain("'unsafe-inline'")
    })

    it('object-src is none', () => {
      expect(STRICT_CSP_DIRECTIVES['object-src']).toEqual(["'none'"])
      expect(STRICT_CSP_HEADER_DIRECTIVES['object-src']).toEqual(["'none'"])
    })

    it('base-uri is self', () => {
      expect(STRICT_CSP_DIRECTIVES['base-uri']).toEqual(["'self'"])
      expect(STRICT_CSP_HEADER_DIRECTIVES['base-uri']).toEqual(["'self'"])
    })

    it('form-action is self', () => {
      expect(STRICT_CSP_DIRECTIVES['form-action']).toEqual(["'self'"])
      expect(STRICT_CSP_HEADER_DIRECTIVES['form-action']).toEqual(["'self'"])
    })

    it('style-src contains self and unsafe-inline for innerHTML and dynamic styles', () => {
      expect(STRICT_CSP_DIRECTIVES['style-src']).toContain("'self'")
      expect(STRICT_CSP_DIRECTIVES['style-src']).toContain("'unsafe-inline'")
    })

    it('font-src allows data: because Vite inlines small woff2 subsets as data URLs', () => {
      expect(STRICT_CSP_DIRECTIVES['font-src']).toContain("'self'")
      expect(STRICT_CSP_DIRECTIVES['font-src']).toContain('data:')
      expect(STRICT_CSP_HEADER_DIRECTIVES['font-src']).toContain('data:')
    })

    it('header variant contains frame-ancestors none while meta variant does not', () => {
      expect(STRICT_CSP_HEADER_DIRECTIVES['frame-ancestors']).toEqual(["'none'"])
      expect(STRICT_CSP_DIRECTIVES['frame-ancestors']).toBeUndefined()

      const headerSerialized = getHeaderCsp()
      expect(headerSerialized).toContain("frame-ancestors 'none'")

      const metaSerialized = getMetaCsp()
      expect(metaSerialized).not.toContain('frame-ancestors')
    })

    it('dev variant allows local websocket connections for Vite HMR', () => {
      expect(DEV_CSP_DIRECTIVES['connect-src']).toContain('ws://127.0.0.1:*')
      expect(DEV_CSP_DIRECTIVES['connect-src']).toContain('ws://localhost:*')
      expect(getDevMetaCsp()).toContain('ws://127.0.0.1:*')
    })
  })

  describe('Vite Plugin HTML transform', () => {
    it('applies to build only by default', () => {
      const plugin = cspPlugin()
      expect(plugin.name).toBe('vite-plugin-csp-meta')
      expect(plugin.apply).toBe('build')
    })

    it('transforms HTML and injects the CSP meta tag into <head>', () => {
      const plugin = cspPlugin()
      const sampleHtml = `<!doctype html>
<html>
  <head>
    <title>Test</title>
  </head>
  <body><div id="app"></div></body>
</html>`

      const transformFn = typeof plugin.transformIndexHtml === 'function' ? plugin.transformIndexHtml : (plugin.transformIndexHtml as any)?.handler
      expect(transformFn).toBeDefined()

      const result = transformFn.call({} as any, sampleHtml, {} as any)
      const transformedHtml = typeof result === 'string' ? result : result?.html

      expect(transformedHtml).toContain('<meta http-equiv="Content-Security-Policy" content="')
      expect(transformedHtml).toContain("default-src 'self'")
      expect(transformedHtml).toContain("script-src 'self'")
      expect(transformedHtml).toContain("object-src 'none'")
      expect(transformedHtml).toContain("base-uri 'self'")
      expect(transformedHtml).not.toContain('frame-ancestors')
    })

    it('does not duplicate CSP meta tag if already present', () => {
      const plugin = cspPlugin()
      const htmlWithCsp = `<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'self'" /></head></html>`
      const transformFn = typeof plugin.transformIndexHtml === 'function' ? plugin.transformIndexHtml : (plugin.transformIndexHtml as any)?.handler

      const result = transformFn.call({} as any, htmlWithCsp, {} as any)
      expect(result).toBe(htmlWithCsp)
    })

    it('successfully transforms the actual index.html file', async () => {
      const fs: any = await import('' + 'node:fs')
      const path: any = await import('' + 'node:path')
      const plugin = cspPlugin()
      const realHtml = fs.readFileSync(path.resolve('index.html'), 'utf8')
      const transformFn = typeof plugin.transformIndexHtml === 'function' ? plugin.transformIndexHtml : (plugin.transformIndexHtml as any)?.handler

      const result = transformFn.call({} as any, realHtml, {} as any)
      const transformedHtml = typeof result === 'string' ? result : result?.html

      expect(transformedHtml).toContain('<meta http-equiv="Content-Security-Policy"')
      expect(transformedHtml).toContain(getMetaCsp())
    })

    it('injects dev variant when dev option is enabled', () => {
      const plugin = cspPlugin({ dev: true })
      expect(plugin.apply).toBeUndefined()

      const transformFn = typeof plugin.transformIndexHtml === 'function' ? plugin.transformIndexHtml : (plugin.transformIndexHtml as any)?.handler
      const sampleHtml = '<html><head></head><body></body></html>'
      const result = transformFn.call({} as any, sampleHtml, {} as any)
      const transformedHtml = typeof result === 'string' ? result : result?.html

      expect(transformedHtml).toContain('ws://127.0.0.1:*')
    })
  })
})
