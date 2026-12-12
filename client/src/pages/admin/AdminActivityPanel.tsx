import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Card, Input } from '@/components/ui'
import { platformApi } from '@/api/platform'

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Africa/Lagos',
      })
    : 'Not yet'

/** Who runs each business, and when they were last in it. */
export function AdminActivityPanel({ onOpenOrganization }: { onOpenOrganization: (id: string) => void }) {
  const [search, setSearch] = useState('')
  const { data, isLoading } = useQuery({
    queryKey: ['platform', 'admin-activity'],
    queryFn: () => platformApi.getAdminActivity(),
    refetchInterval: 60_000,
  })

  if (isLoading) return <p className="py-12 text-center text-xs font-semibold text-[#434655]">Loading admins...</p>
  if (!data) return <p className="py-12 text-center text-xs font-semibold text-[#ba1a1a]">Couldn't load admin activity.</p>

  const term = search.trim().toLowerCase()
  const matches = (text: string | null) => !!text && text.toLowerCase().includes(term)
  const organizations = data.organizations.filter(
    (org) => !term || matches(org.name) || org.admins.some((a) => matches(a.name) || matches(a.email)),
  )

  return (
    <Card className="border-0 shadow-[0px_12px_32px_rgba(0,55,176,0.04)] rounded-3xl bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-bold text-[#121c28]">Admins and super admins</h3>
          <p className="text-[11px] text-[#434655]">
            Lagos time. Recording began with this screen, so "Not yet" means not since then. A sign-in lasts up to 7
            days, so someone can be active long after they last signed in.
          </p>
        </div>
        <Input
          aria-label="Search organizations or admins"
          placeholder="Search organization or person"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-64"
        />
      </div>
      {organizations.length === 0 ? (
        <p className="py-4 text-xs text-[#434655]">No organization matches.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-[#121c28] tabular-nums">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-[#434655]">
                <th className="px-3 py-2 text-left">Organization</th>
                <th className="px-3 py-2 text-left">Person</th>
                <th className="px-3 py-2 text-left">Role</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">Last active</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">Last signed in</th>
              </tr>
            </thead>
            {organizations.map((org) => (
              // One body per organization, so its people share a shade.
              <tbody key={org.id} className="odd:bg-[#eef4ff]">
                {(org.admins.length ? org.admins : [null]).map((admin, i) => (
                  <tr key={admin?.id ?? 'none'}>
                    <td className="px-3 py-1 align-top">
                      {i === 0 && (
                        <button
                          type="button"
                          onClick={() => onOpenOrganization(org.id)}
                          className="min-h-[44px] cursor-pointer text-left font-semibold text-[#0037b0]"
                        >
                          {org.name}
                        </button>
                      )}
                    </td>
                    {admin ? (
                      <>
                        <td className="px-3 py-2">
                          <span className="font-semibold">{admin.name}</span>
                          {admin.email && <span className="ml-2 text-[#434655]">{admin.email}</span>}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {admin.role === 'SUPER_ADMIN' ? 'Super admin' : 'Admin'}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">{when(admin.lastSeenAt)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">{when(admin.lastLoginAt)}</td>
                      </>
                    ) : (
                      <td colSpan={4} className="px-3 py-2 text-[#434655]">No active admin</td>
                    )}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </Card>
  )
}
