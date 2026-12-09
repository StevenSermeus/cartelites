/** Skip sparse filtered pages without changing the user's logical page number. */
export class EmptyPageScan {
  private readonly visited = new Set<string>();
  private count = 0;
  constructor(private readonly limit = 8) {}
  next(page: { items: unknown[]; nextCursor: string | null; isDone: boolean }, cursor?: string) {
    if (page.items.length || page.isDone || !page.nextCursor) return undefined;
    if (page.nextCursor === cursor || this.visited.has(page.nextCursor))
      throw new Error('La recherche ne peut pas avancer. Actualisez pour réessayer.');
    if (this.count >= this.limit) return undefined;
    this.visited.add(page.nextCursor);
    this.count++;
    return page.nextCursor;
  }
}
