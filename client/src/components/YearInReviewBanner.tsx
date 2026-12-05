import { useState } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { useAuthStore } from '@/stores/auth'
import { can } from '@/lib/permissions'
import { reviewYearFor } from '@/lib/reviewYear'

const readDismissed = (key: string) => {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

// Dismissed once, it stays gone for that year.
export function YearInReviewBanner({ now = new Date() }: { now?: Date }) {
  const user = useAuthStore((s) => s.user)
  const year = reviewYearFor(now)
  const key = `yir-banner-dismissed-${year}`
  const [dismissed, setDismissed] = useState(() => readDismissed(key))

  if (year === null || dismissed) return null
  if (!can(user, 'YEAR_IN_REVIEW_VIEW') || user?.organization?.posMode === 'RETAIL') return null

  const close = () => {
    try {
      localStorage.setItem(key, '1')
    } catch {
      // Private window: it will simply show again.
    }
    setDismissed(true)
  }

  return (
    <div className="mb-4 flex items-center gap-3 rounded-2xl bg-gradient-to-r from-violet-700 to-pink-600 p-4 text-white">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Your {year} in review is ready</p>
        <p className="text-sm text-white/85">See how your restaurant's year went, and share the highlights.</p>
      </div>
      <Link to="/year-in-review" className="shrink-0 rounded-full bg-white px-4 py-2 text-sm font-semibold text-violet-800 active:scale-95">
        Take a look
      </Link>
      <button type="button" onClick={close} aria-label="Dismiss" className="shrink-0 rounded-full p-1 text-white/80 hover:text-white">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
