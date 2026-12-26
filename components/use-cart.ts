"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import { catalogTimerDelay, readCart, withoutStaleSalePrices, type CartItem, type CatalogEvent, type Product } from "../lib/catalog";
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
  const [events, setEvents] = useState<CatalogEvent[]>([]);
  const [serverTime, setServerTime] = useState(0);
  const [nextChangeAt, setNextChangeAt] = useState<number | null>(null);
  const [pricingFresh, setPricingFresh] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const active = useRef<{ userId: string | null; cart: CartItem[]; products: Product[]; normalizationProducts: Product[] } | null>(null);
  const freshnessDeadline = useRef<number | null>(null);
  const retry = useCallback(() => setRefresh(value => value + 1), []);
  const invalidatePricing = useCallback(() => { setPricingFresh(false); setRefresh(value => value + 1); }, []);
  const normalizationProducts = useMemo(() => {
    if (userId === undefined) return products;
    return cartStore().effectiveProducts(userId, products);
  }, [products, userId, refresh]);
  const cart = useMemo(() => readCart(JSON.stringify(storedCart), normalizationProducts), [storedCart, normalizationProducts]);
  const setCart = useCallback((value: SetStateAction<CartItem[]>) => {
    const scope = active.current;
    if (!scope) return;
    const next = readCart(JSON.stringify(typeof value === "function" ? value(scope.cart) : value), scope.normalizationProducts);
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
      const nextNormalizationProducts = cartStore().effectiveProducts(nextId, nextProducts);
      const next = cartStore().load(nextId, nextProducts);
      active.current = { userId: nextId, cart: next, products: nextProducts, normalizationProducts: nextNormalizationProducts };
      setProducts(nextProducts);
      setEvents(catalog.data.events || []);
      setServerTime(catalog.data.serverTime);
      setNextChangeAt(catalog.data.nextChangeAt);
      const delay = catalog.data.nextChangeAt === null ? null : Math.max(0, catalog.data.nextChangeAt - catalog.data.serverTime);
      freshnessDeadline.current = delay === null ? null : Date.now() + delay;
      setPricingFresh(true);
      updateCart(next);
      setUserId(nextId);
    }).catch(reason => {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "Không thể tải giỏ hàng.");
        if (freshnessDeadline.current !== null && Date.now() >= freshnessDeadline.current) setPricingFresh(false);
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (nextChangeAt === null || !serverTime) return;
    let timer = 0;
    let cancelled = false;
    const deadline = Date.now() + Math.max(0, nextChangeAt - serverTime);
    const schedule = () => {
      const remaining = deadline - Date.now();
      timer = window.setTimeout(() => {
        if (cancelled) return;
        if (deadline > Date.now()) schedule();
        else { setPricingFresh(false); retry(); }
      }, catalogTimerDelay(deadline, Date.now()));
    };
    schedule();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [nextChangeAt, serverTime, retry]);

  useEffect(() => {
    const refreshOnFocus = () => {
      if (freshnessDeadline.current !== null && Date.now() >= freshnessDeadline.current) setPricingFresh(false);
      retry();
    };
    window.addEventListener("focus", refreshOnFocus);
    window.addEventListener("storage", retry);
    window.addEventListener("forme-auth-change", retry);
    window.addEventListener("forme-cart-change", retry);
    return () => {
      window.removeEventListener("focus", refreshOnFocus);
      window.removeEventListener("storage", retry);
      window.removeEventListener("forme-auth-change", retry);
      window.removeEventListener("forme-cart-change", retry);
    };
  }, [retry]);

  const visibleProducts = useMemo(() => pricingFresh ? products : withoutStaleSalePrices(products), [products, pricingFresh]);
  return { cart, setCart, products: visibleProducts, events: pricingFresh ? events : [], serverTime, nextChangeAt, pricingFresh, loading, error, retry, invalidatePricing, userId };
}
