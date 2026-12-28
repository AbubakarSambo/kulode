import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button, Card, FilterSelect, Input } from '@/components/ui'
import { supportInboxApi, type SupportChatFilter, type SupportChatThread, type SupportChatTurn } from '@/api/supportInbox'

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Lagos',
  })

/** What businesses asked in the in-app support chat, and what they were told. */
export function SupportChatsPanel({ onOpenOrganization }: { onOpenOrganization: (id: string) => void }) {
  const [filter, setFilter] = useState<SupportChatFilter>('all')
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const { data, isLoading, isError } = useQuery({
    queryKey: ['platform', 'support-chats', filter, search, page],
    queryFn: () => supportInboxApi.list({ filter, search: search || undefined, page }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })

  return (
    <Card className="border-0 shadow-[0px_12px_32px_rgba(0,55,176,0.04)] rounded-3xl bg-white p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#121c28]">Support chats</h3>
          <p className="text-[11px] text-[#434655]">
            Newest first, Lagos time. Phone numbers, emails and amounts in messages are hidden when they are saved.
          </p>
        </div>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            setSearch(typed.trim())
            setPage(1)
          }}
        >
          <div className="w-56">
            <Input
              aria-label="Search by business or alert reference"
              placeholder="Business or alert reference"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline">
            Search
          </Button>
          <div className="w-48">
            <FilterSelect
              value={filter}
              onChange={(value) => {
                setFilter(value as SupportChatFilter)
                setPage(1)
              }}
              options={[
                { value: 'all', label: 'All chats' },
                { value: 'needs_person', label: 'Needs a person' },
                { value: 'not_helped', label: 'Did not help' },
                { value: 'not_reviewed', label: 'Not reviewed' },
              ]}
            />
          </div>
        </form>
      </div>

      {isLoading ? (
        <p className="py-12 text-center text-xs font-semibold text-[#434655]">Loading chats...</p>
      ) : isError || !data ? (
        <p role="alert" className="py-12 text-center text-xs font-semibold text-[#ba1a1a]">
          Couldn't load support chats.
        </p>
      ) : data.chats.length === 0 ? (
        <p className="py-4 text-xs text-[#434655]">
          {filter === 'all' && !search && page === 1
            ? 'No chats yet. They appear here once a business with Support Chat switched on asks something.'
            : 'No chat matches.'}
        </p>
      ) : (
        <div className="space-y-4">
          {data.chats.map((chat) => (
            <Chat key={chat.conversationId} chat={chat} onOpenOrganization={onOpenOrganization} />
          ))}
        </div>
      )}

      {data && (page > 1 || data.hasMore) && (
        <div className="mt-4 flex items-center justify-end gap-2 text-xs text-[#434655]">
          <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Newer
          </Button>
          Page {page}
          <Button variant="outline" disabled={!data.hasMore} onClick={() => setPage(page + 1)}>
            Older
          </Button>
        </div>
      )}
    </Card>
  )
}

// STOREKEEPER -> Storekeeper, SUPER_ADMIN -> Super Admin.
const roleLabel = (role: string) => role.toLowerCase().split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')

function Chat({ chat, onOpenOrganization }: { chat: SupportChatThread; onOpenOrganization: (id: string) => void }) {
  const { organizationId, askedBy } = chat
  return (
    <article aria-label={`Chat with ${chat.business}`} className="rounded-3xl bg-[#eef4ff] p-5">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 text-xs text-[#434655]">
        <button
          type="button"
          disabled={!organizationId}
          onClick={() => organizationId && onOpenOrganization(organizationId)}
          className="min-h-[44px] cursor-pointer text-sm font-semibold text-[#0037b0]"
        >
          {chat.business}
        </button>
        <span>{askedBy ? [askedBy.name, (askedBy.roles ?? []).map(roleLabel).join(' and '), askedBy.phone].filter(Boolean).join(', ') : 'Person not known'}</span>
      </div>
      <div className="space-y-5">
        {chat.turns.map((turn) => (
          <Turn key={turn.id} turn={turn} />
        ))}
      </div>
    </article>
  )
}

function Turn({ turn }: { turn: SupportChatTurn }) {
  const queryClient = useQueryClient()
  const review = useMutation({
    mutationFn: (verdict: 'right' | 'wrong') => supportInboxApi.review(turn.id, verdict),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['platform', 'support-chats'] }),
    onError: () => toast.error("Couldn't save that. Try again."),
  })

  return (
    <div className="space-y-2 text-sm text-[#121c28]">
      <p className="text-[11px] text-[#434655]">
        {when(turn.createdAt)} · {turn.reference}
      </p>
      <p className="whitespace-pre-wrap break-words font-semibold">{turn.question}</p>
      <div className="rounded-xl bg-white px-4 py-3">
        {turn.withheld && (
          <p className="mb-1 text-xs font-semibold text-[#ba1a1a]">Held back. The customer did not see this reply.</p>
        )}
        <p className="whitespace-pre-wrap break-words">{turn.answer || 'No reply was written.'}</p>
      </div>
      {turn.checks.length > 0 && <p className="text-xs text-[#434655]">Checked: {turn.checks.join('. ')}</p>}
      {turn.handoff && <p className="text-xs text-[#434655]">Needs a person: {turn.handoffReason || 'no reason given'}</p>}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {turn.handoff && (
          <span
            className={`rounded-full px-3 py-1 font-semibold text-[#121c28] ${turn.alertedAt ? 'bg-[#6ffbbe]' : 'bg-[#ffddb8]'}`}
          >
            {turn.alertedAt ? `Alerted ${when(turn.alertedAt)}` : 'Nobody was alerted'}
          </span>
        )}
        {turn.helped !== null && (
          <span
            className={`rounded-full px-3 py-1 font-semibold text-[#121c28] ${turn.helped ? 'bg-[#6ffbbe]' : 'bg-[#ffddb8]'}`}
          >
            {turn.helped ? 'Helped' : 'Did not help'}
          </span>
        )}
        <span className="ml-auto text-[#434655]">Your review:</span>
        {(['right', 'wrong'] as const).map((verdict) => (
          <button
            key={verdict}
            type="button"
            aria-pressed={turn.verdict === verdict}
            disabled={review.isPending}
            onClick={() => review.mutate(verdict)}
            className={`h-11 cursor-pointer rounded-xl px-4 font-semibold disabled:opacity-50 ${
              turn.verdict === verdict ? 'bg-[#0037b0] text-white' : 'text-[#0037b0] hover:bg-[#e5eeff]'
            }`}
          >
            {verdict === 'right' ? 'Right' : 'Wrong'}
          </button>
        ))}
      </div>
    </div>
  )
}
