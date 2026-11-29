/** "today", "tomorrow" or "in 13 days" for an epoch-ms expiry, counted in whole days from `now`. */
export function expiresIn(expiresAt: number, now = Date.now()): string {
  const days = Math.ceil((expiresAt - now) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'tomorrow'
  return `in ${days} days`
}
