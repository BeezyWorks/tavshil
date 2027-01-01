import type { RecipeSummary } from './types'

/** The recipes whose saved copy is missing or older than the server's. One the server gives no date for is refetched. */
export const staleRecipes = <T extends Pick<RecipeSummary, 'id' | 'changedAt'>>(
  list: T[],
  stamps: Record<string, number>,
  saved: (id: string) => boolean,
): T[] => list.filter((r) => !saved(r.id) || !r.changedAt || stamps[r.id] !== r.changedAt)
