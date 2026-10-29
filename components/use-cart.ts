"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import { readCart, type CartItem, type Product } from "../lib/catalog";
import { createCartStore } from "../lib/cart-recovery";

let store: ReturnType<typeof createCartStore> | undefined;
function cartStore() {
  return store ??= createCartStore({
    getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: key => window.localStorage.removeItem(key),
  });
}

export function useCart() {
  const [storedCart, updateCart] = useState<CartItem[]>([]);
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const active = useRef<{ userId: string | null; cart: CartItem[]; products: Product[] } | null>(null);
  const retry = useCallback(() => setRefresh(value => value + 1), []);
  const cart = useMemo(() => readCart(JSON.stringify(storedCart), products), [storedCart, products]);
  const setCart = useCallback((value: SetStateAction<CartItem[]>) => {
    const scope = active.current;
    if (!scope) return;
    const next = readCart(JSON.stringify(typeof value === "function" ? value(scope.cart) : value), scope.products);
    scope.cart = next;
    cartStore().write(scope.userId, next);
    updateCart(next);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      fetch("/api/catalog", { signal: controller.signal, cache: "no-store" }),
      fetch("/api/auth/session", { signal: controller.signal, cache: "no-store" }),
    ]).then(async ([catalogResponse, sessionResponse]) => {
      const [catalog, session] = await Promise.all([catalogResponse.json(), sessionResponse.json()]);
      if (!catalogResponse.ok || !sessionResponse.ok) throw new Error(catalog.error?.message || "Không thể tải giỏ hàng.");
      if (controller.signal.aborted) return;
      const nextId = typeof session.data?.user?.id === "string" ? session.data.user.id : null;
      const nextProducts: Product[] = catalog.data.products;
      const next = cartStore().load(nextId, nextProducts);
      active.current = { userId: nextId, cart: next, products: nextProducts };
      setProducts(nextProducts);
      updateCart(next);
      setUserId(nextId);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Không thể tải giỏ hàng.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    window.addEventListener("focus", retry);
    window.addEventListener("storage", retry);
    window.addEventListener("forme-auth-change", retry);
    return () => {
      window.removeEventListener("focus", retry);
      window.removeEventListener("storage", retry);
      window.removeEventListener("forme-auth-change", retry);
    };
  }, [retry]);

  return { cart, setCart, products, loading, error, retry, userId };
}
