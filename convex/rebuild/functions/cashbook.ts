import { query, mutation } from './_generated/server';
import { actor } from './domain';
import { cashbookDefinitions } from '../../shared/cashbook';
const definitions = cashbookDefinitions(actor, true);
export const day = query(definitions.day);
export const saveDay = mutation(definitions.saveDay);
export const savePurchase = mutation(definitions.savePurchase);
