import { beforeEach, describe, expect, it } from "vitest";
import { WEBHOOK_SECRET, app } from "../src/app";
import { db, resetDb } from "../src/db";

beforeEach(() => resetDb());

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

describe("API", () => {
  it("lists products", async () => {
    const res = await app.request("/products");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: unknown[] };
    expect(json.data.length).toBe(4);
  });

  it("refuses to place an order without a user", async () => {
    const res = await post("/orders", { lines: [{ productId: 1, quantity: 1 }] });
    expect(res.status).toBe(401);
  });

  it("places an order at the standard price for a first-time customer", async () => {
    const res = await post(
      "/orders",
      { lines: [{ productId: 1, quantity: 1 }] },
      { "x-user-id": "u_alice" },
    );
    expect(res.status).toBe(201);
    const json = (await res.json()) as { data: { total: string; status: string } };
    expect(json.data.status).toBe("pending");
    expect(json.data.total).toBe("153.99");
  });

  it("rejects an unknown product", async () => {
    const res = await post(
      "/orders",
      { lines: [{ productId: 999, quantity: 1 }] },
      { "x-user-id": "u_alice" },
    );
    expect(res.status).toBe(400);
  });

  const placeOrder = async (userId: string, lines = [{ productId: 3, quantity: 1 }]) => {
    const res = await post("/orders", { lines }, { "x-user-id": userId });
    return (await res.json()) as { data: { id: number; total: string; lines: { unitPrice: string }[] } };
  };
  const webhook = (orderId: number, status: "paid" | "failed", paymentId = "pay_1", secret = WEBHOOK_SECRET) =>
    post("/webhooks/payment", { orderId, paymentId, status }, { "x-webhook-secret": secret });
  const credit = (id: string) => db.users.find((u) => u.id === id)!.credit;

  describe("order privacy", () => {
    it("lets the owner read their own order", async () => {
      const { data } = await placeOrder("u_alice");
      const res = await app.request(`/orders/${data.id}`, { headers: { "x-user-id": "u_alice" } });
      expect(res.status).toBe(200);
    });
    it("hides another customer's order (404, no data)", async () => {
      const { data } = await placeOrder("u_alice");
      const res = await app.request(`/orders/${data.id}`, { headers: { "x-user-id": "u_bob" } });
      expect(res.status).toBe(404);
      expect(JSON.stringify(await res.json())).not.toContain("u_alice");
    });
    it("needs a user to read an order", async () => {
      const { data } = await placeOrder("u_alice");
      expect((await app.request(`/orders/${data.id}`)).status).toBe(401);
    });
  });

  describe("quantity validation", () => {
    it.each([0, -1, 1.5, 100])("rejects quantity %s", async (quantity) => {
      const res = await post("/orders", { lines: [{ productId: 1, quantity }] }, { "x-user-id": "u_alice" });
      expect(res.status).toBe(400);
    });
  });

  describe("price lock through the API", () => {
    const dispatchedOrder = (userId: string, id: number, daysAgo: number) => {
      db.orders.push({
        id, userId, status: "dispatched",
        lines: [{ productId: 1, quantity: 1, unitPrice: "149.00" }],
        subtotal: "149.00", vat: "0.00", delivery: "4.99", total: "153.99",
        createdAt: new Date(), paymentId: "p",
        dispatchedAt: new Date(Date.now() - daysAgo * 86_400_000),
      });
    };
    it("gives the lock price within 25 days", async () => {
      dispatchedOrder("u_alice", 90, 10);
      const { data } = await placeOrder("u_alice", [{ productId: 1, quantity: 1 }]);
      expect(data.lines[0]!.unitPrice).toBe("109.00");
      expect(data.total).toBe("113.99");
    });
    it("uses the MOST RECENT dispatch even when an old one is listed first", async () => {
      dispatchedOrder("u_alice", 90, 60); // old, lock expired
      dispatchedOrder("u_alice", 91, 5);  // recent, lock active
      const { data } = await placeOrder("u_alice", [{ productId: 1, quantity: 1 }]);
      expect(data.lines[0]!.unitPrice).toBe("109.00");
    });
    it("gives the standard price after 25 days", async () => {
      dispatchedOrder("u_alice", 90, 26);
      const { data } = await placeOrder("u_alice", [{ productId: 1, quantity: 1 }]);
      expect(data.lines[0]!.unitPrice).toBe("149.00");
    });
    it("does not use another customer's dispatch", async () => {
      dispatchedOrder("u_bob", 90, 5);
      const { data } = await placeOrder("u_alice", [{ productId: 1, quantity: 1 }]);
      expect(data.lines[0]!.unitPrice).toBe("149.00");
    });
  });

  describe("payment webhook", () => {
    it("rejects a wrong secret", async () => {
      const { data } = await placeOrder("u_bob");
      expect((await webhook(data.id, "paid", "pay_1", "nope")).status).toBe(401);
      expect(db.orders[0]!.status).toBe("pending");
    });
    it("marks the order paid and rewards the referrer once", async () => {
      const { data } = await placeOrder("u_bob");
      await webhook(data.id, "paid");
      expect(db.orders[0]!.status).toBe("paid");
      expect(credit("u_alice")).toBe("5.00");
    });
    it("does not pay the referral again when the same webhook is re-sent", async () => {
      const { data } = await placeOrder("u_bob");
      await webhook(data.id, "paid");
      await webhook(data.id, "paid");
      await webhook(data.id, "paid");
      expect(credit("u_alice")).toBe("5.00");
    });
    it("only rewards the referrer for the FIRST paid order", async () => {
      const first = await placeOrder("u_bob");
      const second = await placeOrder("u_bob");
      await webhook(first.data.id, "paid", "pay_1");
      await webhook(second.data.id, "paid", "pay_2");
      expect(credit("u_alice")).toBe("5.00");
    });
    it("rewards on the first order that is actually paid after a failed attempt", async () => {
      const first = await placeOrder("u_bob");
      const second = await placeOrder("u_bob");
      await webhook(first.data.id, "failed", "pay_1");
      await webhook(second.data.id, "paid", "pay_2");
      expect(credit("u_alice")).toBe("5.00");
    });
    it("gives nothing for a failed payment or an unreferred customer", async () => {
      const bob = await placeOrder("u_bob");
      await webhook(bob.data.id, "failed");
      const alice = await placeOrder("u_alice");
      await webhook(alice.data.id, "paid");
      expect(credit("u_alice")).toBe("0.00");
      expect(db.orders[0]!.status).toBe("pending");
    });
    it("does not move a dispatched order back to paid", async () => {
      const { data } = await placeOrder("u_bob");
      db.orders[0]!.status = "dispatched";
      await webhook(data.id, "paid");
      expect(db.orders[0]!.status).toBe("dispatched");
      expect(credit("u_alice")).toBe("0.00");
    });
  });
});
