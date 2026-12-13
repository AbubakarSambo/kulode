import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button, Input, Label, Select, Textarea } from '@/components/ui'
import { Modal } from '@/components/shared/Modal'
import { invoicesApi } from '@/api'
import type { WriteOffReason } from '@/api/invoices'
import { formatCurrency } from '@/lib/utils'

const apiMessage = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message?.toString() || fallback

const REASON_LABELS: Record<WriteOffReason, string> = {
  DISPUTED: 'Disputed, settled for less',
  GOODWILL: 'Goodwill',
  BAD_DEBT: 'Bad debt',
  OTHER: 'Other',
}

const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// Agree not to collect the rest of a partially paid invoice. The invoice and the payments received stay
// as they are; the amount written off is recorded with who did it and why, and can be reversed.
export function WriteOffDialog({ invoiceId, balance, isOpen, onClose }: { invoiceId: string; balance: number; isOpen: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [reason, setReason] = useState<WriteOffReason>('DISPUTED')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')

  const figure = amount.trim() === '' ? balance : Number(amount)
  const invalid = !Number.isFinite(figure) || figure <= 0 || figure > balance

  const save = useMutation({
    mutationFn: () => invoicesApi.writeOff(invoiceId, { reason, ...(amount.trim() ? { amount: figure } : {}), ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: (res) => {
      toast.success(res.status === 'PAID' ? 'Balance written off. The invoice is settled.' : 'Amount written off')
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['invoice-write-offs', invoiceId] })
      setAmount('')
      setNote('')
      onClose()
    },
    onError: (e) => toast.error(apiMessage(e, 'Could not write off the balance')),
  })

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Write off balance" description="Use this when you've agreed not to collect the rest, for example after a dispute.">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!invalid) save.mutate()
        }}
      >
        <p className="text-sm text-muted-foreground">
          Balance owed: <span className="font-semibold text-foreground">{formatCurrency(balance)}</span>. The payments already received stay as they are, and the invoice records what was written off.
        </p>
        <div className="space-y-1">
          <Label htmlFor="wo-reason">Reason</Label>
          <Select id="wo-reason" value={reason} onChange={(e) => setReason(e.target.value as WriteOffReason)}>
            {(Object.keys(REASON_LABELS) as WriteOffReason[]).map((r) => (
              <option key={r} value={r}>
                {REASON_LABELS[r]}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="wo-amount">Amount to write off</Label>
          <Input id="wo-amount" type="number" inputMode="decimal" min="0" step="0.01" placeholder={String(balance)} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <p className="text-xs text-muted-foreground">Leave blank to write off the whole balance.</p>
          {invalid && amount.trim() !== '' && <p className="text-xs text-destructive">Enter an amount up to {formatCurrency(balance)}.</p>}
        </div>
        <div className="space-y-1">
          <Label htmlFor="wo-note">Note (optional)</Label>
          <Textarea id="wo-note" rows={2} maxLength={500} placeholder="e.g. Customer disputed the delivery; agreed to settle at ₦300,000" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="flex gap-2 pt-2">
          <Button type="submit" disabled={invalid || save.isPending} isLoading={save.isPending}>
            {`Write off ${formatCurrency(invalid ? balance : figure)}`}
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

// What was written off on this invoice, by whom and why. A reversal puts the balance back.
export function WriteOffHistory({ invoiceId, canUndo }: { invoiceId: string; canUndo: boolean }) {
  const queryClient = useQueryClient()
  const { data } = useQuery({ queryKey: ['invoice-write-offs', invoiceId], queryFn: () => invoicesApi.writeOffs(invoiceId) })
  const undo = useMutation({
    mutationFn: (writeOffId: string) => invoicesApi.undoWriteOff(invoiceId, writeOffId),
    onSuccess: () => {
      toast.success('Write-off reversed. The balance is owed again.')
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['invoice-write-offs', invoiceId] })
    },
    onError: (e) => toast.error(apiMessage(e, 'Could not reverse the write-off')),
  })

  if (!data || data.length === 0) return null
  return (
    <div className="border-t border-[#eef4ff]/30 pt-4 mt-8">
      <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Write-offs</p>
      <ul className="mt-2 space-y-2">
        {data.map((w) => (
          <li key={w.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[#eef4ff]/30 bg-background/50 p-3 text-xs">
            <span className={`font-bold tabular-nums ${w.reversedAt ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{formatCurrency(Number(w.amount))}</span>
            <span className="text-slate-600">{REASON_LABELS[w.reason]}</span>
            <span className="text-slate-400">{when(w.createdAt)}</span>
            {w.note && <span className="w-full text-slate-500">{w.note}</span>}
            {w.reversedAt ? (
              <span className="text-slate-400">Reversed {when(w.reversedAt)}</span>
            ) : (
              canUndo && (
                <button type="button" className="ml-auto text-primary underline disabled:opacity-60" disabled={undo.isPending} onClick={() => undo.mutate(w.id)}>
                  Reverse
                </button>
              )
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
