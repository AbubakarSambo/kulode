/**
 * The lines a split or move sends. The order can change after a line is ticked (a reduction, a
 * void, another till), so the selection is read against the order as it is now: a line that has
 * gone is dropped, and a count never exceeds what is left on it.
 */
export function moveLines(
  items: ReadonlyArray<{ id: string; quantity: number | string }>,
  selectedIds: ReadonlySet<string>,
  quantities: Readonly<Record<string, number>>,
): Array<{ itemId: string; quantity: number }> {
  return items
    .filter((item) => selectedIds.has(item.id))
    .map((item) => {
      const available = Number(item.quantity)
      return { itemId: item.id, quantity: Math.min(quantities[item.id] ?? available, available) }
    })
}
