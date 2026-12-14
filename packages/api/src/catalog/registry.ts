import { expenseItems } from "./items/expenses.js";
import type { CatalogItem } from "./definition.js";
import { monthlyRevenue } from "./items/monthly-revenue.js";
import { pedagogicalIndicators } from "./items/pedagogical-indicators.js";

/**
 * Every catalog item, in the order the model's prompt lists them. Append new items at the end:
 * reordering changes the prompt's bytes and invalidates the provider's cache.
 */
export const CATALOG_ITEMS: readonly CatalogItem[] = [
  pedagogicalIndicators,
  monthlyRevenue,
  ...expenseItems,
];
