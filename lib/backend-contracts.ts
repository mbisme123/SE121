import type { PublicUser, parseRegistrationInput, parseManagedUserInput, parseLoginInput } from "./auth.ts";
import type { InventoryColor, InventoryItem, InventorySubmission } from "./inventory.ts";
import type { OrderInput, OrderReceipt } from "./orders.ts";
import type { HistoryScope, HistoryFilters, OrderHistoryPage, OrderHistoryDetail, OrderCustomer } from "./order-history.ts";
import type { SalesSnapshot } from "./sales-reports.ts";
import type { StockAlertPage } from "./stock-alerts.ts";

export interface StockAlertReader { list(page: number): StockAlertPage; }

export interface SalesReportReader {
  read(from: number, to: number): SalesSnapshot;
}

export interface OrderHistoryReader {
  list(scope: HistoryScope, filters: HistoryFilters): OrderHistoryPage;
  detail(scope: HistoryScope, id: string): OrderHistoryDetail | null;
  customers(): OrderCustomer[];
}

export interface OrderRepository {
  place(customerId: string, input: OrderInput): { order: OrderReceipt; replayed: boolean };
}

export type RegistrationInput = NonNullable<ReturnType<typeof parseRegistrationInput>>;
export type ManagedUserInput = NonNullable<ReturnType<typeof parseManagedUserInput>>;
export type LoginInput = NonNullable<ReturnType<typeof parseLoginInput>>;
export type CredentialUser = PublicUser & { passwordHash: string };
export type ManagedUserRecord = { fullName: string; email: string; passwordHash: string } & (
  | { role: "CUSTOMER" }
  | { role: "ADMIN"; birthDate: string; phone: string; address: string }
);
export class DuplicateEmailError extends Error {}

export interface UserRepository {
  createCustomer(input: { fullName: string; email: string; passwordHash: string }): PublicUser;
  createManaged(input: ManagedUserRecord): PublicUser;
  findCredentials(email: string): CredentialUser | undefined;
}
export interface SessionRepository {
  create(userId: string): string;
  delete(token: string | undefined): void;
  find(token: string | undefined): PublicUser | null;
}
export interface LoginAttemptRepository {
  reserve(email: string): number;
  clear(email: string): void;
}
export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
}

export type InventoryPage = { items: InventoryItem[]; total: number; page: number; totalPages: number };
export interface InventoryReader {
  list(search: string, page: number): InventoryPage;
}
export interface InventoryWriter {
  create(id: string, submission: InventorySubmission): InventoryItem;
  update(id: string, submission: InventorySubmission): InventoryItem | null;
  delete(id: string): boolean;
}
export interface InventoryColorReader {
  version(itemId: string): number | undefined;
  colors(itemId: string): InventoryColor[];
  ownedImage(itemId: string, imageId: string): Uint8Array | undefined;
}
export interface ImageReader {
  image(id: string): Uint8Array | undefined;
}
export interface CatalogReader {
  published(): InventoryItem[];
}
export interface ImageEncoder {
  encode(file: File): Promise<Uint8Array | null>;
}
