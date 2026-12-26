import type { PublicUser, parseRegistrationInput, parseManagedUserInput, parseLoginInput, parseGoogleIdentityInput } from "./auth.ts";
import type { InventoryColor, InventoryItem, InventorySubmission } from "./inventory.ts";
import type { OrderInput, OrderReceipt } from "./orders.ts";
import type { HistoryScope, HistoryFilters, OrderHistoryPage, OrderHistoryDetail, OrderCustomer } from "./order-history.ts";
import type { SalesSnapshot } from "./sales-reports.ts";
import type { StockAlertPage } from "./stock-alerts.ts";
import type { PoolConnection } from "mysql2/promise";
import type { SaleEventInput, SaleEventPage, SaleEventSaveResult } from "./sale-events.ts";
import type { OrderPlacement, OrderPlacementContext } from "./payment.ts";

export interface StockAlertReader { list(page: number): Promise<StockAlertPage>; }

export interface SalesReportReader {
  read(from: number, to: number): Promise<SalesSnapshot>;
}

export interface OrderHistoryReader {
  list(scope: HistoryScope, filters: HistoryFilters): Promise<OrderHistoryPage>;
  detail(scope: HistoryScope, id: string): Promise<OrderHistoryDetail | null>;
  customers(): Promise<OrderCustomer[]>;
}

export interface OrderRepository {
  place(customerId: string, input: OrderInput, context?: OrderPlacementContext): Promise<OrderPlacement>;
}

export type RegistrationInput = NonNullable<ReturnType<typeof parseRegistrationInput>>;
export type ManagedUserInput = NonNullable<ReturnType<typeof parseManagedUserInput>>;
export type LoginInput = NonNullable<ReturnType<typeof parseLoginInput>>;
export type GoogleIdentityInput = NonNullable<ReturnType<typeof parseGoogleIdentityInput>>;
export type CredentialUser = PublicUser & { passwordHash: string; passwordLoginEnabled?: boolean };
export type ManagedUserRecord = { fullName: string; email: string; passwordHash: string } & (
  | { role: "CUSTOMER" }
  | { role: "ADMIN"; birthDate: string; phone: string; address: string }
);
export class DuplicateEmailError extends Error {}

export interface UserRepository {
  createCustomer(input: { fullName: string; email: string; passwordHash: string; passwordLoginEnabled?: boolean }): Promise<PublicUser>;
  createManaged(input: ManagedUserRecord): Promise<PublicUser>;
  findCredentials(email: string): Promise<CredentialUser | undefined>;
  findCredentialsForUpdate?(email: string): Promise<CredentialUser | undefined>;
}
export interface SessionRepository {
  create(userId: string): Promise<string>;
  delete(token: string | undefined): Promise<void>;
  find(token: string | undefined): Promise<PublicUser | null>;
}
export interface LoginAttemptRepository {
  reserve(email: string): Promise<number>;
  clear(email: string): Promise<void>;
}
export interface AuthTransaction {
  users: UserRepository;
  sessions: Pick<SessionRepository, "create" | "delete">;
  attempts: Pick<LoginAttemptRepository, "clear">;
}
export interface AuthUnitOfWork {
  run<T>(work: (repositories: AuthTransaction) => Promise<T>): Promise<T>;
}
export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
}

export type InventoryPage = { items: InventoryItem[]; total: number; page: number; totalPages: number };
export interface InventoryReader {
  list(search: string, page: number): Promise<InventoryPage>;
}
export interface InventoryWriter {
  create(id: string, submission: InventorySubmission): Promise<InventoryItem>;
  update(id: string, submission: InventorySubmission): Promise<InventoryItem | null>;
  delete(id: string): Promise<boolean>;
}
export interface InventoryColorReader {
  version(itemId: string): Promise<number | undefined>;
  colors(itemId: string): Promise<InventoryColor[]>;
  ownedImage(itemId: string, imageId: string): Promise<Uint8Array | undefined>;
}
export interface ImageReader {
  image(id: string): Promise<Uint8Array | undefined>;
}
export interface InventoryCatalogReader {
  published(connection?: PoolConnection): Promise<InventoryItem[]>;
}
export type ActiveSaleEventPrice = {
  productId: string;
  eventId: string;
  title: string;
  description: string | null;
  discountPercent: number;
  startsAt: number;
  endsAt: number;
};
export type CatalogSourceSnapshot = {
  items: InventoryItem[];
  activePrices: ActiveSaleEventPrice[];
  nextChangeAt: number | null;
};
export interface CatalogReader {
  snapshot(now: number): Promise<CatalogSourceSnapshot>;
  publicBanner(id: string, now: number): Promise<Uint8Array | undefined>;
}
export interface ImageEncoder {
  encode(file: File, options?: { maxWidth?: number; maxHeight?: number }): Promise<Uint8Array | null>;
}

export interface SaleEventRepository {
  list(page: number, now: number): Promise<SaleEventPage>;
  create(id: string, input: SaleEventInput, banner: Uint8Array, createdAt: number, now: number): Promise<SaleEventSaveResult>;
  replace(id: string, input: SaleEventInput, banner: Uint8Array | undefined, now: number): Promise<SaleEventSaveResult | null>;
  remove(id: string): Promise<boolean>;
  banner(id: string): Promise<Uint8Array | undefined>;
}
