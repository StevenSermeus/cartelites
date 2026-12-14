/** Quantity includes the card already in the draft; stock always receives separate rows. */
export function purchaseQuantity(text: string, rowCount: number): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const quantity = Number(text);
  return Number.isSafeInteger(quantity) && quantity >= 1 && rowCount + quantity - 1 <= 500
    ? quantity
    : null;
}

export function expandPurchaseQuantity<
  T extends {
    key: string;
    localPhoto?: { dataUrl: string; filename: string; operationId: string };
  },
>(rows: readonly T[], key: string, text: string, newId: () => string): T[] {
  const quantity = purchaseQuantity(text, rows.length);
  if (quantity === null)
    throw new Error(
      'Indiquez une quantité entière positive, dans la limite de 500 cartes par rachat.',
    );
  const index = rows.findIndex((row) => row.key === key);
  if (index < 0) throw new Error('Carte introuvable dans le rachat.');
  const source = rows[index];
  const copies = Array.from({ length: quantity - 1 }, () => ({
    ...source,
    key: newId(),
    ...(source.localPhoto ? { localPhoto: { ...source.localPhoto, operationId: newId() } } : {}),
  }));
  return [...rows.slice(0, index + 1), ...copies, ...rows.slice(index + 1)];
}
