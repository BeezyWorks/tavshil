import { describe, expect, it } from 'vitest'

import { call } from './helpers'

describe('apple-app-site-association', () => {
  it('serves JSON for the iOS app, with exclusions before the catch-all', async () => {
    const res = await call('GET', '/.well-known/apple-app-site-association')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    const body = (await res.json()) as any
    const detail = body.applinks.details[0]
    expect(detail.appIDs).toEqual(['AB366ZP245.com.beezyworks.tavshil'])
    const comps = detail.components as { '/': string; exclude?: boolean }[]
    const last = comps.length - 1
    expect(comps[last]).toMatchObject({ '/': '/*' })
    expect(comps[last].exclude).toBeUndefined()
    const excluded = comps.slice(0, last)
    expect(excluded.every((c) => c.exclude === true)).toBe(true)
    for (const p of ['/api/*', '/mcp*', '/.well-known/*', '/account/*', '/print/*'])
      expect(excluded.map((c) => c['/'])).toContain(p)
  })

  it('leaves the OAuth discovery document alone', async () => {
    const res = await call('GET', '/.well-known/oauth-protected-resource/mcp')
    expect(res.status).toBe(200)
    expect(((await res.json()) as any).resource).toBeTruthy()
  })
})
