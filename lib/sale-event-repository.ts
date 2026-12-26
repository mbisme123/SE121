import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getPool, withTransaction } from "./database.ts";
import type { ActiveSaleEventPrice, CatalogReader, CatalogSourceSnapshot, SaleEventRepository } from "./backend-contracts.ts";
import { catalogReader as inventoryCatalogReader } from "./inventory-repository.ts";
import {
  calculateSalePrice,
  pickWinningSalePrices,
  SaleEventProductNotFoundError,
  saleEventStatus,
  type AdminSaleEvent,
  type AdminSaleEventProduct,
  type SaleEventInput,
  type SaleEventOverlapWarning,
} from "./sale-events.ts";

type Database = Pool | PoolConnection;
type EventRow = RowDataPacket & {
  id: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  enabled: number;
  createdAt: string;
};
type ProductRow = RowDataPacket & {
  productId: string;
  discountPercent: number;
  productName: string;
  basePrice: string;
};
type ActivePriceRow = RowDataPacket & {
  productId: string;
  eventId: string;
  title: string;
  description: string | null;
  discountPercent: number;
  startsAt: string;
  endsAt: string;
};

function safeInteger(value: string): number {
  const integer = Number(value);
  if (!Number.isSafeInteger(integer)) throw new RangeError("Sale event database integer is unsafe");
  return integer;
}

async function productsFor(db: Database, id: string): Promise<AdminSaleEventProduct[]> {
  const [rows] = await db.execute<ProductRow[]>(`SELECT p.product_id AS productId, p.discount_percent AS discountPercent,
    i.name AS productName, i.price AS basePrice FROM sale_event_products p
    JOIN inventory i ON i.id = p.product_id WHERE p.event_id = ? ORDER BY p.product_id`, [id]);
  return rows.map(row => ({
    productId: row.productId,
    discountPercent: row.discountPercent,
    productName: row.productName,
    basePrice: safeInteger(row.basePrice),
  }));
}

async function mapEvent(db: Database, row: EventRow, now: number): Promise<AdminSaleEvent> {
  const startsAt = safeInteger(row.startsAt);
  const endsAt = safeInteger(row.endsAt);
  const enabled = Boolean(row.enabled);
  return {
    id: row.id,
    bannerUrl: `/api/admin/events/${encodeURIComponent(row.id)}/banner`,
    title: row.title,
    description: row.description,
    startsAt,
    endsAt,
    enabled,
    createdAt: safeInteger(row.createdAt),
    status: saleEventStatus({ startsAt, endsAt, enabled }, now),
    products: await productsFor(db, row.id),
  };
}

async function readEvent(db: Database, id: string, now: number): Promise<AdminSaleEvent | null> {
  const [rows] = await db.execute<EventRow[]>(`SELECT id, title, description, starts_at AS startsAt, ends_at AS endsAt,
    enabled, created_at AS createdAt FROM sale_events WHERE id = ?`, [id]);
  return rows[0] ? mapEvent(db, rows[0], now) : null;
}

async function lockProducts(db: PoolConnection, input: SaleEventInput): Promise<string[]> {
  const missing: string[] = [];
  const productIds = input.products.map(product => product.productId).sort();
  for (const productId of productIds) {
    const [rows] = await db.execute<RowDataPacket[]>("SELECT id FROM inventory WHERE id = ? FOR UPDATE", [productId]);
    if (!rows[0]) missing.push(productId);
  }
  if (missing.length) throw new SaleEventProductNotFoundError(missing);
  return productIds;
}

type OverlapRow = RowDataPacket & {
  productId: string;
  productName: string;
  eventId: string;
  title: string;
  discountPercent: number;
  startsAt: string;
  endsAt: string;
};

async function findOverlaps(db: PoolConnection, eventId: string, input: SaleEventInput, productIds: string[]): Promise<SaleEventOverlapWarning[]> {
  if (!input.enabled || productIds.length === 0) return [];
  const placeholders = productIds.map(() => "?").join(", ");
  const [rows] = await db.execute<OverlapRow[]>(`SELECT p.product_id AS productId, i.name AS productName,
    e.id AS eventId, e.title, p.discount_percent AS discountPercent, e.starts_at AS startsAt, e.ends_at AS endsAt
    FROM sale_events e
    JOIN sale_event_products p ON p.event_id = e.id
    JOIN inventory i ON i.id = p.product_id
    WHERE p.product_id IN (${placeholders}) AND e.id <> ? AND e.enabled = 1
      AND e.starts_at < ? AND ? < e.ends_at
    ORDER BY p.product_id ASC, p.discount_percent DESC, e.starts_at DESC, e.id DESC`,
    [...productIds, eventId, input.endsAt, input.startsAt]);
  const grouped = new Map<string, SaleEventOverlapWarning>();
  for (const row of rows) {
    let warning = grouped.get(row.productId);
    if (!warning) {
      warning = { productId: row.productId, productName: row.productName, events: [] };
      grouped.set(row.productId, warning);
    }
    warning.events.push({
      eventId: row.eventId,
      title: row.title,
      discountPercent: row.discountPercent,
      startsAt: safeInteger(row.startsAt),
      endsAt: safeInteger(row.endsAt),
    });
  }
  return [...grouped.values()];
}

async function replaceProducts(db: PoolConnection, eventId: string, input: SaleEventInput) {
  await db.execute("DELETE FROM sale_event_products WHERE event_id = ?", [eventId]);
  for (const product of input.products) {
    await db.execute("INSERT INTO sale_event_products (event_id, product_id, discount_percent) VALUES (?, ?, ?)", [eventId, product.productId, product.discountPercent]);
  }
}

async function readCatalogSnapshot(db: PoolConnection, now: number): Promise<CatalogSourceSnapshot> {
  const items = await inventoryCatalogReader.published(db);
  const [rows] = await db.execute<ActivePriceRow[]>(`SELECT p.product_id AS productId, e.id AS eventId, e.title,
    e.description, p.discount_percent AS discountPercent, e.starts_at AS startsAt, e.ends_at AS endsAt
    FROM sale_events e JOIN sale_event_products p ON p.event_id = e.id
    WHERE e.enabled = 1 AND e.starts_at <= ? AND ? < e.ends_at
    ORDER BY e.starts_at DESC, e.id DESC, p.product_id`, [now, now]);
  const activePrices: ActiveSaleEventPrice[] = rows.map(row => ({
    productId: row.productId,
    eventId: row.eventId,
    title: row.title,
    description: row.description,
    discountPercent: row.discountPercent,
    startsAt: safeInteger(row.startsAt),
    endsAt: safeInteger(row.endsAt),
  }));
  const [boundaries] = await db.execute<(RowDataPacket & { nextChangeAt: string | null })[]>(`SELECT MIN(change_at) AS nextChangeAt FROM (
    SELECT starts_at AS change_at FROM sale_events WHERE enabled = 1 AND starts_at > ?
    UNION ALL
    SELECT ends_at AS change_at FROM sale_events WHERE enabled = 1 AND ends_at > ?
  ) event_boundaries`, [now, now]);
  return { items, activePrices, nextChangeAt: boundaries[0].nextChangeAt === null ? null : safeInteger(boundaries[0].nextChangeAt) };
}

export const saleEventCatalogReader: CatalogReader = {
  snapshot(now) {
    return withTransaction(db => readCatalogSnapshot(db, now));
  },
  publicBanner(id, now) {
    return withTransaction(async db => {
      const snapshot = await readCatalogSnapshot(db, now);
      const winners = pickWinningSalePrices(snapshot.activePrices);
      const prices = new Map(snapshot.items.map(item => [item.id, item.price]));
      let isPublic = false;
      for (const [productId, winner] of winners) {
        if (winner.eventId !== id) continue;
        const basePrice = prices.get(productId);
        if (basePrice !== undefined && calculateSalePrice(basePrice, winner.discountPercent) < basePrice) {
          isPublic = true;
          break;
        }
      }
      if (!isPublic) return undefined;
      const [rows] = await db.execute<(RowDataPacket & { banner: Buffer })[]>("SELECT banner FROM sale_events WHERE id = ?", [id]);
      return rows[0]?.banner;
    });
  },
};

export const saleEventRepository: SaleEventRepository = {
  async list(page, now) {
    const db = getPool();
    const [counts] = await db.execute<(RowDataPacket & { total: string })[]>("SELECT COUNT(*) AS total FROM sale_events");
    const total = safeInteger(counts[0].total);
    const [rows] = await db.query<EventRow[]>(`SELECT id, title, description, starts_at AS startsAt, ends_at AS endsAt,
      enabled, created_at AS createdAt FROM sale_events ORDER BY created_at DESC, id DESC LIMIT 20 OFFSET ?`, [(page - 1) * 20]);
    return {
      events: await Promise.all(rows.map(row => mapEvent(db, row, now))),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / 20)),
      serverTime: now,
    };
  },
  create(id, input, banner, createdAt, now) {
    return withTransaction(async db => {
      const productIds = await lockProducts(db, input);
      const warnings = await findOverlaps(db, id, input, productIds);
      await db.execute(`INSERT INTO sale_events (id,title,description,starts_at,ends_at,enabled,banner,created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [id, input.title, input.description, input.startsAt, input.endsAt, input.enabled, Buffer.from(banner), createdAt]);
      await replaceProducts(db, id, input);
      return { event: (await readEvent(db, id, now))!, warnings };
    });
  },
  replace(id, input, banner, now) {
    return withTransaction(async db => {
      const productIds = await lockProducts(db, input);
      const [existing] = await db.execute<RowDataPacket[]>("SELECT id FROM sale_events WHERE id = ? FOR UPDATE", [id]);
      if (!existing[0]) return null;
      const warnings = await findOverlaps(db, id, input, productIds);
      if (banner === undefined) {
        await db.execute(`UPDATE sale_events SET title=?,description=?,starts_at=?,ends_at=?,enabled=? WHERE id=?`,
          [input.title, input.description, input.startsAt, input.endsAt, input.enabled, id]);
      } else {
        await db.execute(`UPDATE sale_events SET title=?,description=?,starts_at=?,ends_at=?,enabled=?,banner=? WHERE id=?`,
          [input.title, input.description, input.startsAt, input.endsAt, input.enabled, Buffer.from(banner), id]);
      }
      await replaceProducts(db, id, input);
      const event = await readEvent(db, id, now);
      return event ? { event, warnings } : null;
    });
  },
  async remove(id) {
    const [result] = await getPool().execute<ResultSetHeader>("DELETE FROM sale_events WHERE id = ?", [id]);
    return result.affectedRows === 1;
  },
  async banner(id) {
    const [rows] = await getPool().execute<(RowDataPacket & { banner: Buffer })[]>("SELECT banner FROM sale_events WHERE id = ?", [id]);
    return rows[0]?.banner;
  },
};
