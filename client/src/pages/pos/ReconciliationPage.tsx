import { useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeft, Scale, Upload } from 'lucide-react'
import { Header } from '@/components/layout'
import { Badge, Button, Card, CardContent, Input, Textarea } from '@/components/ui'
import { Modal } from '@/components/shared/Modal'
import { reconciliationApi, type Coverage, type DayDetail, type DaySummary } from '@/api/reconciliation'
import { useAuthStore } from '@/stores/auth'
import { can } from '@/lib/permissions'
import { formatPrice, formatDate, formatDateTime } from '@/lib/utils'

const QUERY_KEY = 'reconciliation'

const errorMessage = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback

const signed = (n: number) => (n > 0 ? `+${formatPrice(n)}` : n < 0 ? `−${formatPrice(-n)}` : formatPrice(0))

function dayStatus(d: DaySummary): { label: string; variant: 'success' | 'warning' | 'outline' } {
  if (d.coverage === 'NOT_UPLOADED') return { label: 'No statement', variant: 'outline' }
  if (d.coverage === 'PARTIAL') return { label: 'Statement incomplete', variant: 'warning' }
  if (d.hasGap) return { label: 'Lines missing', variant: 'warning' }
  const open = d.needsAttention + d.notOnStatement
  return open ? { label: `${open} to check`, variant: 'warning' } : { label: 'All matched', variant: 'success' }
}

const COVERAGE_WARNING: Record<Coverage, string | null> = {
  NOT_UPLOADED: 'No statement covers this day yet. Upload one to check the money.',
  PARTIAL: 'The statement does not cover the whole of this day, so some sales may show as missing. Upload one that does.',
  COMPLETE: null,
}

export function ReconciliationPage() {
  const queryClient = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const canManage = can(user, 'RECONCILIATION_MANAGE')
  const [params] = useSearchParams()
  const date = params.get('date')
  const fileInput = useRef<HTMLInputElement>(null)

  const upload = useMutation({
    mutationFn: reconciliationApi.upload,
    onSuccess: (result) => {
      toast.success(`Statement uploaded: ${result.newLineCount} new of ${result.lineCount} transactions`)
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] })
    },
    onError: (err) => toast.error(errorMessage(err, 'Could not upload the statement')),
  })

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <Header
        title="Daily Reconciliation"
        description="Did the money Tarione recorded reach Moniepoint?"
        icon={Scale}
        action={
          canManage ? (
            <Button className="min-h-11" isLoading={upload.isPending} onClick={() => fileInput.current?.click()}>
              <Upload className="mr-2 h-4 w-4" />
              Upload statement
            </Button>
          ) : undefined
        }
      />
      <input
        ref={fileInput}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        aria-label="Moniepoint statement file"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) upload.mutate(file)
          e.target.value = ''
        }}
      />
      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        {date ? <Day date={date} canManage={canManage} /> : <Days canManage={canManage} />}
      </div>
    </div>
  )
}

function Loading() {
  return (
    <div className="flex items-center justify-center py-12">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Card>
      <CardContent className="space-y-3 p-4 sm:p-5">
        <div>
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        {children}
      </CardContent>
    </Card>
  )
}

const ROW = 'flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 odd:bg-muted/40'

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-muted/40 px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-bold text-foreground">{value}</div>
    </div>
  )
}

function Days({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient()
  const [removing, setRemoving] = useState<{ id: string; fileName: string } | null>(null)
  const { data: days, isLoading, isError } = useQuery({ queryKey: [QUERY_KEY, 'days'], queryFn: reconciliationApi.days })
  const { data: uploads } = useQuery({ queryKey: [QUERY_KEY, 'uploads'], queryFn: reconciliationApi.uploads })

  const remove = useMutation({
    mutationFn: reconciliationApi.removeUpload,
    onSuccess: () => {
      toast.success('Upload removed')
      setRemoving(null)
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] })
    },
    onError: (err) => toast.error(errorMessage(err, 'Could not remove the upload')),
  })

  if (isLoading) return <Loading />
  if (isError || !days) return <p className="text-sm text-muted-foreground">Could not load the days. Refresh to try again.</p>

  return (
    <>
      <Section title="Last 14 business days" hint="Money in is what the statement shows arriving. Recorded is card and transfer money entered in Tarione.">
        <div>
          {days.map((d) => {
            const status = dayStatus(d)
            const uploaded = d.coverage !== 'NOT_UPLOADED'
            return (
              <Link key={d.date} to={`?date=${d.date}`} className={`${ROW} min-h-11 hover:bg-muted`}>
                <span className="w-28 text-sm font-semibold text-foreground">{formatDate(d.date)}</span>
                <span className="flex-1 text-sm text-muted-foreground">
                  Recorded {formatPrice(d.recorded)}
                  {uploaded && ` · Money in ${formatPrice(d.received)} · Difference ${signed(d.difference)}`}
                </span>
                <Badge variant={status.variant}>{status.label}</Badge>
              </Link>
            )
          })}
        </div>
      </Section>

      {!!uploads?.length && (
        <Section title="Uploaded statements">
          <div>
            {uploads.map((u) => (
              <div key={u.id} className={ROW}>
                <div className="text-sm">
                  <div className="font-semibold text-foreground">{u.fileName}</div>
                  <div className="text-xs text-muted-foreground">
                    Account {u.accountNumber} · {formatDateTime(u.fromAt)} to {formatDateTime(u.toAt)} · {u.newLineCount} new of{' '}
                    {u.lineCount}
                  </div>
                </div>
                {canManage && (
                  <Button variant="ghost" className="min-h-11" onClick={() => setRemoving(u)}>
                    Remove
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}

      <Modal isOpen={!!removing} onClose={() => setRemoving(null)} title="Remove this upload?">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            The transactions that {removing?.fileName} added are removed, along with any notes and matches made on them. Orders and
            payments don't change.
          </p>
          <Button
            variant="destructive"
            className="w-full"
            isLoading={remove.isPending}
            onClick={() => removing && remove.mutate(removing.id)}
          >
            Remove upload
          </Button>
        </div>
      </Modal>
    </>
  )
}

function Day({ date, canManage }: { date: string; canManage: boolean }) {
  const queryClient = useQueryClient()
  const [explaining, setExplaining] = useState<DayDetail['toSortOut'][number] | null>(null)
  const [note, setNote] = useState('')
  const [naming, setNaming] = useState<{ terminalId: string; name: string } | null>(null)
  const { data: day, isLoading, isError } = useQuery({
    queryKey: [QUERY_KEY, 'day', date],
    queryFn: () => reconciliationApi.day(date),
  })

  const change = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => {
      setExplaining(null)
      setNaming(null)
      setNote('')
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] })
    },
    onError: (err) => toast.error(errorMessage(err, 'That did not save')),
  })

  const back = (
    <Link to="?" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
      <ArrowLeft className="h-4 w-4" /> All days
    </Link>
  )
  if (isLoading) return <Loading />
  if (isError || !day) {
    return (
      <>
        {back}
        <p className="text-sm text-muted-foreground">Could not load this day. Refresh to try again.</p>
      </>
    )
  }

  const status = dayStatus(day)
  const uploaded = day.coverage !== 'NOT_UPLOADED'
  const warning = COVERAGE_WARNING[day.coverage]
  const { account } = day

  return (
    <>
      {back}
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold text-foreground">{formatDate(day.date)}</h2>
        <Badge variant={status.variant}>{status.label}</Badge>
        <span className="text-xs text-muted-foreground">
          {formatDateTime(day.start)} to {formatDateTime(day.end)}
        </span>
      </div>
      {warning && <p className="rounded-xl bg-muted px-3 py-2 text-sm text-foreground">{warning}</p>}
      {day.hasGap && (
        <p className="rounded-xl bg-muted px-3 py-2 text-sm text-foreground">
          The statement's running balance has a break, so some transactions are missing. Upload the full statement again.
        </p>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Figure label="Recorded in Tarione" value={formatPrice(day.recorded)} />
        <Figure label="Money in on the statement" value={uploaded ? formatPrice(day.received) : '—'} />
        <Figure label="Difference" value={uploaded ? signed(day.difference) : '—'} />
      </div>

      {day.toSortOut.length > 0 && (
        <Section title={`Money to sort out (${day.toSortOut.length})`} hint="It arrived, but Tarione can't tell which sale it paid for.">
          <div>
            {day.toSortOut.map((line) => (
              <div key={line.id} className="space-y-2 rounded-xl px-3 py-3 odd:bg-muted/40">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-base font-bold text-foreground">{formatPrice(line.amount)}</span>
                  <span className="text-xs text-muted-foreground">
                    {line.card ? 'Card' : 'Transfer'} · {formatDateTime(line.at)}
                    {line.terminalId && ` · ${line.terminalId}`}
                  </span>
                </div>
                {line.from && <div className="break-words text-xs text-muted-foreground">{line.from}</div>}
                <div className="flex flex-wrap gap-2">
                  {canManage &&
                    line.candidates.map(
                      (c) =>
                        c.kind === 'payment' && (
                          <Button
                            key={c.id}
                            variant="outline"
                            className="min-h-11"
                            disabled={change.isPending}
                            onClick={() => change.mutate(() => reconciliationApi.updateLine(line.id, { paymentId: c.id }))}
                          >
                            It's {c.label}, {formatDateTime(c.at)}
                          </Button>
                        ),
                    )}
                  {line.inQueue ? (
                    <Link to="/pos/unreconciled-transfers" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">
                      Waiting in Unreconciled Transfers
                    </Link>
                  ) : (
                    canManage &&
                    line.candidates.length === 0 && (
                      <Button
                        variant="outline"
                        className="min-h-11"
                        disabled={change.isPending}
                        onClick={() => change.mutate(() => reconciliationApi.sendToQueue(line.id))}
                      >
                        Send to Unreconciled Transfers
                      </Button>
                    )
                  )}
                  {canManage && (
                    <Button variant="ghost" className="min-h-11" onClick={() => setExplaining(line)}>
                      Explain
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {day.missingSales.length > 0 && (
        <Section title={`Recorded, but not on the statement (${day.missingSales.length})`} hint="Check these with whoever took the payment.">
          <div>
            {day.missingSales.map((r) => (
              <div key={r.id} className={ROW}>
                <span className="text-sm text-foreground">{r.label}</span>
                <span className="flex-1 text-xs text-muted-foreground">
                  {r.method} · {formatDateTime(r.at)}
                </span>
                <span className="text-sm font-semibold text-foreground">{formatPrice(r.amount)}</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {uploaded && (
        <>
          <Section title="Card and transfer">
            <div>
              {(['card', 'transfer'] as const).map((type) => (
                <div key={type} className={ROW}>
                  <span className="w-24 text-sm font-semibold capitalize text-foreground">{type}</span>
                  <span className="flex-1 text-xs text-muted-foreground">
                    {day.byType[type].count} transactions · {formatPrice(day.byType[type].matched)} matched
                  </span>
                  <span className="text-sm font-semibold text-foreground">{formatPrice(day.byType[type].amount)}</span>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Terminals">
            <div>
              {day.terminals.map((t) => (
                <div key={t.terminalId ?? 'none'} className={ROW}>
                  <div className="w-40">
                    <div className="text-sm font-semibold text-foreground">{t.name ?? t.terminalId ?? 'No terminal'}</div>
                    {t.name && <div className="text-xs text-muted-foreground">{t.terminalId}</div>}
                  </div>
                  <span className="flex-1 text-xs text-muted-foreground">
                    {t.count} transactions · {formatPrice(t.matched)} matched · charges {formatPrice(t.charges)}
                  </span>
                  <span className="text-sm font-semibold text-foreground">{formatPrice(t.amount)}</span>
                  {canManage && t.terminalId && (
                    <Button variant="ghost" className="min-h-11" onClick={() => setNaming({ terminalId: t.terminalId!, name: t.name ?? '' })}>
                      Rename
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Section>

          <Section title="The account">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
              <Figure label="Opened at" value={formatPrice(account.opening)} />
              <Figure label="Money in" value={formatPrice(account.moneyIn)} />
              <Figure label="Charges" value={formatPrice(account.charges)} />
              <Figure label="Other money out" value={formatPrice(account.moneyOut)} />
              <Figure label="At close" value={formatPrice(account.closing)} />
            </div>
            <p className="text-sm text-foreground">
              {account.sweep
                ? `${formatPrice(account.sweep.amount)} went to ${account.sweep.to} at ${formatDateTime(account.sweep.at)}, leaving ${formatPrice(account.sweep.leftInAccount)}.`
                : 'No transfer to a bank shows in the six hours after close.'}
            </p>
            {account.previousSweep && (
              <p className="text-xs text-muted-foreground">
                The day before's {formatPrice(account.previousSweep.amount)} left at {formatDateTime(account.previousSweep.at)} and is not
                counted here.
              </p>
            )}
            {account.outgoing.length > 0 && (
              <div>
                {account.outgoing.map((o) => (
                  <div key={o.id} className={ROW}>
                    <span className="flex-1 break-words text-xs text-muted-foreground">
                      {formatDateTime(o.at)} · {o.narration ?? o.to}
                    </span>
                    <span className="text-sm font-semibold text-foreground">{formatPrice(o.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <details className="rounded-3xl bg-card p-4">
            <summary className="min-h-11 cursor-pointer text-base font-semibold text-foreground">
              All money in ({day.lines.length})
            </summary>
            <div>
              {day.lines.map((l) => (
                <div key={l.id} className={ROW}>
                  <span className="text-xs text-muted-foreground">{formatDateTime(l.at)}</span>
                  <span className="flex-1 text-sm text-foreground">
                    {l.matchedTo ?? (l.status === 'matched' ? 'Matched' : 'Not matched')}
                  </span>
                  <span className="text-sm font-semibold text-foreground">{formatPrice(l.amount)}</span>
                  {canManage && l.canUndo && (
                    <Button
                      variant="ghost"
                      className="min-h-11"
                      disabled={change.isPending}
                      onClick={() => change.mutate(() => reconciliationApi.updateLine(l.id, { paymentId: null, note: null }))}
                    >
                      Undo
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </details>
        </>
      )}

      <Modal isOpen={!!explaining} onClose={() => setExplaining(null)} title="Explain this money">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {explaining && formatPrice(explaining.amount)}: say what it was, for example an owner's deposit or an event invoice.
          </p>
          <Textarea aria-label="Explanation" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          <Button
            className="w-full"
            disabled={note.trim().length < 3}
            isLoading={change.isPending}
            onClick={() => explaining && change.mutate(() => reconciliationApi.updateLine(explaining.id, { note: note.trim() }))}
          >
            Save
          </Button>
        </div>
      </Modal>

      <Modal isOpen={!!naming} onClose={() => setNaming(null)} title="Name this terminal">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Terminal ID {naming?.terminalId}</p>
          <Input
            aria-label="Terminal name"
            placeholder="POS 1"
            value={naming?.name ?? ''}
            maxLength={40}
            onChange={(e) => naming && setNaming({ ...naming, name: e.target.value })}
          />
          <Button
            className="w-full"
            disabled={!naming?.name.trim()}
            isLoading={change.isPending}
            onClick={() => naming && change.mutate(() => reconciliationApi.nameTerminal(naming.terminalId, naming.name.trim()))}
          >
            Save
          </Button>
        </div>
      </Modal>
    </>
  )
}
