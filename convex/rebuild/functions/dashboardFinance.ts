import { query, mutation } from './_generated/server';
import { actor } from './domain';
import { dashboardFinanceDefinitions } from '../../shared/dashboardFinance';
const definitions = dashboardFinanceDefinitions(actor);
export const read = query(definitions.read);
export const add = mutation(definitions.add);
export const cancel = mutation(definitions.cancel);
export const save = mutation(definitions.save);
