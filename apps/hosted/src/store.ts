export interface DomainRow {
  domain: string;
  userId: string;
  resendId: string;
  status: string;
}
export interface SubscriptionRow {
  userId: string;
  customer: string | null;
  subscription: string | null;
  quantity: number;
  status: string;
}

export interface AddressRow {
  userId: string;
  email: string;
  /** Display name shown as "Name <email>". */
  name: string;
  createdAt: number;
  /**
   * Removed on a paid plan: the address keeps working until this time (ms; the end of the billing period already
   * paid for), then it is deleted. Null or absent while the address is staying.
   */
  removeAt?: number | null;
  /** Removed for good (its paid period ended, or it was never paid for): kept so the account can see it, but it can't send and isn't billed. */
  archivedAt?: number | null;
}

export interface CreditRow {
  userId: string;
  amountCents: number;
  stripeCustomer: string | null;
  stripeCoupon: string | null;
  appliedAt: number | null;
  createdAt: number;
}

/** Everything the Worker persists. No message content. */
export interface Store {
  /** Creates the account or refreshes its email. Resolves to true only when the account is new. */
  upsertUser(id: string, email: string, now: number): Promise<boolean>;
  getDomain(domain: string): Promise<DomainRow | null>;
  listDomains(userId: string): Promise<DomainRow[]>;
  putDomain(row: DomainRow): Promise<void>;
  deleteDomain(domain: string): Promise<void>;
  /** The account's send-as addresses, oldest first. */
  listAddresses(userId: string): Promise<AddressRow[]>;
  /** Adds the address, or updates its display name. */
  putAddress(row: AddressRow): Promise<void>;
  deleteAddress(userId: string, email: string): Promise<void>;
  /** Schedules the address to be removed at `removeAt` (ms), or keeps it again with null. */
  setAddressRemoval(userId: string, email: string, removeAt: number | null): Promise<void>;
  /** Moves the address to the archive at `archivedAt` (ms); it stops counting as an address. Adding it again un-archives it. */
  archiveAddress(userId: string, email: string, archivedAt: number): Promise<void>;
  getSubscription(userId: string): Promise<SubscriptionRow | null>;
  putSubscription(row: SubscriptionRow): Promise<void>;
  getCredit(userId: string): Promise<CreditRow | null>;
  putCredit(row: CreditRow): Promise<void>;
  /** Adds one send to today's count and returns the new total. */
  bumpUsage(userId: string, day: string): Promise<number>;
}

export class D1Store implements Store {
  constructor(private db: D1Database) {}

  async upsertUser(id: string, email: string, now: number) {
    const inserted = await this.db
      .prepare("INSERT OR IGNORE INTO users (id, email, created_at) VALUES (?1, ?2, ?3)")
      .bind(id, email, now)
      .run();
    if (inserted.meta.changes > 0) return true;
    await this.db.prepare("UPDATE users SET email = ?2 WHERE id = ?1").bind(id, email).run();
    return false;
  }
  async getDomain(domain: string) {
    const r = await this.db
      .prepare("SELECT domain, user_id, resend_id, status FROM domains WHERE domain = ?1")
      .bind(domain)
      .first<{ domain: string; user_id: string; resend_id: string; status: string }>();
    return r ? { domain: r.domain, userId: r.user_id, resendId: r.resend_id, status: r.status } : null;
  }
  async listDomains(userId: string) {
    const { results } = await this.db
      .prepare("SELECT domain, user_id, resend_id, status FROM domains WHERE user_id = ?1 ORDER BY domain")
      .bind(userId)
      .all<{ domain: string; user_id: string; resend_id: string; status: string }>();
    return results.map((r) => ({ domain: r.domain, userId: r.user_id, resendId: r.resend_id, status: r.status }));
  }
  async putDomain(row: DomainRow) {
    await this.db
      .prepare(
        "INSERT INTO domains (domain, user_id, resend_id, status) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(domain) DO UPDATE SET status = ?4",
      )
      .bind(row.domain, row.userId, row.resendId, row.status)
      .run();
  }
  async deleteDomain(domain: string) {
    await this.db.prepare("DELETE FROM domains WHERE domain = ?1").bind(domain).run();
  }
  async listAddresses(userId: string) {
    const { results } = await this.db
      .prepare(
        "SELECT user_id, email, name, created_at, remove_at, archived_at FROM addresses WHERE user_id = ?1 ORDER BY created_at, email",
      )
      .bind(userId)
      .all<{
        user_id: string;
        email: string;
        name: string;
        created_at: number;
        remove_at: number | null;
        archived_at: number | null;
      }>();
    return results.map((r) => ({
      userId: r.user_id,
      email: r.email,
      name: r.name,
      createdAt: r.created_at,
      removeAt: r.remove_at ?? null,
      archivedAt: r.archived_at ?? null,
    }));
  }
  async putAddress(row: AddressRow) {
    await this.db
      .prepare(
        "INSERT INTO addresses (user_id, email, name, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(user_id, email) DO UPDATE SET name = ?3, archived_at = NULL",
      )
      .bind(row.userId, row.email, row.name, row.createdAt)
      .run();
  }
  async deleteAddress(userId: string, email: string) {
    await this.db.prepare("DELETE FROM addresses WHERE user_id = ?1 AND email = ?2").bind(userId, email).run();
  }
  async setAddressRemoval(userId: string, email: string, removeAt: number | null) {
    await this.db
      .prepare("UPDATE addresses SET remove_at = ?3 WHERE user_id = ?1 AND email = ?2")
      .bind(userId, email, removeAt)
      .run();
  }
  async archiveAddress(userId: string, email: string, archivedAt: number) {
    await this.db
      .prepare("UPDATE addresses SET archived_at = ?3, remove_at = NULL WHERE user_id = ?1 AND email = ?2")
      .bind(userId, email, archivedAt)
      .run();
  }
  async getSubscription(userId: string) {
    const r = await this.db
      .prepare("SELECT user_id, customer, subscription, quantity, status FROM subscriptions WHERE user_id = ?1")
      .bind(userId)
      .first<{
        user_id: string;
        customer: string | null;
        subscription: string | null;
        quantity: number;
        status: string;
      }>();
    return r
      ? {
          userId: r.user_id,
          customer: r.customer,
          subscription: r.subscription,
          quantity: r.quantity,
          status: r.status,
        }
      : null;
  }
  async putSubscription(row: SubscriptionRow) {
    await this.db
      .prepare(
        "INSERT INTO subscriptions (user_id, customer, subscription, quantity, status) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(user_id) DO UPDATE SET customer = ?2, subscription = ?3, quantity = ?4, status = ?5",
      )
      .bind(row.userId, row.customer, row.subscription, row.quantity, row.status)
      .run();
  }
  async getCredit(userId: string) {
    const r = await this.db
      .prepare(
        "SELECT user_id, amount_cents, stripe_customer, stripe_coupon, applied_at, created_at FROM credits WHERE user_id = ?1",
      )
      .bind(userId)
      .first<{
        user_id: string;
        amount_cents: number;
        stripe_customer: string | null;
        stripe_coupon: string | null;
        applied_at: number | null;
        created_at: number;
      }>();
    return r
      ? {
          userId: r.user_id,
          amountCents: r.amount_cents,
          stripeCustomer: r.stripe_customer,
          stripeCoupon: r.stripe_coupon,
          appliedAt: r.applied_at,
          createdAt: r.created_at,
        }
      : null;
  }
  async putCredit(row: CreditRow) {
    await this.db
      .prepare(
        "INSERT INTO credits (user_id, amount_cents, stripe_customer, stripe_coupon, applied_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(user_id) DO UPDATE SET amount_cents = ?2, stripe_customer = ?3, stripe_coupon = ?4, applied_at = ?5",
      )
      .bind(row.userId, row.amountCents, row.stripeCustomer, row.stripeCoupon, row.appliedAt, row.createdAt)
      .run();
  }
  async bumpUsage(userId: string, day: string) {
    const r = await this.db
      .prepare(
        "INSERT INTO usage (user_id, day, sends) VALUES (?1, ?2, 1) ON CONFLICT(user_id, day) DO UPDATE SET sends = sends + 1 RETURNING sends",
      )
      .bind(userId, day)
      .first<{ sends: number }>();
    return r?.sends ?? 1;
  }
}

/** In-memory store for tests. */
export class MemoryStore implements Store {
  users = new Map<string, string>();
  domains = new Map<string, DomainRow>();
  addresses = new Map<string, AddressRow>();
  subs = new Map<string, SubscriptionRow>();
  credits = new Map<string, CreditRow>();
  usage = new Map<string, number>();
  async upsertUser(id: string, email: string) {
    const created = !this.users.has(id);
    this.users.set(id, email);
    return created;
  }
  async getDomain(domain: string) {
    return this.domains.get(domain) ?? null;
  }
  async listDomains(userId: string) {
    return [...this.domains.values()].filter((d) => d.userId === userId);
  }
  async putDomain(row: DomainRow) {
    this.domains.set(row.domain, row);
  }
  async deleteDomain(domain: string) {
    this.domains.delete(domain);
  }
  async listAddresses(userId: string) {
    return [...this.addresses.values()].filter((a) => a.userId === userId);
  }
  async putAddress(row: AddressRow) {
    const key = `${row.userId}|${row.email}`;
    const existing = this.addresses.get(key);
    this.addresses.set(key, existing ? { ...existing, name: row.name, archivedAt: null } : row);
  }
  async deleteAddress(userId: string, email: string) {
    this.addresses.delete(`${userId}|${email}`);
  }
  async setAddressRemoval(userId: string, email: string, removeAt: number | null) {
    const key = `${userId}|${email}`;
    const existing = this.addresses.get(key);
    if (existing) this.addresses.set(key, { ...existing, removeAt });
  }
  async archiveAddress(userId: string, email: string, archivedAt: number) {
    const key = `${userId}|${email}`;
    const existing = this.addresses.get(key);
    if (existing) this.addresses.set(key, { ...existing, removeAt: null, archivedAt });
  }
  async getSubscription(userId: string) {
    return this.subs.get(userId) ?? null;
  }
  async putSubscription(row: SubscriptionRow) {
    this.subs.set(row.userId, row);
  }
  async getCredit(userId: string) {
    return this.credits.get(userId) ?? null;
  }
  async putCredit(row: CreditRow) {
    this.credits.set(row.userId, row);
  }
  async bumpUsage(userId: string, day: string) {
    const key = `${userId}|${day}`;
    const n = (this.usage.get(key) ?? 0) + 1;
    this.usage.set(key, n);
    return n;
  }
}
