import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { paymentPayload, newPaymentDraft } from '../src/salePayment';
import { createExportWorkbook } from '../src/exportWorkbook';
import type { AccountBoundRequest } from '../src/lib/accountScope';

test('payment extraction preserves pending and exact mixed settlements', () => {
  const draft = { ...newPaymentDraft(), date: '2026-12-08' };
  assert.deepEqual(paymentPayload({ ...draft, mode: 'pending' }, 2500), {
    paymentStatus: 'pending',
  });
  const result = paymentPayload(
    { ...draft, mode: 'mixed', cash: '10,25', reference: ' bank ' },
    2500,
  );
  assert.equal(result.payment?.cashCents, 1025);
  assert.equal(result.payment?.transferCents, 1475);
  assert.equal(result.payment?.reference, 'bank');
  assert.throws(() => paymentPayload({ ...draft, mode: 'mixed', cash: '25.01' }, 2500));
  assert.throws(() => paymentPayload({ ...draft, mode: 'cash', date: 'invalid' }, 2500));
});

test('workbook generation retains every sheet without requiring a screen or download', async () => {
  const resources: string[] = [];
  let assertions = 0;
  const request = Object.assign(
    async (path: string) => {
      resources.push(path.split('?')[0]);
      return { items: [], nextCursor: null, isDone: true };
    },
    {
      accountId: 'test',
      assertActive: () => {
        assertions++;
      },
    },
  ) as AccountBoundRequest;
  const bytes = await createExportWorkbook(request);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  assert.deepEqual(
    workbook.worksheets.map((sheet) => sheet.name),
    [
      'Échanges',
      'Articles échangés',
      'Achats',
      'Ventes',
      'Stock',
      'Dépôts',
      'Commissions',
      'Reversements',
      'Soldes déposants',
      'Clients',
      'Export',
    ],
  );
  assert.equal(new Set(resources).size, 8);
  assert.ok(assertions >= 3);
});

test('workbook generation rejects an expired account before reading data', async () => {
  let called = false;
  const request = Object.assign(
    async () => {
      called = true;
    },
    {
      accountId: 'old',
      assertActive: () => {
        throw new Error('ACCOUNT_SCOPE_CHANGED');
      },
    },
  ) as unknown as AccountBoundRequest;
  await assert.rejects(createExportWorkbook(request), /ACCOUNT_SCOPE_CHANGED/);
  assert.equal(called, false);
});

test('exchange exports retain trade value, carried cost, cash split and customer VAT separately', async () => {
  const exchange = {
    _id: 'e',
    reference: 'ECH-TEST',
    occurredAt: 1000,
    client: { name: 'Company', vatNumber: 'BE123' },
    direction: 'received',
    cashCents: 100,
    bankCents: 200,
    outgoingCostCents: 1000,
    transferredCostCents: 700,
    realizedGainCents: 0,
    outgoing: [{ itemId: 'old', name: 'Donné', quantity: 1, valueCents: 1300, costCents: 1000 }],
    incoming: [
      {
        itemId: 'new',
        name: 'Reçu',
        quantity: 1,
        valueCents: 1000,
        costCents: 700,
        askingPriceCents: 1800,
      },
    ],
  };
  const request = Object.assign(
    async (path: string) => ({
      items: path.startsWith('/exports/exchanges')
        ? [exchange]
        : path.startsWith('/exports/contacts')
          ? [{ _id: 'client', name: 'Company', vatNumber: 'BE123' }]
          : [],
      isDone: true,
      nextCursor: null,
    }),
    { accountId: 'test', assertActive: () => {} },
  ) as AccountBoundRequest;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await createExportWorkbook(request));
  assert.equal(workbook.getWorksheet('Échanges')!.getCell('D2').value, 'BE123');
  assert.equal(workbook.getWorksheet('Échanges')!.getCell('F2').value, 1);
  assert.equal(workbook.getWorksheet('Échanges')!.getCell('G2').value, 2);
  assert.equal(workbook.getWorksheet('Articles échangés')!.getCell('F3').value, 10);
  assert.equal(workbook.getWorksheet('Articles échangés')!.getCell('G3').value, 7);
  assert.equal(workbook.getWorksheet('Articles échangés')!.getCell('H3').value, 18);
  assert.equal(workbook.getWorksheet('Clients')!.getCell('F2').value, 'BE123');
});
