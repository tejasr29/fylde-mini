import type { Money, Order, OrderLine, Product } from "../types";

/** A single pen keeps the lower price if it's reordered within this many days. */
export const PRICE_LOCK_DAYS = 25;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When the customer's most recent single-pen order was dispatched, or null if
 * they have never had one dispatched.
 */
export function lastSinglePenDispatch(
  orders: Order[],
  products: Product[],
): Date | null {
  const singlePenIds = new Set(
    products.filter((p) => p.singlePen).map((p) => p.id),
  );
  let latest: Date | null = null;
  for (const o of orders) {
    if (o.dispatchedAt === null) continue;
    if (!o.lines.some((l) => singlePenIds.has(l.productId))) continue;
    if (latest === null || o.dispatchedAt.getTime() > latest.getTime()) {
      latest = o.dispatchedAt;
    }
  }
  return latest;
}

/**
 * Price-lock rule: the lock lasts exactly 25 days (25 x 24 hours) from the
 * moment the last single pen was dispatched. Ordering at any point before
 * that moment gets the lock price; at or after it, the standard price.
 */
export function isPriceLockActive(
  lastDispatch: Date | null,
  now: Date,
): boolean {
  if (!lastDispatch) return false;
  const elapsedMs = now.getTime() - lastDispatch.getTime();
  return elapsedMs < PRICE_LOCK_DAYS * DAY_MS;
}

/** The price a customer pays for one unit of `product` right now. */
export function unitPriceFor(product: Product, lockActive: boolean): Money {
  if (product.singlePen && lockActive && product.lockPrice) {
    return product.lockPrice;
  }
  return product.standardPrice;
}

export type Totals = {
  subtotal: Money;
  vat: Money;
  delivery: Money;
  total: Money;
};

/** "109.00" -> 10900. Money strings have 2 decimals, so this is exact. */
const toPence = (m: Money): number => Math.round(Number(m) * 100);
const fromPence = (p: number): Money => (p / 100).toFixed(2);

/**
 * Order totals. All prices INCLUDE VAT (UK retail), so `vat` is the VAT
 * contained in the subtotal, for the invoice - it is not added on top.
 * total = subtotal + delivery. Every value is a string with 2 decimals.
 *
 * Works in whole pence so floating point cannot drift, and rounds VAT once
 * per VAT rate (on the summed gross) rather than per line.
 */
export function computeTotals(
  lines: OrderLine[],
  products: Product[],
  delivery: Money,
): Totals {
  let subtotal = 0;
  const grossByRate = new Map<number, number>();
  for (const line of lines) {
    const product = products.find((p) => p.id === line.productId);
    if (!product) throw new Error(`Unknown product ${line.productId}`);
    const lineTotal = toPence(line.unitPrice) * line.quantity;
    subtotal += lineTotal;
    grossByRate.set(
      product.vatRate,
      (grossByRate.get(product.vatRate) ?? 0) + lineTotal,
    );
  }
  let vat = 0;
  for (const [rate, gross] of grossByRate) {
    // VAT contained in a VAT-inclusive amount: gross * rate / (100 + rate)
    vat += Math.round((gross * rate) / (100 + rate));
  }
  const total = subtotal + toPence(delivery);
  return {
    subtotal: fromPence(subtotal),
    vat: fromPence(vat),
    delivery: fromPence(toPence(delivery)),
    total: fromPence(total),
  };
}
