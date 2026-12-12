"use client";

import { useCallback, useMemo, useState } from "react";
import { diffCart, priceCart, setCartQty, settleCart, type CartQty, type CartSeen, type PricedThing } from "./cart";

/**
 * A cart over the latest `things` (re-derived from every new OpsState). `changes` is non-empty when
 * a price or availability moved under the cart: show the notice, block the pay step, and call
 * `acceptChanges` when the operator confirms the new total.
 */
export function usePricedCart(things: PricedThing[]) {
  const [cart, setCart] = useState<{ qty: CartQty; seen: CartSeen }>({ qty: {}, seen: {} });
  const changes = useMemo(() => diffCart(cart.seen, cart.qty, things), [cart, things]);
  const priced = useMemo(() => priceCart(cart.qty, things), [cart.qty, things]);
  /** Quantities as they stand against today's stock (what is shown and sent). */
  const qty = useMemo(() => settleCart(cart.qty, things).qty, [cart.qty, things]);

  const set = useCallback((thing: PricedThing, n: number) => setCart((c) => setCartQty(c, thing, n)), []);
  const add = useCallback((thing: PricedThing, by = 1) => setCart((c) => setCartQty(c, thing, Math.min(c.qty[thing.id] ?? 0, thing.max) + by)), []);
  const acceptChanges = useCallback(() => setCart((c) => settleCart(c.qty, things)), [things]);
  const clear = useCallback(() => setCart({ qty: {}, seen: {} }), []);

  return { qty, changes, lines: priced.lines, total: priced.total, count: priced.count, set, add, acceptChanges, clear, isEmpty: priced.count === 0 };
}
