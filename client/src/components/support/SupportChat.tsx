import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Loader2, MessageCircleQuestion, Send, X } from 'lucide-react'
import { useAuthStore } from '@/stores/auth'
import { can } from '@/lib/permissions'
import { posthog } from '@/lib/posthog'
import { supportChatApi, type SupportChatReply, type SupportHandover } from '@/api/supportChat'

const MAX_QUESTION = 2000
const FAILED = "That didn't go through. Try again, or email support@tarione.com."

const UNREACHABLE = "Couldn't reach Tarione. Check this device's Wi-Fi or internet, then try again."

type Entry = { id: number; question: string; answer?: SupportChatReply; error?: string }

const errorText = (error: unknown): string => {
  const e = error as { response?: { status?: number; data?: { message?: string } } }
  const message = e.response?.data?.message
  // 429 also comes from the per-minute limit, whose message is not written for people.
  if (e.response?.status === 429) return message?.includes('support@') ? message : 'That was a lot of questions at once. Wait a minute and try again.'
  // No response at all: the question never got to us.
  return e.response ? FAILED : UNREACHABLE
}

// Support chat for everyone who works at a business. Shows only when Tarione has switched it on
// for the business. The button stays off the selling screens so it never covers the till.
export function SupportChat() {
  const user = useAuthStore((state) => state.user)
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const allowed = !!user && !user.impersonation && can(user, 'SUPPORT_CHAT')

  const status = useQuery({
    queryKey: ['support-chat-status', user?.organizationId],
    queryFn: supportChatApi.status,
    enabled: allowed,
    staleTime: 10 * 60 * 1000,
    retry: false,
  })

  if (!allowed || !status.data?.available) return null
  const selling = pathname === '/pos/order/new' || pathname.startsWith('/pos/orders/')

  return (
    <div className="print:hidden">
      {!open && !selling && (
        <button
          type="button"
          onClick={() => {
            setOpen(true)
            posthog.capture('support_chat_opened', { page: pathname })
          }}
          aria-label="Open support chat"
          className="fixed bottom-[calc(7rem+env(safe-area-inset-bottom))] right-4 z-40 flex h-12 items-center gap-2 rounded-full bg-gradient-to-br from-[#0037b0] to-[#1d4ed8] px-5 text-sm font-semibold text-white shadow-[0px_12px_32px_rgba(0,55,176,0.08)] hover:brightness-110 lg:bottom-6 lg:right-6"
        >
          <MessageCircleQuestion className="h-4 w-4" /> Help
        </button>
      )}
      {/* Keyed by person and business: on a shared till the next person must not see the last one's chat. Hidden, not removed, when closed. */}
      <ChatPanel key={`${user.organizationId}:${user.id}`} open={open} onClose={() => setOpen(false)} />
    </div>
  )
}

function ChatPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [question, setQuestion] = useState('')
  const [entries, setEntries] = useState<Entry[]>([])
  const nextId = useRef(1)
  const conversationId = useRef<string | undefined>(undefined)
  const latest = useRef<HTMLDivElement>(null)

  const ask = useMutation({ mutationFn: supportChatApi.ask })
  useEffect(() => {
    // To the newest question, so a long answer is read from its start.
    if (open) latest.current?.scrollIntoView?.({ block: 'start' })
  }, [entries, open])

  const update = (id: number, patch: Partial<Entry>) =>
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)))

  const send = () => {
    const text = question.trim()
    if (!text || ask.isPending) return
    const id = nextId.current++
    setEntries((list) => [...list, { id, question: text }])
    setQuestion('')
    ask
      .mutateAsync({ question: text, ...(conversationId.current ? { conversationId: conversationId.current } : {}) })
      .then((answer) => {
        conversationId.current = answer.conversationId ?? undefined
        update(id, { answer })
      })
      .catch((error) => {
        // The server never sees most of these, so this is the only record. Never the question. PostHog
        // holds on to it and sends it once the device is back online.
        const status = (error as { response?: { status?: number } }).response?.status
        posthog.capture('support_chat_failed', { status: status ?? null, reached_server: !!status })
        update(id, { error: errorText(error) })
      })
  }

  return (
    <section
      aria-label="Support chat"
      hidden={!open}
      className={`${open ? 'flex' : ''} fixed bottom-[calc(7rem+env(safe-area-inset-bottom))] right-4 z-[60] max-h-[70vh] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-[1.5rem] bg-white/80 shadow-[0px_12px_32px_rgba(0,55,176,0.08)] backdrop-blur-[12px] sm:w-[26rem] lg:bottom-6 lg:right-6`}
    >
      <header className="flex items-start justify-between gap-3 bg-[#eef4ff] px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-[#121c28]">Tarione support</h2>
          <p className="text-xs text-[#434655]">Answers come from an AI assistant. It can pass you to our team.</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close support chat"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#434655] hover:bg-[#e5eeff]"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4" aria-live="polite">
        {entries.length === 0 && (
          <p className="text-sm text-[#434655]">
            Ask how to do something, or tell us what isn't working. Name the dish, table or order if you can. Never
            share a PIN or password here.
          </p>
        )}
        {entries.map((entry, i) => (
          <div key={entry.id} ref={i === entries.length - 1 ? latest : undefined} className="space-y-3">
            <p className="ml-8 whitespace-pre-wrap break-words rounded-xl bg-[#e5eeff] px-4 py-3 text-sm text-[#121c28]">
              {entry.question}
            </p>
            {entry.error ? (
              <p role="alert" className="rounded-xl bg-[#ffdad6] px-4 py-3 text-sm text-[#ba1a1a]">
                {entry.error}
              </p>
            ) : entry.answer ? (
              <Answer answer={entry.answer} />
            ) : (
              <p className="flex items-center gap-2 text-sm text-[#434655]">
                <Loader2 className="h-4 w-4 animate-spin" /> Checking...
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="flex items-end gap-2 bg-[#eef4ff] px-5 py-4">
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
          placeholder="Type your question"
          aria-label="Your question"
          className="w-full resize-none rounded-xl border border-[#c4c5d7]/40 bg-white px-4 py-3 text-sm text-[#121c28] placeholder:text-[#434655]/60 focus:outline-none focus:ring-1 focus:ring-[#0037b0]"
        />
        <button
          type="button"
          onClick={send}
          disabled={!question.trim() || ask.isPending}
          aria-label="Send"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0037b0] to-[#1d4ed8] text-white hover:brightness-110 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
    </section>
  )
}

function Answer({ answer }: { answer: SupportChatReply }) {
  const [handover, setHandover] = useState<SupportHandover>(answer.handover)
  const [thanked, setThanked] = useState(false)
  const feedback = useMutation({
    mutationFn: (helped: boolean) => supportChatApi.feedback(answer.turnId!, helped),
    onSuccess: (result, helped) => {
      setHandover(result.handover)
      setThanked(helped)
    },
  })

  return (
    <div className="space-y-3 rounded-xl bg-[#eef4ff] px-4 py-3">
      <p className="whitespace-pre-wrap break-words text-sm text-[#121c28]">{answer.reply}</p>
      {handover === 'passed_on' && (
        <p role="status" className="rounded-xl bg-[#6ffbbe] px-3 py-2 text-xs font-semibold text-[#121c28]">
          Passed to the Tarione team. They will contact you.
        </p>
      )}
      {handover === 'pending' && (
        <p role="status" className="rounded-xl bg-[#ffddb8] px-3 py-2 text-xs font-semibold text-[#121c28]">
          If this doesn&apos;t sort it, the Tarione team will contact you.
        </p>
      )}
      {handover === 'not_passed_on' && (
        <p role="status" className="rounded-xl bg-[#ffddb8] px-3 py-2 text-xs font-semibold text-[#121c28]">
          This needs our team, but we couldn't alert them. Please email support@tarione.com.
        </p>
      )}
      {(handover === 'none' || handover === 'pending') && answer.turnId && !thanked && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#434655]">
          Did this help?
          <button
            type="button"
            onClick={() => feedback.mutate(true)}
            disabled={feedback.isPending}
            className="h-11 rounded-xl px-4 font-semibold text-[#0037b0] hover:bg-[#e5eeff] disabled:opacity-50"
          >
            Yes
          </button>
          <button
            type="button"
            onClick={() => feedback.mutate(false)}
            disabled={feedback.isPending}
            className="h-11 rounded-xl px-4 font-semibold text-[#0037b0] hover:bg-[#e5eeff] disabled:opacity-50"
          >
            No, ask the team
          </button>
        </div>
      )}
      {thanked && <p className="text-xs text-[#434655]">Thanks for telling us.</p>}
      {feedback.isError && (
        <p role="alert" className="text-xs text-[#ba1a1a]">
          {FAILED}
        </p>
      )}
    </div>
  )
}
