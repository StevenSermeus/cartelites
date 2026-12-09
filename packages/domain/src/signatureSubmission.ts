/** Keep the exact wire payload once submission starts: signatures are immutable server-side. */
export class SignatureSubmission {
  attempt: { id: string; body: string } | null = null;
  signed = false;

  async submit<T extends { id: string; signedAt?: number }>(
    id: string,
    body: string,
    post: (attempt: { id: string; body: string }) => Promise<T>,
    list: () => Promise<T[]>,
    archive: (id: string) => Promise<unknown>,
  ): Promise<T> {
    const retry = this.attempt !== null;
    this.attempt ??= { id, body };
    try {
      return await post(this.attempt);
    } catch (error) {
      // Only explicit pre-commit rejections of the first attempt allow editing again.
      const code = (error as { code?: string })?.code;
      if (
        !retry &&
        code &&
        [
          'INVALID_SIGNATURE_OR_CONSENT',
          'INVALID_SIGNATURE',
          'SIGNATORY_REQUIRED',
          'RECEIPT_CHANGED',
          'RECEIPT_EXPIRED',
          'RECEIPT_TARGET_INVALID',
          'PURCHASE_COST_UNKNOWN',
          'RETURN_ALREADY_COMPLETED',
          'ITEM_UNAVAILABLE',
        ].includes(code)
      ) {
        this.attempt = null;
        throw error;
      }
      try {
        const row = await this.reconcile(list, archive);
        if (row) return row;
      } catch {
        /* The original submission remains unresolved; never unlock the pads. */
      }
      throw error;
    }
  }

  async reconcile<T extends { id: string; signedAt?: number }>(
    list: () => Promise<T[]>,
    archive: (id: string) => Promise<unknown>,
  ): Promise<T | null> {
    if (!this.attempt) return null;
    const row = (await list()).find(
      (row) => row.id === this.attempt!.id && typeof row.signedAt === 'number',
    );
    if (!row) return null;
    this.signed = true;
    await archive(row.id);
    return row;
  }
}
