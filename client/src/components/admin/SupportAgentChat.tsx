import { useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ChevronDown, Loader2, MessageSquareText, Send, X } from 'lucide-react'
import { useAuthStore } from '@/stores/auth'
import { cn } from '@/lib/utils'
import {
  handoverMessage,
  supportAgentApi,
  supportAgentErrorMessage,
  type SupportDraft,
  type SupportVerdict,
} from '@/api/supportAgent'

const MAX_QUESTION = 2000

type Entry = {
  id: number
  question: string
  source: 'real' | 'synthetic'
  state: 'loading' | 'done' | 'error'
  draft?: SupportDraft
  error?: string
}

// A platform admin's practice chat. It only appears during a "View as" session: ask what the
// restaurant would ask, read the agent's draft, then judge it (right, edited or wrong) and write
// the correct answer. Follow-ups continue the same chat until New chat. Nothing is sent to anyone
// except the TariOne team's own alert.
export function SupportAgentChat() {
  const user = useAuthStore((state) => state.user)
  const origin = useAuthStore((state) => state.impersonationOrigin)
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [real, setReal] = useState(false)
  const [entries, setEntries] = useState<Entry[]>([])
  const nextId = useRef(1)
  // The server keeps the messages; this is only the id that continues them, for the business it began with.
  const chat = useRef<{ organizationId?: string; id?: string }>({})

  const token = origin?.token
  const organizationId = user?.organizationId
  const ask = useMutation({
    mutationFn: ({ text, source }: { text: string; source: 'real' | 'synthetic' }) =>
      supportAgentApi.draft(token!, {
        organizationId: organizationId!,
        question: text,
        source,
        ...(chat.current.id && chat.current.organizationId === organizationId ? { conversationId: chat.current.id } : {}),
      }),
  })

  if (!user?.impersonation || !origin?.user.isPlatformAdmin || !token || !organizationId) return null

  const update = (id: number, patch: Partial<Entry>) =>
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)))

  const send = () => {
    const text = question.trim()
    if (!text || text.length > MAX_QUESTION || ask.isPending) return
    const id = nextId.current++
    const source = real ? 'real' : 'synthetic'
    setEntries((list) => [...list, { id, question: text, source, state: 'loading' }])
    setQuestion('')
    ask.mutate(
      { text, source },
      {
        onSuccess: (draft) => {
          chat.current = { organizationId, id: draft.conversationId ?? undefined }
          update(id, { state: 'done', draft })
        },
        onError: (error) => update(id, { state: 'error', error: supportAgentErrorMessage(error) }),
      },
    )
  }

  const newChat = () => {
    chat.current = {}
    setEntries([])
  }

  return (
    <div className="print:hidden">
      {open ? (
        <section
          aria-label="Support agent"
          className="fixed bottom-[calc(7rem+env(safe-area-inset-bottom))] right-4 z-[60] flex max-h-[70vh] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-[1.5rem] bg-white/80 shadow-[0px_12px_32px_rgba(0,55,176,0.08)] backdrop-blur-[12px] sm:w-[26rem] lg:bottom-6 lg:right-6"
        >
          <header className="flex items-start justify-between gap-3 bg-[#eef4ff] px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-[#121c28]">Support agent</h2>
              <p className="text-xs text-[#434655]">Asking as {user.organizationName}</p>
            </div>
            <div className="flex items-center gap-1">
              {entries.length > 0 && (
                <button
                  type="button"
                  onClick={newChat}
                  disabled={ask.isPending}
                  className="h-11 rounded-xl px-3 text-xs font-semibold text-[#0037b0] hover:bg-[#e5eeff] disabled:opacity-50"
                >
                  New chat
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close support agent"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-[#434655] hover:bg-[#e5eeff]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {entries.length === 0 && (
              <p className="text-sm text-[#434655]">
                Ask what this restaurant would ask, then follow up as they would. Nothing is sent to the restaurant.
                Mark each draft right, edited or wrong.
              </p>
            )}
            {entries.map((entry) => (
              <div key={entry.id} className="space-y-3">
                <p className="ml-8 whitespace-pre-wrap rounded-xl bg-[#e5eeff] px-4 py-3 text-sm text-[#121c28]">
                  {entry.question}
                </p>
                {entry.state === 'loading' && (
                  <p className="flex items-center gap-2 text-sm text-[#434655]">
                    <Loader2 className="h-4 w-4 animate-spin" /> Checking this restaurant...
                  </p>
                )}
                {entry.state === 'error' && (
                  <p role="alert" className="rounded-xl bg-[#ffdad6] px-4 py-3 text-sm text-[#ba1a1a]">
                    {entry.error}
                  </p>
                )}
                {entry.state === 'done' && entry.draft && <DraftCard draft={entry.draft} token={token} />}
              </div>
            ))}
          </div>

          <div className="space-y-2 bg-[#eef4ff] px-5 py-4">
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
              }}
              rows={2}
              maxLength={MAX_QUESTION}
              placeholder="Why is the jollof not printing in the kitchen?"
              aria-label="Question"
              className="w-full resize-none rounded-xl border border-[#c4c5d7]/40 bg-white px-4 py-3 text-sm text-[#121c28] placeholder:text-[#434655]/60 focus:outline-none focus:ring-1 focus:ring-[#0037b0]"
            />
            <div className="flex items-center justify-between gap-3">
              <label className="flex min-h-[44px] items-center gap-2 text-xs text-[#434655]">
                <input type="checkbox" checked={real} onChange={(e) => setReal(e.target.checked)} />
                From a real customer
              </label>
              <button
                type="button"
                onClick={send}
                disabled={!question.trim() || ask.isPending}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-br from-[#0037b0] to-[#1d4ed8] px-5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50"
              >
                <Send className="h-4 w-4" /> Ask
              </button>
            </div>
          </div>
        </section>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open support agent"
          className="fixed bottom-[calc(7rem+env(safe-area-inset-bottom))] right-4 z-[60] flex h-12 items-center gap-2 rounded-full bg-gradient-to-br from-[#0037b0] to-[#1d4ed8] px-5 text-sm font-semibold text-white shadow-[0px_12px_32px_rgba(0,55,176,0.08)] hover:brightness-110 lg:bottom-6 lg:right-6"
        >
          <MessageSquareText className="h-4 w-4" /> Support agent
        </button>
      )}
    </div>
  )
}

type Judging = 'idle' | 'edit' | 'wrong' | 'saved'

function DraftCard({ draft, token }: { draft: SupportDraft; token: string }) {
  const [judging, setJudging] = useState<Judging>('idle')
  const [saved, setSaved] = useState<SupportVerdict | null>(null)
  const [text, setText] = useState(draft.reply)
  const [showTrace, setShowTrace] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const trace = useQuery({
    queryKey: ['support-agent-turn', draft.turnId],
    queryFn: () => supportAgentApi.getTurn(token, draft.turnId!),
    enabled: showTrace && !!draft.turnId,
  })

  const record = useMutation({
    mutationFn: (body: { verdict: SupportVerdict; finalAnswerSent?: string }) =>
      supportAgentApi.recordOutcome(token, draft.turnId!, body),
    onSuccess: (_data, body) => {
      setSaved(body.verdict)
      setJudging('saved')
      setError(null)
    },
    onError: (e) => setError(supportAgentErrorMessage(e)),
  })

  const handover = useMutation({ mutationFn: () => supportAgentApi.sendHandover(token, draft.turnId!) })

  const toolSteps = trace.data?.steps.filter((s) => s.kind === 'tool') ?? []

  return (
    <div className="space-y-3 rounded-xl bg-[#eef4ff] px-4 py-3">
      <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
        <span className="rounded-full bg-white px-2.5 py-1 text-[#434655]">{draft.topic}</span>
        <span className="rounded-full bg-white px-2.5 py-1 text-[#434655]">{draft.confidence} confidence</span>
        {draft.handoff && <span className="rounded-full bg-[#ffddb8] px-2.5 py-1 text-[#121c28]">Hand off</span>}
        {(draft.toolsUsed ?? []).map((name, i) => (
          <span key={`${name}-${i}`} className="rounded-full bg-[#6ffbbe] px-2.5 py-1 text-[#121c28]">
            {name.replace(/_/g, ' ')}
          </span>
        ))}
      </div>

      <p className="whitespace-pre-wrap text-sm text-[#121c28]">{draft.reply}</p>

      {draft.handoff && draft.handoffReason && (
        <p className="text-xs text-[#434655]">Why hand off: {draft.handoffReason}</p>
      )}
      {draft.handoff && draft.turnId && (
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => handover.mutate()}
            disabled={handover.isPending || handover.data?.sent}
            className="h-11 rounded-xl border border-[#c4c5d7]/40 px-4 text-sm font-semibold text-[#0037b0] hover:bg-[#0037b0]/5 disabled:opacity-50"
          >
            Send the team alert
          </button>
          {(handover.data || handover.isError) && (
            <p role="status" className="text-xs text-[#434655]">
              {handover.data ? handoverMessage(handover.data) : supportAgentErrorMessage(handover.error)}
            </p>
          )}
        </div>
      )}
      {draft.accountCheck && <p className="text-xs text-[#434655]">Check in the account: {draft.accountCheck}</p>}
      {(draft.articles?.length ?? 0) > 0 && <p className="text-xs text-[#434655]">Articles: {draft.articles.join(', ')}</p>}

      {draft.turnId && (
        <button
          type="button"
          onClick={() => setShowTrace((v) => !v)}
          aria-expanded={showTrace}
          className="flex min-h-[44px] items-center gap-1 text-xs font-semibold text-[#0037b0]"
        >
          What it checked
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showTrace && 'rotate-180')} />
        </button>
      )}
      {showTrace && (
        <div className="space-y-1 text-xs text-[#434655]">
          {trace.isLoading && <p>Loading...</p>}
          {trace.isError && <p>Could not load the trace.</p>}
          {trace.data && toolSteps.length === 0 && <p>It answered from the knowledge base without looking at the account.</p>}
          {toolSteps.map((step) => {
            const findings = (step.resultSummary?.findings as string[] | undefined) ?? []
            return (
              <p key={step.seq}>
                {step.name.replace(/_/g, ' ')}:{' '}
                {step.error
                  ? `failed (${step.error})`
                  : findings.length > 0
                    ? findings.map((f) => f.toLowerCase().replace(/_/g, ' ')).join(', ')
                    : 'nothing wrong found'}
              </p>
            )
          })}
        </div>
      )}

      {!draft.turnId && <p className="text-xs text-[#434655]">This draft was not recorded, so it can't be judged.</p>}

      {draft.turnId && judging === 'idle' && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => record.mutate({ verdict: 'right' })}
            disabled={record.isPending}
            className="h-11 rounded-xl bg-[#6ffbbe] px-4 text-sm font-semibold text-[#121c28] hover:brightness-95 disabled:opacity-50"
          >
            Right
          </button>
          <button
            type="button"
            onClick={() => setJudging('edit')}
            className="h-11 rounded-xl border border-[#c4c5d7]/40 px-4 text-sm font-semibold text-[#0037b0] hover:bg-[#0037b0]/5"
          >
            Edit it
          </button>
          <button
            type="button"
            onClick={() => {
              setText('')
              setJudging('wrong')
            }}
            className="h-11 rounded-xl border border-[#c4c5d7]/40 px-4 text-sm font-semibold text-[#ba1a1a] hover:bg-[#ba1a1a]/5"
          >
            Wrong
          </button>
        </div>
      )}

      {(judging === 'edit' || judging === 'wrong') && (
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-[#434655]">
            {judging === 'edit' ? 'Your corrected reply' : 'What should it have said? (optional)'}
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={5}
              maxLength={4000}
              className="mt-1 w-full rounded-xl border border-[#c4c5d7]/40 bg-white px-3 py-2 text-sm font-normal text-[#121c28] focus:outline-none focus:ring-1 focus:ring-[#0037b0]"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                record.mutate({
                  verdict: judging === 'edit' ? 'edited' : 'wrong',
                  finalAnswerSent: text.trim() || undefined,
                })
              }
              disabled={record.isPending || (judging === 'edit' && !text.trim())}
              className="h-11 rounded-xl bg-gradient-to-br from-[#0037b0] to-[#1d4ed8] px-5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              {judging === 'edit' ? 'Save correction' : 'Mark wrong'}
            </button>
            <button
              type="button"
              onClick={() => setJudging('idle')}
              className="h-11 rounded-xl px-4 text-sm font-semibold text-[#434655] hover:bg-[#e5eeff]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {judging === 'saved' && saved && (
        <p className="text-xs font-semibold text-[#006c49]">
          Marked {saved}
          {saved !== 'right' && text.trim() ? ' and your version saved' : ''}.
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-[#ba1a1a]">
          {error}
        </p>
      )}
    </div>
  )
}
