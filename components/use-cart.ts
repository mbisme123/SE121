"use client";

import { useEffect, useState } from "react";
import { readCart, type CartItem } from "../lib/catalog";

export function useCart() {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      setCart(readCart(localStorage.getItem("forme-cart")));
    } catch {
      /* Storage can be unavailable; the in-memory cart still works. */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem("forme-cart", JSON.stringify(cart));
    } catch {
      /* Keep the in-memory cart when storage is unavailable. */
    }
  }, [cart, ready]);

  return { cart, setCart };
}
