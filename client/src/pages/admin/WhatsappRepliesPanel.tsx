import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Button, Card, FilterSelect, Input } from '@/components/ui'
import { whatsappRepliesApi, type ReplyTopic, type ReplyTopicFilter, type WhatsappReply } from '@/api/whatsappReplies'

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Lagos',
  })

const TOPIC_LABELS: Record<ReplyTopic, string> = {
  loyalty: 'Loyalty',
  year_in_review: 'Year in review',
  reports: 'Reports and summaries',
  invoices: 'Invoices and receipts',
  online_orders: 'Online orders',
  support: 'Support',
  other: 'Another message',
  none: 'No message from us',
}

// Only the words of a message are saved, so anything else is named rather than shown.
const TYPE_LABELS: Record<string, string> = {
  image: 'Photo',
  audio: 'Voice note',
  video: 'Video',
  document: 'Document',
  sticker: 'Sticker',
  location: 'Location',
  contacts: 'Contact card',
  reaction: 'Reaction',
}

/** Every message people sent to our WhatsApp number, whatever they were answering. */
export function WhatsappRepliesPanel({ onOpenOrganization }: { onOpenOrganization: (id: string) => void }) {
  const [topic, setTopic] = useState<ReplyTopicFilter>('all')
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const { data, isLoading, isError } = useQuery({
    queryKey: ['platform', 'whatsapp-replies', topic, search, page],
    queryFn: () => whatsappRepliesApi.list({ topic, search: search || undefined, page }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })

  return (
    <Card className="border-0 shadow-[0px_12px_32px_rgba(0,55,176,0.04)] rounded-3xl bg-white p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#121c28]">WhatsApp replies</h3>
          <p className="text-[11px] text-[#434655]">Everything people sent to our WhatsApp number. Newest first, Lagos time.</p>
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
              aria-label="Search by message, number or business"
              placeholder="Message, number or business"
              maxLength={100}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline">
            Search
          </Button>
          <div className="w-52">
            <FilterSelect
              value={topic}
              onChange={(value) => {
                setTopic(value as ReplyTopicFilter)
                setPage(1)
              }}
              options={[
                { value: 'all', label: 'All replies' },
                ...(['loyalty', 'reports', 'invoices', 'online_orders', 'year_in_review', 'support', 'none'] as const).map((value) => ({
                  value,
                  label: TOPIC_LABELS[value],
                })),
              ]}
            />
          </div>
        </form>
      </div>

      {isLoading ? (
        <p className="py-12 text-center text-xs font-semibold text-[#434655]">Loading replies...</p>
      ) : isError || !data ? (
        <p role="alert" className="py-12 text-center text-xs font-semibold text-[#ba1a1a]">
          Couldn't load WhatsApp replies.
        </p>
      ) : data.replies.length === 0 ? (
        <p className="py-4 text-xs text-[#434655]">{topic === 'all' && !search && page === 1 ? 'No replies yet.' : 'No reply matches.'}</p>
      ) : (
        <ul className="space-y-3">
          {data.replies.map((reply) => (
            <Reply key={reply.id} reply={reply} onOpenOrganization={onOpenOrganization} />
          ))}
        </ul>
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

function Reply({ reply, onOpenOrganization }: { reply: WhatsappReply; onOpenOrganization: (id: string) => void }) {
  const { organizationId } = reply
  return (
    <li className="rounded-3xl bg-[#eef4ff] p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#434655]">
        <span className="text-sm font-semibold tabular-nums text-[#121c28]">+{reply.phone}</span>
        <span className="tabular-nums">{when(reply.receivedAt)}</span>
        {reply.business && organizationId && (
          <button
            type="button"
            onClick={() => onOpenOrganization(organizationId)}
            className="min-h-[44px] cursor-pointer text-sm font-semibold text-[#0037b0]"
          >
            {reply.business}
          </button>
        )}
        {reply.isTestAccount && <Tag>Demo</Tag>}
        {reply.intent === 'OPT_OUT' && <Tag>Asked to stop</Tag>}
      </div>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[#121c28]">
        {reply.body || <span className="italic text-[#434655]">{TYPE_LABELS[reply.messageType] ?? 'Message'} (contents not saved)</span>}
      </p>
      <p className="mt-2 text-xs text-[#434655]">{answering(reply)}</p>
    </li>
  )
}

function answering({ topic, sentAt, exact }: WhatsappReply) {
  if (topic === 'none' || !sentAt) return 'We have no earlier message to this number.'
  return exact ? `Replied to: ${TOPIC_LABELS[topic]}, sent ${when(sentAt)}` : `Last message we sent them: ${TOPIC_LABELS[topic]}, ${when(sentAt)}`
}

function Tag({ children }: { children: string }) {
  return <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold uppercase text-[#0037b0]">{children}</span>
}
