// The year just ended is worth a look from December through January.
export function reviewYearFor(now: Date): number | null {
  const month = now.getMonth()
  if (month === 11) return now.getFullYear()
  if (month === 0) return now.getFullYear() - 1
  return null
}
