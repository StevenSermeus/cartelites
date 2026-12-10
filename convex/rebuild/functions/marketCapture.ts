import { v } from 'convex/values';
import { internalMutation } from './_generated/server';
import {
  captureValidator,
  issueCredential,
  revokeCredential,
  ingestCapture,
  listCredentials,
  deleteCredential,
} from '../../shared/marketCapture';
export const issue = internalMutation({
  args: {
    actor: v.string(),
    tokenHash: v.string(),
    label: v.string(),
    expiresAt: v.union(v.number(), v.null()),
  },
  handler: issueCredential,
});
export const revoke = internalMutation({
  args: { actor: v.string(), credentialId: v.string() },
  handler: revokeCredential,
});
export const ingest = internalMutation({
  args: { tokenHash: v.string(), capture: captureValidator, digest: v.string() },
  handler: ingestCapture,
});

export const list = internalMutation({
  args: { actor: v.string(), cursor: v.union(v.string(), v.null()), limit: v.number() },
  handler: listCredentials,
});
export const remove = internalMutation({
  args: { actor: v.string(), credentialId: v.string() },
  handler: deleteCredential,
});
