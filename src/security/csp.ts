import type { Plugin } from 'vite'

export type CspDirectives = Record<string, readonly string[] | string[] | string>

/**
 * Strict Content-Security-Policy directives for Supacon (local-only PWA).
 *
 * Directive rationale:
 * - default-src 'self': Fallback restriction to same-origin for all fetch and resource loading.
 * - script-src 'self': Only allow bundled scripts from same origin. No 'unsafe-inline' or 'unsafe-eval'
 *   is permitted, preventing inline script injection and arbitrary evaluation.
 * - style-src 'self' 'unsafe-inline': Required because inline style attributes are rendered via innerHTML
 *   (e.g., progress bar / heatmap widths in src/ui/screens/journal.ts, insights.ts, report.ts) and dynamic
 *   element.style properties set in src/ui/controller.ts.
 * - img-src 'self' data: blob:: Icons and manifest images are loaded from 'self'. data: and blob: URLs
 *   are permitted for inline SVGs/data URIs and blob object URLs created during export or previews.
 * - font-src 'self' data:: Variable fonts (Literata, Manrope) are self-hosted and loaded from same-origin
 *   woff2 files. data: is required because Vite inlines small woff2 subsets (< assetsInlineLimit) as
 *   base64 data: URLs inside the bundled CSS @font-face rules.
 * - connect-src 'self': Local-only app with no backend API; service worker asset precaching and same-origin fetches only.
 * - media-src 'self' data: blob:: Audio chime synthesis in src/platform/audio.ts uses the Web Audio API;
 *   data: and blob: sources are allowed for dynamic audio buffers or media blobs if needed.
 * - worker-src 'self': Workbox service worker (/sw.js) is registered and executed from same-origin.
 * - manifest-src 'self': Web app manifest (/manifest.webmanifest) is fetched from same-origin.
 * - object-src 'none': Disallow plugins (<object>, <embed>, <applet>) completely to eliminate legacy execution surfaces.
 * - base-uri 'self': Prevents DOM-based base tag hijacking by restricting <base href> to same-origin.
 * - form-action 'self': Restricts form action targets to same-origin.
 */
export const STRICT_CSP_DIRECTIVES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'default-src': ["'self'"],
  'script-src': ["'self'"],
  'style-src': ["'self'", "'unsafe-inline'"],
  'img-src': ["'self'", 'data:', 'blob:'],
  'font-src': ["'self'", 'data:'],
  'connect-src': ["'self'"],
  'media-src': ["'self'", 'data:', 'blob:'],
  'worker-src': ["'self'"],
  'manifest-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
})

/**
 * Header variant: frame-ancestors is valid in HTTP response headers,
 * but ignored in HTML <meta> tags. It prevents clickjacking by forbidding embedding in frames.
 */
export const STRICT_CSP_HEADER_DIRECTIVES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  ...STRICT_CSP_DIRECTIVES,
  'frame-ancestors': ["'none'"],
})

/**
 * Dev-mode directives allowing Vite HMR websockets (ws://127.0.0.1:* and ws://localhost:*).
 */
export const DEV_CSP_DIRECTIVES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  ...STRICT_CSP_DIRECTIVES,
  'connect-src': ["'self'", 'ws://127.0.0.1:*', 'ws://localhost:*'],
})

// Convenient aliases
export const CSP_DIRECTIVES = STRICT_CSP_DIRECTIVES
export const CSP_HEADER_DIRECTIVES = STRICT_CSP_HEADER_DIRECTIVES

/**
 * Serializes CSP directives into a valid Content-Security-Policy string.
 * Example: "default-src 'self'; script-src 'self'; ..."
 */
export function serializeCsp(directives: CspDirectives): string {
  return Object.entries(directives)
    .filter(([_, sources]) => Boolean(sources) && (Array.isArray(sources) ? sources.length > 0 : String(sources).trim().length > 0))
    .map(([directive, sources]) => {
      const srcStr = Array.isArray(sources) ? sources.join(' ') : String(sources).trim()
      return `${directive} ${srcStr}`
    })
    .join('; ')
}

/**
 * Serialized CSP policy for HTML <meta> tag (strict production policy, no frame-ancestors).
 */
export function getMetaCsp(): string {
  return serializeCsp(STRICT_CSP_DIRECTIVES)
}

/**
 * Serialized CSP policy for HTTP response header (strict production policy, including frame-ancestors 'none').
 */
export function getHeaderCsp(): string {
  return serializeCsp(STRICT_CSP_HEADER_DIRECTIVES)
}

/**
 * Serialized CSP policy for dev mode (including HMR websocket allowances).
 */
export function getDevMetaCsp(): string {
  return serializeCsp(DEV_CSP_DIRECTIVES)
}

export interface CspPluginOptions {
  /**
   * If true, also injects the dev-variant CSP into index.html during development.
   * By default, the plugin applies only to 'build' (`apply: 'build'`) so dev server
   * HMR, client preamble, and error overlay remain untouched.
   */
  dev?: boolean
}

/**
 * Vite plugin injecting the Content-Security-Policy <meta> tag into index.html.
 */
export function cspPlugin(options: CspPluginOptions = {}): Plugin {
  return {
    name: 'vite-plugin-csp-meta',
    apply: options.dev ? undefined : 'build',
    transformIndexHtml(html: string) {
      if (html.includes('http-equiv="Content-Security-Policy"')) {
        return html
      }
      const policy = options.dev ? getDevMetaCsp() : getMetaCsp()
      const metaTag = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`
      return html.replace(/<head(\s*[^>]*)>/i, `$&\n    ${metaTag}`)
    },
  }
}
