/** Apple Team ID + bundle id of the iOS app (eas.json, app.json). */
const APP_ID = 'AB366ZP245.com.beezyworks.tavshil'

/** Paths that stay in the browser: the API, MCP and OAuth endpoints the Worker serves, and web-only pages. */
const BROWSER_ONLY = [
  '/api/*',
  '/v1/*',
  '/mcp*',
  '/.well-known/*',
  '/internal/*',
  '/health',
  '/account/*',
  '/privacy',
  '/about',
  '/delete-account',
  '/print/*',
]

/** `/.well-known/apple-app-site-association`: iOS universal links. Exclusions first (first match wins). */
export const appSiteAssociation = {
  applinks: {
    details: [
      {
        appIDs: [APP_ID],
        components: [
          ...BROWSER_ONLY.map((path) => ({ '/': path, exclude: true })),
          {
            '/': '/*',
            comment: 'Every other page is an app screen (/, /join/*, /s/*, /recipes/*, ...)',
          },
        ],
      },
    ],
  },
}
