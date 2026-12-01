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

/** Everything the Worker persists. No message content. */
export interface Store {
  upsertUser(id: string, email: string, now: number): Promise<void>;
  getDomain(domain: string): Promise<DomainRow | null>;
  listDomains(userId: string): Promise<DomainRow[]>;
  putDomain(row: DomainRow): Promise<void>;
  /** Records the address and returns how many distinct addresses the user has used. */
  touchAddress(userId: string, email: string): Promise<number>;
  countAddresses(userId: string): Promise<number>;
  getSubscription(userId: string): Promise<SubscriptionRow | null>;
  putSubscription(row: SubscriptionRow): Promise<void>;
  /** Adds one send to today's count and returns the new total. */
  bumpUsage(userId: string, day: string): Promise<number>;
}

export class D1Store implements Store {
  constructor(private db: D1Database) {}

  async upsertUser(id: string, email: string, now: number) {
    await this.db
      .prepare("INSERT INTO users (id, email, created_at) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET email = ?2")
      .bind(id, email, now)
      .run();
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
  async touchAddress(userId: string, email: string) {
    await this.db.prepare("INSERT OR IGNORE INTO addresses (user_id, email) VALUES (?1, ?2)").bind(userId, email).run();
    return this.countAddresses(userId);
  }
  async countAddresses(userId: string) {
    const r = await this.db
      .prepare("SELECT COUNT(*) AS n FROM addresses WHERE user_id = ?1")
      .bind(userId)
      .first<{ n: number }>();
    return r?.n ?? 0;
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
  addresses = new Set<string>();
  subs = new Map<string, SubscriptionRow>();
  usage = new Map<string, number>();
  async upsertUser(id: string, email: string) {
    this.users.set(id, email);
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
  async touchAddress(userId: string, email: string) {
    this.addresses.add(`${userId}|${email}`);
    return this.countAddresses(userId);
  }
  async countAddresses(userId: string) {
    return [...this.addresses].filter((a) => a.startsWith(`${userId}|`)).length;
  }
  async getSubscription(userId: string) {
    return this.subs.get(userId) ?? null;
  }
  async putSubscription(row: SubscriptionRow) {
    this.subs.set(row.userId, row);
  }
  async bumpUsage(userId: string, day: string) {
    const key = `${userId}|${day}`;
    const n = (this.usage.get(key) ?? 0) + 1;
    this.usage.set(key, n);
    return n;
  }
}
