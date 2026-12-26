"use client";

import { useEffect, useState } from "react";
import type { InventoryPage } from "../../../lib/backend-contracts";

export function useInventoryList() {
  const [result, setResult] = useState<InventoryPage>({ items: [], page: 1, total: 0, totalPages: 1 });
  const [search, setSearch] = useState("");
  const [draftSearch, setDraftSearch] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");

    async function load() {
      try {
        const query = new URLSearchParams({ q: search, page: String(page) });
        const response = await fetch(`/api/admin/inventory?${query}`, { signal: controller.signal });
        const body = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(body.error?.message || "Không thể tải kho hàng.");

        const data: InventoryPage = body.data;
        if (page > data.totalPages) {
          setPage(data.totalPages);
          return;
        }
        setResult(data);
        setLoading(false);
      } catch (reason) {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : "Không thể tải kho hàng.");
        setLoading(false);
      }
    }

    void load();
    return () => controller.abort();
  }, [search, page, revision]);

  function applySearch() {
    setSearch(draftSearch.trim());
    setPage(1);
  }

  function resetSearch() {
    setDraftSearch("");
    setSearch("");
    setPage(1);
  }

  function reload() {
    setRevision(value => value + 1);
  }

  return {
    items: result.items, total: result.total, totalPages: result.totalPages,
    draftSearch, setDraftSearch, search, page, setPage, loading, error,
    applySearch, resetSearch, reload,
  };
}
