// The one rule for which docket printer gets an item. Used by the dispatcher that creates print
// jobs and by the support agent's diagnosis, so the two can't disagree. (The client keeps its own
// copy in client/src/lib/printRouting.ts; keep them in step.)
//
// A printer with no categories selected prints every item (a "broadcast" printer). Otherwise it
// prints an item only when one of the item's categories is selected on it. An item with no known
// categories prints only at broadcast printers.
export type RoutedPrinter = { categories: { categoryId: string }[] };

export function printerRoutesItem(printer: RoutedPrinter, itemCategoryIds: ReadonlySet<string> | undefined): boolean {
  if (printer.categories.length === 0) return true;
  if (!itemCategoryIds) return false;
  return printer.categories.some((c) => itemCategoryIds.has(c.categoryId));
}
