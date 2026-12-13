import { useState } from 'react'
import { formatCurrency, formatDate } from '@/lib/utils'
import type { CustomerCreditChange } from '@/types'

const who = (change: CustomerCreditChange) =>
  change.changedBy ? `${change.changedBy.firstName} ${change.changedBy.lastName}` : 'a former staff member'

const what = (change: CustomerCreditChange) =>
  Number(change.newLimit) > 0 ? `Limit set to ${formatCurrency(Number(change.newLimit))}` : 'Credit removed'

/** Who authorised a customer's credit limit, with the earlier changes behind a toggle. */
export function CreditHistory({ creditLimit, changes = [] }: { creditLimit: number; changes?: CustomerCreditChange[] }) {
  const [open, setOpen] = useState(false)
  const [latest, ...earlier] = changes

  if (!latest) {
    return Number(creditLimit) > 0 ? (
      <p className="mt-1 text-xs text-muted-foreground">Who set this limit was not recorded.</p>
    ) : null
  }

  return (
    <div className="mt-1 text-xs text-muted-foreground">
      <p>
        {Number(latest.newLimit) > 0 ? 'Set' : 'Credit removed'} by <span className="font-medium text-foreground">{who(latest)}</span> on{' '}
        {formatDate(latest.createdAt)}
      </p>
      {earlier.length > 0 && (
        <>
          <button type="button" className="underline" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide earlier changes' : 'Earlier changes'}
          </button>
          {open && (
            <ul className="mt-1 space-y-0.5">
              {earlier.map((change) => (
                <li key={change.id}>
                  {what(change)} by {who(change)} on {formatDate(change.createdAt)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
