import { internalMutation, internalQuery, query } from './_generated/server';
import {
  beginDefinition,
  nativeBeginDefinition,
  nativeAuditDefinition,
  beginNativeSearchRecoveryDefinition,
  recoverNativeSearchDefinition,
  publishNativePreviewDefinition,
  carryForwardDefinition,
  batchDefinition,
  batchesDefinition,
  validateDefinition,
  publishDefinition,
  publishLocalPreviewDefinition,
  statusDefinition,
  searchDefinition,
  browseDefinition,
  detailDefinition,
  gamesDefinition,
  resolveDefinition,
} from '../../shared/catalog';
export const beginNativeSearchRecovery = internalMutation(beginNativeSearchRecoveryDefinition);
export const recoverNativeSearch = internalMutation(recoverNativeSearchDefinition);
export const publishNativePreview = internalMutation(publishNativePreviewDefinition);
export const nativeBegin = internalMutation(nativeBeginDefinition);
export const nativeAudit = internalMutation(nativeAuditDefinition);
export const begin = internalMutation(beginDefinition);
export const carryForward = internalMutation(carryForwardDefinition);
export const batch = internalMutation(batchDefinition);
export const batches = internalMutation(batchesDefinition);
export const validate = internalMutation(validateDefinition);
export const publishLocalPreview = internalMutation(publishLocalPreviewDefinition);
export const publish = internalMutation(publishDefinition);
export const status = internalQuery(statusDefinition);
export const search = query(searchDefinition);
export const browse = query(browseDefinition);
export const detail = query(detailDefinition);
export const games = query(gamesDefinition);
export const resolve = query(resolveDefinition);

import { compactDigestsDefinition } from '../../shared/catalogDigestMaintenance';
export const compactDigests = internalMutation(compactDigestsDefinition);
