import { query, mutation } from './_generated/server';
import { requireLiveSession } from './sessionGuard';
import { cashbookDefinitions } from '../shared/cashbook';
const definitions = cashbookDefinitions(requireLiveSession, false);
export const day = query(definitions.day);
export const saveDay = mutation(definitions.saveDay);
export const savePurchase = mutation(definitions.savePurchase);
