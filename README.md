# fylde-mini

A small online pharmacy API, completed as a take-home task. It lists products, takes orders, handles payment webhooks and works out pharmacy dispatch dates.

It is written in TypeScript with [Hono](https://hono.dev) and Zod. Data lives in memory (`src/db.ts`) as a stand-in for Postgres, so there is nothing to set up.

| Path | Contents |
| --- | --- |
| `src/app.ts` | API routes: `GET /products`, `POST /orders`, `GET /orders/:id`, `POST /webhooks/payment` |
| `src/lib/pricing.ts` | 25-day price lock and order totals |
| `src/lib/dispatch.ts` | Next dispatch date, in UK time |
| `test/` | Vitest tests for each of the above |

## Running the tests

```sh
pnpm install   # or: npm install
npm test
```

`npm run check-types` runs the type checker, and `npm run dev` starts the API on http://localhost:3002.

## Bugs fixed

**Pricing**

- The price lock used the first matching single-pen dispatch, not the most recent one.
- The price lock ran for up to 26 days because it rounded down to whole days. It now ends exactly 25 days (25 × 24 hours) after dispatch.
- VAT was calculated as if prices excluded it. Prices include VAT, so `vat` is now the amount contained in the subtotal.
- The order total was built by joining strings rather than adding numbers. Totals are now calculated in whole pence, which also avoids floating-point errors.

**API**

- Any logged-in user could read anyone's order. Other customers' orders now return the same 404 as a missing order.
- A repeated "paid" webhook credited the referrer again. Repeats now have no effect.
- Referrers were rewarded for every paid order, not just the friend's first.
- A "paid" webhook could move a dispatched order back to paid.
- Order quantities could be zero, negative or fractional. They must now be whole numbers from 1 to 99.

I also implemented `nextDispatchDate`, which was a stub. It covers the midday cutoff, weekends, closures and GMT/BST changes, with no new dependencies.

## What I would do next

- **Move to Postgres.** Mark the order paid and credit the referrer in one transaction, with a unique constraint on `paymentId`, so webhooks arriving at the same time cannot both pay out.
- **Replace the mock security.** Use real sessions instead of the `x-user-id` header, and verify a signature on each webhook instead of comparing a hard-coded secret.
- **Use `nextDispatchDate` in the API.** Nothing calls it yet. It needs an approval step that records the time, and a maintained list of closure dates.
- **Handle failed payments.** A "failed" webhook is accepted but not recorded, so the order just stays pending.
- **Check the price-lock rules with the business.** For example, whether the lock price should apply to several pens in one order, and whether an unpaid order should keep it after the 25 days end.
- **Add CI** to run the tests and type checker on every push.
