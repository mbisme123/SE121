"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { readCart, type CartItem, type Product } from "../lib/catalog";

export function useCart() {
  const [storedCart, setCart] = useState<CartItem[]>([]);
  const [ready, setReady] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const retry = useCallback(() => setRefresh((value) => value + 1), []);
  const cart = useMemo(() => readCart(JSON.stringify(storedCart), products), [storedCart, products]);

  useEffect(() => {
    setCart((current) => readCart(JSON.stringify(current), products));
  }, [products]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch("/api/catalog", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.message || "Không thể tải sản phẩm.");
        setProducts(body.data.products);
      })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Không thể tải sản phẩm."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    window.addEventListener("focus", retry);
    return () => window.removeEventListener("focus", retry);
  }, [retry]);

  useEffect(() => {
    if (ready || loading || error) return;
    try {
      setCart(readCart(localStorage.getItem("forme-cart"), products));
    } catch {
      /* Storage can be unavailable; the in-memory cart still works. */
    }
    setReady(true);
  }, [ready, loading, error, products]);

  useEffect(() => {
    if (!ready || loading || error) return;
    try {
      localStorage.setItem("forme-cart", JSON.stringify(cart));
    } catch {
      /* Keep the in-memory cart when storage is unavailable. */
    }
  }, [cart, ready, loading, error]);

  return { cart, setCart, products, loading, error, retry };
}
