import type { Exchange } from '../../../packages/domain/src/exchange';
import type { Item, Purchase, Sale, Client } from './models';
import type { Consignment, ConsignmentBalances } from './consignments';
import type { AccountBoundRequest } from './lib/accountScope';
import { readExportPages, exportBalances, exportDate } from './lib/exportPages';
import { moneyCell, moneyDifference, allocatedSaleCost, stockValuation } from './lib/financialValues';
import { paymentStatusLabel } from './salePayment';
import { currencySymbol, shopTimezone } from './shopFormat';
import { brand } from './brand';

const cardLanguages = [
  { id: 'fr', name: 'Français' },
  { id: 'en', name: 'Anglais' },
  { id: 'ja', name: 'Japonais' },
] as const;

const cardConditions = [
  { id: 'M', name: 'Mint (M)' },
  { id: 'NM', name: 'Near Mint (NM)' },
  { id: 'EX', name: 'Excellent (EX)' },
  { id: 'GD', name: 'Good (GD)' },
  { id: 'LP', name: 'Light Played (LP)' },
  { id: 'PL', name: 'Played (PL)' },
  { id: 'PO', name: 'Poor (PO)' },
] as const;
const languageLabel = (id?: string) =>
  id === 'zh' ? 'Chinois' : cardLanguages.find((language) => language.id === id)?.name ?? 'Français';
const conditionLabel = (id?: string) =>
  cardConditions.find((condition) => condition.id === id)?.name ?? 'Near Mint (NM)';

/** Returns the complete workbook; the caller owns download and progress UI. */
export async function createExportWorkbook(request: AccountBoundRequest) {
    request.assertActive();
    const readingStartedAt = new Date();
    type ExportSale = Sale & {sellerId?:string;balanceEligible:boolean;exportRowId:string};
    type ExportLot = {itemId:string;remainingQuantity:number;remainingCostCents:number|null};
    const [purchases, consignments, exportSales, exportStock, clients, payments, stockLots, exchanges] = await Promise.all([
      readExportPages<Purchase>(request,'purchases'), readExportPages<Consignment>(request,'consignments'),
      readExportPages<ExportSale>(request,'sales'), readExportPages<Item>(request,'stock'),
      readExportPages<Client & {hasDeposits:boolean}>(request,'contacts'),
      readExportPages<ConsignmentBalances['payments'][number]>(request,'payments'),
      readExportPages<ExportLot>(request,'stockLots'),
      readExportPages<Exchange>(request,'exchanges'),
    ]);
    const readingFinishedAt = new Date();
    const balances = {payments, balances:exportBalances(clients,exportSales,payments)};
    const lotsByItem = new Map<string,ExportLot[]>();
    for(const lot of stockLots){const rows=lotsByItem.get(lot.itemId)??[];rows.push(lot);lotsByItem.set(lot.itemId,rows);}
    const valuedStock=exportStock.filter(item=>item.status!=='pending'&&item.status!=='cancelled'&&item.origin!=='consignment');
    const valuations=new Map(valuedStock.map(item=>[item._id,stockValuation(item,lotsByItem.get(item._id)??[])]));
    const { default: ExcelJS } = await import('exceljs');request.assertActive();
    const wb = new ExcelJS.Workbook();
    wb.creator = brand.name;
    wb.created = new Date();
    const exchangeSheet = wb.addWorksheet('Échanges');
    exchangeSheet.addRow(['Référence', 'Date', 'Client', 'TVA client', 'Sens complément', 'Espèces', 'Virement', 'Coût donné', 'Coût transmis', 'Gain déjà réalisé', 'Représentant client', 'Fonction', 'Date signature', 'Document signé']);
    const exchangeLines = wb.addWorksheet('Articles échangés');
    exchangeLines.addRow(['Référence échange', 'Sens article', 'Identifiant stock', 'Article', 'Quantité', 'Valeur de trade du lot', 'Coût réel du lot', 'Prix de vente prévu par unité', 'Échange précédent', 'Valeur estimée du lot', 'Décote (%)']);
    for (const exchange of exchanges) {
      exchangeSheet.addRow([exchange.reference, exportDate(exchange.occurredAt,shopTimezone), exchange.client.name, exchange.client.vatNumber ?? '', exchange.direction, moneyCell(exchange.cashCents), moneyCell(exchange.bankCents), moneyCell(exchange.outgoingCostCents), moneyCell(exchange.transferredCostCents), moneyCell(exchange.realizedGainCents), exchange.representative?.name ?? '', exchange.representative?.capacity ?? '', exportDate(exchange.signedAt,shopTimezone), exchange.signedReceiptId ?? '']);
      for (const side of ['outgoing', 'incoming'] as const) for (const line of exchange[side]) exchangeLines.addRow([exchange.reference, side==='outgoing'?'Donné':'Reçu', line.itemId, line.name, line.quantity, moneyCell(line.valueCents), moneyCell(line.costCents), moneyCell(line.askingPriceCents), line.sourceExchangeId ?? '', moneyCell(line.estimatedValueCents), line.discountPercent ?? '']);
    }
    const purchasesSheet = wb.addWorksheet('Achats');
    purchasesSheet.addRow([
      'Référence rachat',
      'Identifiant objet',
      'Date rachat',
      'Vendeur',
      'Désignation',
      'Série',
      'N° identification',
      'Langue',
      'État',
      'Société de gradation',
      'Note de gradation',
      'N° de certification',
      'Notes de gradation',
      "Valeur actuelle (€)".replaceAll('€',currencySymbol),
      'Décote (%)',
      'N° série',
      "Prix achat (€)".replaceAll('€',currencySymbol),
      "Prix vente demandé (€)".replaceAll('€',currencySymbol),
      'Régime TVA',
      'Statut',
    ]);
    for (const purchase of purchases) {
      if (purchase.status !== 'active') continue;
      for (const item of purchase.items) {
        if (item.status === 'pending' || item.status === 'cancelled') continue;
        purchasesSheet.addRow([
          purchase.reference,
          item._id,
          exportDate(purchase.occurredAt,shopTimezone),
          purchase.sellerName,
          item.name,
          item.series ?? '',
          item.identifier ?? '',
          languageLabel(item.language),
          conditionLabel(item.condition),
          item.gradingCompany ?? '',
          item.gradingGrade ?? '',
          item.gradingCertificate ?? '',
          item.gradingNotes ?? '',
          moneyCell(item.marketValueCents),
          item.discountPercent ?? '',
          item.serialNumber ?? '',
          moneyCell(item.purchasePriceCents),
          moneyCell(item.askingPriceCents),
          item.vatRegime,
          purchase.status,
        ]);
      }
    }
    const salesSheet = wb.addWorksheet('Ventes');
    salesSheet.addRow([
      'Identifiant objet',
      'Désignation',
      'Série',
      'N° identification',
      'Langue',
      'État',
      'Société de gradation',
      'Note de gradation',
      'N° de certification',
      'Notes de gradation',
      'Date vente',
      'Quantité vendue',
      "Total vente (€)".replaceAll('€',currencySymbol),
      'Référence achat origine',
      'Date achat origine',
      'Vendeur origine',
      "Valeur actuelle (€)".replaceAll('€',currencySymbol),
      'Décote (%)',
      "Coût total attribué (€)".replaceAll('€',currencySymbol),
      "Écart vente moins achat (€)".replaceAll('€',currencySymbol),
      'Régime TVA',
      'Client final',
      'Statut',
      'Encaissement', "Espèces reçues (€)".replaceAll('€',currencySymbol), "Virement reçu (€)".replaceAll('€',currencySymbol), 'Date réception', 'Référence paiement',
    ]);
    for (const sale of exportSales) {
      if (sale.status !== 'active' || sale.origin === 'consignment') continue;
      salesSheet.addRow([
        sale.itemId,
        sale.itemName,
        sale.series ?? '',
        sale.identifier ?? '',
        languageLabel(sale.language),
        conditionLabel(sale.condition),
        sale.gradingCompany ?? '',
        sale.gradingGrade ?? '',
        sale.gradingCertificate ?? '',
        sale.gradingNotes ?? '',
        exportDate(sale.occurredAt,shopTimezone),
        sale.quantity??'',
        sale.salePriceCents / 100,
        sale.purchaseReference,
        exportDate(sale.purchaseOccurredAt,shopTimezone),
        sale.sellerName,
        moneyCell(sale.marketValueCents),
        sale.discountPercent ?? '',
        moneyCell(allocatedSaleCost(sale)),
        moneyCell(moneyDifference(sale.salePriceCents,allocatedSaleCost(sale))),
        sale.vatRegime,
        sale.customerName ?? '',
        sale.status,
        paymentStatusLabel(sale), sale.payment ? sale.payment.cashCents / 100 : '', sale.payment ? sale.payment.transferCents / 100 : '', sale.payment ? exportDate(sale.payment.receivedAt,shopTimezone) : '', sale.payment?.reference ?? '',
      ]);
    }
    const stock = wb.addWorksheet('Stock');
    stock.addRow([
      'Identifiant objet',
      'Désignation',
      'Série',
      'N° identification',
      'Langue',
      'État',
      'Société de gradation',
      'Note de gradation',
      'N° de certification',
      'Notes de gradation',
      'N° série',
      'Référence rachat',
      'Date rachat',
      'Vendeur origine',
      "Valeur actuelle (€)".replaceAll('€',currencySymbol),
      'Décote (%)',
      'Quantité actuellement en stock',
      "Coût total restant des lots (€)".replaceAll('€',currencySymbol),
      'État du coût restant',
      "Coût historique de la ligne d’achat (€)".replaceAll('€',currencySymbol),
      "Prix demandé unitaire (€)".replaceAll('€',currencySymbol),
      "Valeur totale au prix demandé (€)".replaceAll('€',currencySymbol),
      'Régime TVA',
      'Statut',
      'Visibilité catalogue',
    ]);
    for (const item of exportStock) {
      if (item.status === 'pending' || item.status === 'cancelled' || item.origin === 'consignment') continue;
      const valuation=valuations.get(item._id)!;
      stock.addRow([
        item._id,
        item.name,
        item.series ?? '',
        item.identifier ?? '',
        languageLabel(item.language),
        conditionLabel(item.condition),
        item.gradingCompany ?? '',
        item.gradingGrade ?? '',
        item.gradingCertificate ?? '',
        item.gradingNotes ?? '',
        item.serialNumber ?? '',
        item.purchaseReference,
        exportDate(item.purchaseOccurredAt,shopTimezone),
        item.sellerName,
        moneyCell(item.marketValueCents),
        item.discountPercent ?? '',
        valuation.quantity??'',
        moneyCell(valuation.remainingCostCents),
        valuation.remainingCostCents===null?'Inconnu ou incomplet':'Connu',
        moneyCell(item.purchasePriceCents),
        moneyCell(valuation.unitAskingPriceCents),
        moneyCell(valuation.totalAskingPriceCents),
        item.vatRegime,
        item.status,
        item.hiddenFromCatalogue ? 'Masqué' : 'Visible',
      ]);
    }
    const depositSheet = wb.addWorksheet('Dépôts');
    depositSheet.addRow(['Référence', 'Date dépôt', 'Échéance', 'Déposant', 'Identifiant article', 'Article', 'Type', 'Description', "Prix convenu (€)".replaceAll('€',currencySymbol), 'Commission (%)', "Au déposant au prix convenu (€)".replaceAll('€',currencySymbol), 'Statut', 'Conditions']);
    for (const deposit of consignments) for (const item of deposit.items) depositSheet.addRow([deposit.reference, exportDate(deposit.occurredAt,shopTimezone), deposit.dueAt ? exportDate(deposit.dueAt,shopTimezone) : '', deposit.sellerName, item._id, item.name, item.productType, item.description ?? '', (item.agreedPriceCents ?? item.askingPriceCents) / 100, item.commissionRateBps / 100, ((item.agreedPriceCents ?? item.askingPriceCents) - Math.round((item.agreedPriceCents ?? item.askingPriceCents) * item.commissionRateBps / 10000)) / 100, item.status, deposit.notes ?? '']);
    const commissionSheet = wb.addWorksheet('Commissions');
    commissionSheet.addRow(['Vente', 'Article', 'Déposant', 'Date', "Encaissement (€)".replaceAll('€',currencySymbol), 'Commission (%)', "Commission (€)".replaceAll('€',currencySymbol), "Part déposant (€)".replaceAll('€',currencySymbol), 'Statut', 'Encaissement', "Espèces reçues (€)".replaceAll('€',currencySymbol), "Virement reçu (€)".replaceAll('€',currencySymbol), 'Date réception', 'Référence paiement']);
    for (const sale of exportSales.filter(sale => sale.origin === 'consignment')) commissionSheet.addRow([sale._id, sale.itemName, sale.sellerName, exportDate(sale.occurredAt,shopTimezone), sale.salePriceCents / 100, sale.commissionRateBps==null?'':sale.commissionRateBps/100, moneyCell(sale.commissionCents), moneyCell(sale.depositorAmountCents), sale.status, paymentStatusLabel(sale), sale.payment ? sale.payment.cashCents / 100 : '', sale.payment ? sale.payment.transferCents / 100 : '', sale.payment ? exportDate(sale.payment.receivedAt,shopTimezone) : '', sale.payment?.reference ?? '']);
    const paymentsSheet = wb.addWorksheet('Reversements');
    paymentsSheet.addRow(['Identifiant', 'Déposant', 'Date', "Montant (€)".replaceAll('€',currencySymbol), 'Mode', 'Référence']);
    for (const payment of balances.payments) paymentsSheet.addRow([payment._id, payment.sellerName, exportDate(payment.occurredAt,shopTimezone), payment.amountCents / 100, payment.method, payment.reference ?? '']);
    const balancesSheet = wb.addWorksheet('Soldes déposants');
    balancesSheet.addRow(['Déposant', "Part des ventes actives (€)".replaceAll('€',currencySymbol), "Versé (€)".replaceAll('€',currencySymbol), "Solde dû / régularisation négative (€)".replaceAll('€',currencySymbol)]);
    for (const balance of balances.balances) balancesSheet.addRow([balance.sellerName, moneyCell(balance.earnedCents), moneyCell(balance.paidCents), moneyCell(balance.balanceCents)]);
    const clientsSheet = wb.addWorksheet('Clients');
    clientsSheet.addRow(['Identifiant client', 'Nom', 'E-mail', 'Téléphone', 'Adresse', 'Numéro de TVA', 'Type de client']);
    for (const client of clients)
      clientsSheet.addRow([
        client._id,
        client.name,
        client.email ?? '',
        client.phone ?? '',
        client.address ?? '',
        client.vatNumber ?? '',
        client.vatNumber ? 'Entreprise' : 'Particulier',
      ]);
    const meta = wb.addWorksheet('Export');
    meta.addRow(['Généré le (UTC)', new Date().toISOString()]);
    meta.addRow(['Début de lecture (UTC)', readingStartedAt.toISOString()]);
    meta.addRow(['Fin de lecture (UTC)', readingFinishedAt.toISOString()]);
    meta.addRow(['Périmètre', 'Toutes les pages des données centrales pendant cet intervalle. Des modifications simultanées peuvent être visibles entre les pages ; cet export ne constitue pas un instantané atomique.']);
    meta.addRow(['Dates métier', `Dates civiles au format AAAA-MM-JJ dans le fuseau ${shopTimezone}.`]);
    meta.addRow(['Coûts inconnus', 'Cellules vides : coût non renseigné ; aucune marge calculée sans coût connu. Un coût nul connu reste 0.']);
    meta.addRow(['Stock', 'Quantité et coût total restant : lots actuellement détenus. Coût historique de ligne : acquisition d’origine, non unitaire. Prix demandé : unitaire ; valeur demandée : quantité × prix unitaire, sans valeur de vente garantie.']);
    for (const sheet of [purchasesSheet, salesSheet, stock, depositSheet, commissionSheet, paymentsSheet, balancesSheet, clientsSheet, meta]) {
      const lastColumn = sheet.columnCount;
      sheet.autoFilter = {
        from: 'A1',
        to: { row: Math.max(sheet.rowCount, 1), column: lastColumn },
      };
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF124C70' } };
      sheet.columns.forEach((column) => {
        let width = 12;
        column.eachCell?.({ includeEmpty: false }, (cell) => {
          width = Math.max(width, String(cell.value ?? '').length + 2);
        });
        column.width = Math.min(width, 34);
      });
    }
    const blob = await wb.xlsx.writeBuffer();request.assertActive();
    return blob;
}
