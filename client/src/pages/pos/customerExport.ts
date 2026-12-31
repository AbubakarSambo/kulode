import { customersApi } from '@/api'
import { downloadCsv } from '@/lib/csv'

const PAGE = 100 // the most the API returns at once

// A spreadsheet runs a cell that starts like a formula, and names are typed by anyone. Phone numbers keep their +.
const safe = (value: string) => (/^[=@\t\r]|^[+-](?![\d\s()-]*$)/.test(value) ? `'${value}` : value)

/** Every customer matching what the list is showing, not just the page on screen. */
export async function downloadCustomersCsv(filters: { search?: string; balance?: 'owing' }): Promise<number> {
  const rows: (string | number)[][] = [['Name', 'Phone', 'Email', 'Orders', 'Added']]
  let totalPages = 1
  for (let page = 1; page <= totalPages; page++) {
    const result = await customersApi.list({ ...filters, page, limit: PAGE, includeUnconfirmed: true })
    totalPages = result.meta.totalPages
    for (const c of result.data) {
      rows.push([safe(c.name), safe(c.phone ?? ''), safe(c.email ?? ''), c._count?.orders ?? 0, c.createdAt.slice(0, 10)])
    }
  }
  downloadCsv('customers.csv', rows)
  return rows.length - 1
}
