/** Names this running app to the server, so a change it makes is not announced back to it (`live.ts`). */
export const CLIENT_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
