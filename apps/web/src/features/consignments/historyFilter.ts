export type HistoryDeposit = {
  sellerId: string;
  sellerName: string;
  reference: string;
  flowVersion?: number;
  contractStatus?: string;
  items: { name: string; status: string }[];
};

export function filterConsignmentHistory<T extends HistoryDeposit>(
  deposits: T[],
  {
    sellerId = '',
    search = '',
    status = 'all',
  }: {
    sellerId?: string;
    search?: string;
    status?: string;
  },
): T[] {
  return deposits.filter(
    (deposit) =>
      (!sellerId || deposit.sellerId === sellerId) &&
      [deposit.sellerName, deposit.reference, ...deposit.items.map((item) => item.name)]
        .join(' ')
        .toLocaleLowerCase()
        .includes(search.toLocaleLowerCase()) &&
      (status === 'all' ||
        (status === 'signature'
          ? deposit.flowVersion === 2 && deposit.contractStatus !== 'signed'
          : deposit.items.some((item) => item.status === status))),
  );
}

export function consignmentHistoryPath(detailId: string | null, params: URLSearchParams) {
  const path = detailId
    ? `/admin/consignments/${encodeURIComponent(detailId)}`
    : '/admin/consignments';
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
