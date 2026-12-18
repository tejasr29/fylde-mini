import { describe, expect, it } from "vitest";
import { db, resetDb } from "../src/db";
import type { Order } from "../src/types";
import {
  computeTotals,
  isPriceLockActive,
  lastSinglePenDispatch,
} from "../src/lib/pricing";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2027-01-20T10:00:00Z");

describe("isPriceLockActive", () => {
  it("is off when there was no previous single pen", () => {
    expect(isPriceLockActive(null, now)).toBe(false);
  });
  it("is on 24 days after dispatch", () => {
    expect(isPriceLockActive(new Date(now.getTime() - 24 * DAY), now)).toBe(true);
  });
  it("is off 25 days and 1 hour after dispatch", () => {
    const dispatched = new Date(now.getTime() - 25 * DAY - 60 * 60 * 1000);
    expect(isPriceLockActive(dispatched, now)).toBe(false);
  });
});

describe("isPriceLockActive boundary (exactly 25 x 24h)", () => {
  it("is on 1 ms before the 25 day mark", () => {
    expect(isPriceLockActive(new Date(now.getTime() - 25 * DAY + 1), now)).toBe(true);
  });
  it("is off at exactly 25 days", () => {
    expect(isPriceLockActive(new Date(now.getTime() - 25 * DAY), now)).toBe(false);
  });
  it("is off 25 days and 1 ms after dispatch", () => {
    expect(isPriceLockActive(new Date(now.getTime() - 25 * DAY - 1), now)).toBe(false);
  });
  it("is off 25.5 days after dispatch", () => {
    expect(isPriceLockActive(new Date(now.getTime() - 25.5 * DAY), now)).toBe(false);
  });
});

describe("lastSinglePenDispatch", () => {
  resetDb();
  const order = (id: number, lines: number[], dispatchedAt: Date | null): Order => ({
    id,
    userId: "u_alice",
    status: dispatchedAt ? "dispatched" : "paid",
    lines: lines.map((productId) => ({ productId, quantity: 1, unitPrice: "1.00" })),
    subtotal: "1.00",
    vat: "0.00",
    delivery: "4.99",
    total: "5.99",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    dispatchedAt,
    paymentId: "p",
  });
  const older = new Date("2026-11-01T10:00:00Z");
  const newer = new Date("2026-12-01T10:00:00Z");

  it("returns the MOST RECENT dispatch whatever the array order", () => {
    expect(lastSinglePenDispatch([order(1, [1], older), order(2, [1], newer)], db.products)).toEqual(newer);
    expect(lastSinglePenDispatch([order(2, [1], newer), order(1, [1], older)], db.products)).toEqual(newer);
  });
  it("ignores undispatched orders and orders with no single pen", () => {
    const orders = [order(1, [1], older), order(2, [3], newer), order(3, [1], null)];
    expect(lastSinglePenDispatch(orders, db.products)).toEqual(older);
  });
  it("is null when nothing qualifies", () => {
    expect(lastSinglePenDispatch([order(1, [3], newer)], db.products)).toBeNull();
  });
});

describe("computeTotals", () => {
  resetDb();

  it("adds delivery to a zero-VAT order", () => {
    const t = computeTotals(
      [{ productId: 1, quantity: 1, unitPrice: "109.00" }],
      db.products,
      "4.99",
    );
    expect(t).toEqual({
      subtotal: "109.00",
      vat: "0.00",
      delivery: "4.99",
      total: "113.99",
    });
  });

  it("works out the VAT included in a 20% item", () => {
    const t = computeTotals(
      [{ productId: 3, quantity: 1, unitPrice: "12.00" }],
      db.products,
      "4.99",
    );
    expect(t.vat).toBe("2.00");
    expect(t.total).toBe("16.99");
  });

  it("keeps total numeric, not string-concatenated (pen + vitamin D)", () => {
    const t = computeTotals(
      [
        { productId: 1, quantity: 1, unitPrice: "149.00" },
        { productId: 3, quantity: 2, unitPrice: "12.00" },
      ],
      db.products,
      "4.99",
    );
    expect(t).toEqual({ subtotal: "173.00", vat: "4.00", delivery: "4.99", total: "177.99" });
  });

  it("rounds VAT contained in an awkward 20% amount", () => {
    // 3.50 incl. VAT -> 0.5833... VAT -> 0.58
    const t = computeTotals(
      [{ productId: 4, quantity: 1, unitPrice: "3.50" }],
      db.products,
      "4.99",
    );
    expect(t.vat).toBe("0.58");
    expect(t.total).toBe("8.49");
  });

  it("has no floating point drift (0.1 + 0.2 style sums)", () => {
    const t = computeTotals(
      [{ productId: 4, quantity: 3, unitPrice: "3.10" }],
      db.products,
      "4.99",
    );
    expect(t.subtotal).toBe("9.30");
    expect(t.total).toBe("14.29");
  });
});
