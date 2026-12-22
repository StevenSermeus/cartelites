import { dashboardFinanceTables } from '../../shared/dashboardFinance';
import { cashbookTables } from '../../shared/cashbookSchema';
import { marketTables, cardmarketRefreshTables } from '../../shared/marketCapture';
import { catalogTables } from '../../shared/catalogSchema';
import { activityTables } from '../../shared/itemActivity';
import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

const text = v.optional(v.string()),
  time = v.optional(v.number());
const money = v.union(v.number(), v.null());
const meta = {
  createdAt: v.number(),
  createdBy: text,
  updatedAt: time,
  updatedBy: text,
  revision: v.optional(v.number()),
};
const signature = v.array(v.array(v.array(v.number())));
const signatory = v.object({
  firstName: v.string(),
  lastName: v.string(),
  capacity: v.string(),
  signature: v.optional(v.union(signature, v.null())),
});
export const reference = v.union(
  v.object({ table: v.literal('accounts'), id: v.id('accounts') }),
  v.object({ table: v.literal('contacts'), id: v.id('contacts') }),
  v.object({ table: v.literal('products'), id: v.id('products') }),
  v.object({ table: v.literal('stockItems'), id: v.id('stockItems') }),
  v.object({ table: v.literal('purchases'), id: v.id('purchases') }),
  v.object({ table: v.literal('purchaseLines'), id: v.id('purchaseLines') }),
  v.object({ table: v.literal('stockLots'), id: v.id('stockLots') }),
  v.object({ table: v.literal('consignments'), id: v.id('consignments') }),
  v.object({ table: v.literal('consignmentRevisions'), id: v.id('consignmentRevisions') }),
  v.object({ table: v.literal('consignmentReturns'), id: v.id('consignmentReturns') }),
  v.object({ table: v.literal('depositorPayouts'), id: v.id('depositorPayouts') }),
  v.object({ table: v.literal('sales'), id: v.id('sales') }),
  v.object({ table: v.literal('saleLines'), id: v.id('saleLines') }),
  v.object({ table: v.literal('saleConflicts'), id: v.id('saleConflicts') }),
  v.object({ table: v.literal('stockOperations'), id: v.id('stockOperations') }),
  v.object({ table: v.literal('documents'), id: v.id('documents') }),
  v.object({ table: v.literal('files'), id: v.id('files') }),
);
export const lotSource = v.union(
  v.object({
    kind: v.literal('purchase'),
    purchaseId: v.id('purchases'),
    purchaseLineId: v.id('purchaseLines'),
  }),
  v.object({
    kind: v.literal('consignment'),
    consignmentId: v.id('consignments'),
    depositorId: v.id('contacts'),
  }),
  v.object({ kind: v.literal('opening'), operationId: v.id('stockOperations') }),
  v.object({ kind: v.literal('legacy-unknown'), legacyItemId: v.string() }),
);
export const tax = v.object({
  regime: v.union(v.literal('margin'), v.literal('other'), v.literal('unknown')),
  rateBps: money,
});
// Legacy snapshots stay opaque, immutable JSON *strings*. Import validates them through
// the preserved renderer adapter; runtime creation must go through that same boundary.
// This prevents unvalidated arbitrary Convex values being stored in business records.
const snapshot = v.object({
  renderer: v.union(
    v.literal('purchaseReceipt'),
    v.literal('consignmentReceipt'),
    v.literal('consignmentDocument'),
    v.literal('saleTicket'),
  ),
  legacyFormat: v.literal('v1'),
  json: v.string(),
});
export default defineSchema({
  ...dashboardFinanceTables,
  ...cashbookTables,
  ...marketTables,
  ...cardmarketRefreshTables,
  ...catalogTables,
  ...activityTables,
  accounts: defineTable({
    ...meta,
    email: v.string(),
    passwordHash: v.string(),
    sessionVersion: v.number(),
    signatory: v.optional(signatory),
    disabledAt: time,
  }).index('by_email', ['email']),
  sessions: defineTable({
    ...meta,
    accountId: v.id('accounts'),
    tokenId: v.optional(v.string()),
    expiresAt: v.number(),
    lastActivityAt: v.number(),
    revokedAt: time,
  })
    .index('by_account', ['accountId'])
    .index('by_token', ['tokenId']),
  passwordResetTokens: defineTable({
    ...meta,
    accountId: v.id('accounts'),
    tokenHash: v.string(),
    expiresAt: v.number(),
    consumedAt: time,
  })
    .index('by_token_hash', ['tokenHash'])
    .index('by_account', ['accountId']),
  loginAttempts: defineTable({
    ...meta,
    identifierHash: v.string(),
    windowStartedAt: v.number(),
    count: v.number(),
  }).index('by_identifier', ['identifierHash']),
  contacts: defineTable({
    ...meta,
    kind: v.union(v.literal('person'), v.literal('company')),
    name: v.string(),
    email: text,
    phone: text,
    address: text,
    companyNumber: text,
    vatNumber: text,
    archivedAt: time,
  }).index('by_name', ['name']),
  gradingCompanies: defineTable({
    ...meta,
    name: v.string(),
    normalizedName: v.string(),
    abbreviation: text,
    website: text,
    logoFileId: v.optional(v.id('files')),
    archivedAt: time,
  }).index('by_name', ['normalizedName']),
  products: defineTable({
    ...meta,
    catalogueLinkProvenance: text,
    publicAttributes: v.optional(v.record(v.string(), v.string())),
    privateAttributes: v.optional(v.record(v.string(), v.string())),
    type: v.union(v.literal('card'), v.literal('sealed'), v.literal('other')),
    tcg: text,
    name: v.string(),
    description: v.string(),
    set: text,
    printedIdentifier: text,
    language: text,
    variant: text,
    format: text,
    packSize: v.optional(v.number()),
    catalogue: v.optional(
      v.object({
        imageUrl: text,
        provider: text,
        cardId: text,
        setId: text,
        printedLanguage: text,
        catalogueVersion: text,
        variantId: text,
        printingId: text,
      }),
    ),
  })
    .index('by_name', ['name'])
    .index('by_catalog_card', ['catalogue.cardId']),
  stockItems: defineTable({
    excludedFromStockValuation: v.optional(v.boolean()),
    ...meta,
    productId: v.id('products'),
    tracking: v.union(v.literal('individual'), v.literal('quantity')),
    condition: text,
    serial: text,
    askingPriceCents: money,
    priceVisible: v.optional(v.boolean()),
    visible: v.boolean(),
    coverFileId: v.optional(v.id('files')),
    status: v.union(
      v.literal('available'),
      v.literal('sold'),
      v.literal('cancelled'),
      v.literal('returned'),
      v.literal('donated'),
    ),
    quantity: v.number(),
    origin: v.union(
      v.literal('purchase'),
      v.literal('supplier'),
      v.literal('consignment'),
      v.literal('legacy-unknown'),
    ),
    privateNotes: text,
  })
    .index('by_product', ['productId'])
    .index('by_status', ['status'])
    .index('by_public', ['visible', 'status']),
  itemGradings: defineTable({
    ...meta,
    stockItemId: v.id('stockItems'),
    companyId: v.id('gradingCompanies'),
    grade: v.string(),
    certificate: text,
    verificationUrl: text,
    notes: text,
    supersededAt: time,
  }).index('by_item', ['stockItemId', 'supersededAt']),
  purchases: defineTable({
    ...meta,
    contactId: v.id('contacts'),
    type: v.union(v.literal('buyback'), v.literal('supplier')),
    reference: v.string(),
    occurredAt: v.number(),
    status: v.union(v.literal('pending'), v.literal('active'), v.literal('cancelled')),
    buyerNote: text,
    sellerNote: text,
  })
    .index('by_contact', ['contactId', 'occurredAt'])
    .index('by_date', ['occurredAt'])
    .index('by_status', ['status', 'occurredAt']),
  purchaseLines: defineTable({
    ...meta,
    removedAt: time,
    purchaseId: v.id('purchases'),
    stockItemId: v.id('stockItems'),
    quantity: v.number(),
    costCents: money,
    estimatedValueCents: money,
    buybackRateBps: money,
    tax,
  })
    .index('by_purchase', ['purchaseId'])
    .index('by_item', ['stockItemId']),
  stockLots: defineTable({
    ...meta,
    stockItemId: v.id('stockItems'),
    source: lotSource,
    originalQuantity: v.number(),
    remainingQuantity: v.number(),
    originalCostCents: money,
    remainingCostCents: money,
    acquiredAt: v.number(),
    taxRateBps: money,
    openingBalanceOnly: v.boolean(),
  }).index('by_item_fifo', ['stockItemId', 'acquiredAt']),
  consignments: defineTable({
    ...meta,
    notes: text,
    depositorId: v.id('contacts'),
    reference: v.string(),
    occurredAt: v.number(),
    dueAt: time,
    status: v.union(v.literal('open'), v.literal('closed')),
    currentRevisionId: v.optional(v.id('consignmentRevisions')),
  })
    .index('by_depositor', ['depositorId', 'occurredAt'])
    .index('by_date', ['occurredAt']),
  consignmentRevisions: defineTable({
    ...meta,
    consignmentId: v.id('consignments'),
    number: v.number(),
    contractText: v.string(),
    contractVersion: v.string(),
    signatureState: v.union(
      v.literal('signed'),
      v.literal('awaiting_signature'),
      v.literal('legacy-unknown'),
    ),
    authorizationNote: text,
  }).index('by_consignment', ['consignmentId', 'number']),
  consignmentTerms: defineTable({
    ...meta,
    revisionId: v.id('consignmentRevisions'),
    stockItemId: v.id('stockItems'),
    agreedPriceCents: money,
    commissionRateBps: money,
  }).index('by_revision_item', ['revisionId', 'stockItemId']),
  consignmentReturns: defineTable({
    ...meta,
    consignmentId: v.id('consignments'),
    occurredAt: v.number(),
    conditionNotes: v.string(),
    completedAt: time,
  }).index('by_consignment', ['consignmentId', 'occurredAt']),
  consignmentReturnLines: defineTable({
    ...meta,
    returnId: v.id('consignmentReturns'),
    lotId: v.id('stockLots'),
    quantity: v.number(),
  }).index('by_return', ['returnId']),
  depositorPayouts: defineTable({
    ...meta,
    depositorId: v.id('contacts'),
    amountCents: v.number(),
    method: v.string(),
    occurredAt: v.number(),
    reference: text,
    reversalId: v.optional(v.id('depositorPayouts')),
  }).index('by_depositor', ['depositorId', 'occurredAt']),
  sales: defineTable({
    ...meta,
    reference: v.string(),
    occurredAt: v.number(),
    contactId: v.optional(v.id('contacts')),
    customerName: text,
    status: v.union(v.literal('confirmed'), v.literal('cancelled')),
  })
    .index('by_date', ['occurredAt'])
    .index('by_status', ['status', 'occurredAt']),
  saleLines: defineTable({
    ...meta,
    productSnapshot: v.optional(
      v.object({
        name: v.string(),
        set: text,
        identifier: text,
        language: text,
        condition: text,
        gradingCompany: text,
        gradingGrade: text,
        gradingCertificate: text,
      }),
    ),
    saleId: v.id('sales'),
    stockItemId: v.id('stockItems'),
    quantity: v.number(),
    lineTotalCents: v.number(),
    costCents: money,
    description: v.string(),
    taxRateBps: money,
    taxRegime: v.union(v.literal('margin'), v.literal('other'), v.literal('unknown')),
    consignmentRevisionId: v.optional(v.id('consignmentRevisions')),
    depositorId: v.optional(v.id('contacts')),
    commissionCents: money,
    depositorAmountCents: money,
    paymentStatus: v.union(v.literal('received'), v.literal('pending'), v.literal('unknown')),
  })
    .index('by_sale', ['saleId'])
    .index('by_item', ['stockItemId'])
    .index('by_depositor', ['depositorId']),
  saleAllocations: defineTable({
    ...meta,
    saleLineId: v.id('saleLines'),
    lotId: v.id('stockLots'),
    quantity: v.number(),
    costCents: money,
    restored: v.boolean(),
  })
    .index('by_sale_line', ['saleLineId'])
    .index('by_lot', ['lotId']),
  salePayments: defineTable({
    ...meta,
    previousCollectionStatus: v.optional(
      v.union(v.literal('received'), v.literal('pending'), v.literal('unknown')),
    ),
    collectionStatus: v.optional(
      v.union(v.literal('received'), v.literal('pending'), v.literal('unknown')),
    ),
    historyKind: v.optional(v.union(v.literal('initial'), v.literal('revision'))),
    saleId: v.id('sales'),
    occurredAt: v.number(),
    cashCents: v.number(),
    transferCents: v.number(),
    reference: text,
    supersedesId: v.optional(v.id('salePayments')),
    status: v.union(v.literal('active'), v.literal('superseded'), v.literal('reversed')),
  })
    .index('by_cashbook_payment_date', ['occurredAt'])
    .index('by_sale', ['saleId', 'createdAt']),
  saleConflicts: defineTable({
    ...meta,
    attemptedSale: v.optional(
      v.object({
        occurredAt: v.number(),
        quantity: v.number(),
        lineTotalCents: v.number(),
        customerName: text,
      }),
    ),
    stockItemId: v.id('stockItems'),
    operationKey: v.string(),
    reason: v.string(),
    status: v.union(v.literal('open'), v.literal('resolved')),
    resolutionNote: text,
    resolvedAt: time,
  })
    .index('by_status', ['status'])
    .index('by_operation', ['operationKey']),
  stockOperations: defineTable({
    ...meta,
    occurredAtKnown: v.optional(v.boolean()),
    costCents: v.optional(money),
    historyComplete: v.optional(v.boolean()),
    quantity: v.optional(v.number()),
    packSize: v.optional(v.number()),
    targetItemId: v.optional(v.id('stockItems')),
    note: text,
    kind: v.union(
      v.literal('acquisition'),
      v.literal('sale'),
      v.literal('gift'),
      v.literal('display-opening'),
      v.literal('return'),
      v.literal('reversal'),
      v.literal('opening-balance'),
    ),
    occurredAt: v.number(),
    reason: text,
    recipient: text,
    source: v.optional(reference),
    reversesId: v.optional(v.id('stockOperations')),
  })
    .index('by_date', ['occurredAt'])
    .index('by_reversal', ['reversesId']),
  stockMovements: defineTable({
    ...meta,
    operationId: v.id('stockOperations'),
    lotId: v.id('stockLots'),
    quantityDelta: v.number(),
    costDeltaCents: money,
  })
    .index('by_operation', ['operationId'])
    .index('by_lot', ['lotId']),
  files: defineTable({
    ...meta,
    objectKey: v.string(),
    filename: v.string(),
    contentType: v.string(),
    size: money,
    sha256: text,
    thumbnailKey: text,
    uploadState: v.union(v.literal('complete'), v.literal('pending')),
  }).index('by_object_key', ['objectKey']),
  fileLinks: defineTable({
    ...meta,
    fileId: v.id('files'),
    target: reference,
    purpose: v.union(
      v.literal('photo'),
      v.literal('evidence'),
      v.literal('document'),
      v.literal('signature'),
    ),
    displayOrder: v.number(),
  })
    .index('by_target', ['target.table', 'target.id'])
    .index('by_file', ['fileId']),
  documents: defineTable({
    ...meta,
    kind: v.union(
      v.literal('purchase'),
      v.literal('consignment'),
      v.literal('consignment_return'),
      v.literal('sale_ticket'),
      v.literal('statement'),
      v.literal('payment'),
    ),
    version: v.number(),
    status: v.union(v.literal('prepared'), v.literal('signed'), v.literal('archived')),
    inputSnapshot: snapshot,
    shopSnapshotJson: v.string(),
    rendererVersion: v.literal('legacy-preserved'),
    pdfFileId: v.optional(v.id('files')),
    expiresAt: time,
    signedAt: time,
  })
    .index('by_date', ['createdAt'])
    .index('by_kind', ['kind', 'createdAt']),
  documentLinks: defineTable({ ...meta, documentId: v.id('documents'), target: reference })
    .index('by_document', ['documentId'])
    .index('by_target', ['target.table', 'target.id']),
  documentSignatures: defineTable({
    ...meta,
    documentId: v.id('documents'),
    role: v.union(v.literal('company'), v.literal('client')),
    identityJson: v.string(),
    strokes: signature,
    consent: v.string(),
    signedAt: v.number(),
  }).index('by_document', ['documentId']),
  emailDeliveries: defineTable({
    ...meta,
    httpStatus: v.optional(v.number()),
    documentId: v.id('documents'),
    recipient: text,
    attemptKey: v.string(),
    providerId: text,
    state: v.union(
      v.literal('accepted'),
      v.literal('failed'),
      v.literal('sending'),
      v.literal('unknown'),
    ),
    error: text,
    attemptAt: v.number(),
  })
    .index('by_document', ['documentId', 'attemptAt'])
    .index('by_attempt', ['attemptKey']),
  auditEvents: defineTable({
    ...meta,
    actor: text,
    record: v.optional(reference),
    action: v.string(),
    occurredAt: v.number(),
    legacyTable: text,
    legacyId: text,
    changeJson: v.string(),
  })
    .index('by_action', ['action'])
    .index('by_record', ['record.table', 'record.id'])
    .index('by_record_action', ['record.table', 'record.id', 'action'])
    .index('by_date', ['occurredAt']),
  operations: defineTable({
    ...meta,
    actor: v.string(),
    key: v.string(),
    kind: v.string(),
    payloadHash: v.string(),
    results: v.array(reference),
  }).index('by_actor_key', ['actor', 'key']),
  legacyMappings: defineTable({
    ...meta,
    oldTable: v.string(),
    oldId: v.string(),
    newTable: v.string(),
    newId: v.string(),
    batch: v.string(),
    sourceHash: text,
  })
    .index('by_source', ['batch', 'oldTable', 'oldId', 'newTable'])
    .index('by_legacy_record', ['oldTable', 'oldId', 'newTable'])
    .index('by_new', ['newTable', 'newId', 'oldTable']),
  migrationRuns: defineTable({
    batch: v.string(),
    sourceDigest: v.string(),
    planDigest: v.string(),
    status: v.union(v.literal('importing'), v.literal('complete')),
    countsJson: v.string(),
    totalsJson: v.string(),
    createdAt: v.number(),
    completedAt: time,
  })
    .index('by_batch', ['batch'])
    .index('by_status', ['status']),
});
