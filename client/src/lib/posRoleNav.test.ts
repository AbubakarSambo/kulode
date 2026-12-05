import { describe, it, expect } from 'vitest'
import {
  CASHIER_ALLOWED_HREFS,
  DOCK_MAX,
  KITCHEN_ALLOWED_HREFS,
  RESTRICTED_ROLE_HREFS,
  SUPERVISOR_ALLOWED_HREFS,
  dockHrefs,
  getRestrictedHrefsUnion,
} from './posRoleNav'

describe('dockHrefs — the mobile/tablet bottom dock', () => {
  it('gives a cashier who also works the pass four buttons, not twelve', () => {
    const allowed = getRestrictedHrefsUnion(['CASHIER', 'PASS'])!
    expect(allowed).toHaveLength(13)
    expect(dockHrefs(allowed)).toEqual(['/pos/order/new', '/pos/orders', '/pos/tables', '/pos/kitchen'])
  })

  it('never exceeds DOCK_MAX for any role', () => {
    for (const hrefs of Object.values(RESTRICTED_ROLE_HREFS)) expect(dockHrefs(hrefs!).length).toBeLessThanOrEqual(DOCK_MAX)
    expect(dockHrefs(SUPERVISOR_ALLOWED_HREFS)).toHaveLength(DOCK_MAX)
  })

  it('keeps the kitchen boards for kitchen-only roles and the catalogue for a storekeeper', () => {
    expect(dockHrefs(KITCHEN_ALLOWED_HREFS)).toEqual(['/pos/kitchen', '/pos/drinks'])
    expect(dockHrefs(getRestrictedHrefsUnion(['STOREKEEPER'])!)).toEqual(['/inventory'])
  })

  it('ranks every href a role can reach, so none is silently unplaceable', () => {
    const all = new Set(Object.values(RESTRICTED_ROLE_HREFS).flat())
    for (const href of all) expect(dockHrefs([href!])).toEqual([href])
    expect(dockHrefs(CASHIER_ALLOWED_HREFS)).toEqual(['/pos/order/new', '/pos/orders', '/pos/tables', '/pos/customers'])
  })
})

describe('getRestrictedHrefsUnion — storekeeper', () => {
  it('shows a storekeeper only the catalogue', () => {
    expect(getRestrictedHrefsUnion(['STOREKEEPER'])).toEqual(['/inventory'])
  })

  it('adds the catalogue to a cashier who also keeps the store', () => {
    const hrefs = getRestrictedHrefsUnion(['CASHIER', 'STOREKEEPER'])
    expect(hrefs).toContain('/inventory')
    expect(hrefs).toContain('/pos/orders')
  })

  it('leaves a storekeeper who is also a manager unrestricted', () => {
    expect(getRestrictedHrefsUnion(['STOREKEEPER', 'MANAGER'])).toBeNull()
  })
})
