import { toast } from 'sonner'
import { ordersApi } from '@/api/orders'
import type { ReturnReceiptData } from '@/api/orders'
import { printsBillsOnThisDevice } from '@/lib/localBillPrinting'
import { printHtml } from '@/lib/printHtml'
import { formatCurrency, formatPaymentMethod } from '@/lib/utils'

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

const refundLabel = (method: string) => (method === 'WALLET' ? 'Store credit' : formatPaymentMethod(method))

/** Prints a return receipt through the browser's print dialog. */
export function printReturnReceiptInBrowser(r: ReturnReceiptData) {
  const lines = r.lines
    .map(
      (l) => `
        <tr>
          <td>${l.quantity} × ${escapeHtml(l.name)}${l.restocked ? '' : '<div class="sub">written off</div>'}</td>
          <td class="right">${formatCurrency(l.amount)}</td>
        </tr>`,
    )
    .join('')
  printHtml(`
    <html>
      <head>
        <title>Return ${escapeHtml(r.returnNumber)}</title>
        <style>
          @page { size: 80mm auto; margin: 0; }
          * { box-sizing: border-box; }
          body { width: 80mm; margin: 0; padding: 10px 12px; font-family: -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif; font-size: 12.5px; line-height: 1.45; color: #000; }
          .center { text-align: center; } .right { text-align: right; } .bold { font-weight: 700; }
          .name { font-size: 18px; font-weight: 800; }
          .meta { font-size: 11px; color: #333; }
          .divider { border-top: 1px dashed #000; margin: 8px 0; }
          .title { font-size: 14px; font-style: italic; margin: 2px 0 8px; }
          .sub { font-size: 10.5px; color: #444; }
          table { width: 100%; border-collapse: collapse; } td { padding: 2px 0; vertical-align: top; }
        </style>
      </head>
      <body>
        <div class="center name">${escapeHtml(r.organization.name)}</div>
        <div class="divider"></div>
        <div class="meta">Return: ${escapeHtml(r.returnNumber)}<br/>Sale: ${escapeHtml(r.receiptNumber)}<br/>${new Date(r.createdAt).toLocaleString()}
          ${r.handledBy ? `<br/>Handled by: ${escapeHtml(r.handledBy)}` : ''}${r.approvedBy && r.approvedBy !== r.handledBy ? `<br/>Approved by: ${escapeHtml(r.approvedBy)}` : ''}
          ${r.customer ? `<br/>Customer: ${escapeHtml(r.customer.name)}${r.customer.phone ? ` (${escapeHtml(r.customer.phone)})` : ''}` : ''}</div>
        <div class="divider"></div>
        <div class="center title">Return Receipt</div>
        <table>${lines}</table>
        <div class="divider"></div>
        ${r.vatAmount > 0 ? `<table><tr><td>Includes VAT</td><td class="right">${formatCurrency(r.vatAmount)}</td></tr></table>` : ''}
        <table class="bold"><tr><td>REFUND</td><td class="right">${formatCurrency(r.refundAmount)}</td></tr></table>
        <table><tr><td>Paid back as</td><td class="right">${escapeHtml(refundLabel(r.refundMethod))}</td></tr></table>
        <div class="divider"></div>
        <div class="meta">Reason: ${escapeHtml(r.reason)}</div>
        ${r.organization.address ? `<div class="center meta">${escapeHtml(r.organization.address)}</div>` : ''}
      </body>
    </html>
  `)
}

/**
 * Prints a return receipt: to the bill printer through the print agent when one is set up,
 * otherwise (or when the agent is offline) through the browser's print dialog, like a bill.
 */
export async function printReturnReceipt(orderId: string, returnId: string): Promise<void> {
  if (!printsBillsOnThisDevice()) {
    try {
      const result = await ordersApi.printReturnReceipt(orderId, returnId)
      if (result.queued) {
        toast.success(`Return receipt sent to ${result.printers.join(', ')}`)
        return
      }
      if (result.agentOffline) {
        toast.warning('The print agent is offline', {
          description: `Couldn't reach ${result.printers.join(', ')}. Printing from this device instead.`,
        })
      }
    } catch {
      // Asking the printer must never be the reason a receipt doesn't print.
    }
  }
  printReturnReceiptInBrowser(await ordersApi.getReturnReceiptData(orderId, returnId))
}
