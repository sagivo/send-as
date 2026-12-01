import type { Store } from "./store";

/**
 * Local, passphrase-encrypted storage for secrets (API keys, relay secrets).
 *
 * - Key: PBKDF2-SHA256 (600,000 rounds, random salt) → AES-256-GCM.
 * - At rest (chrome.storage.local) only ciphertext exists. Nothing is synced.
 * - After unlocking, the derived key is cached in chrome.storage.session
 *   (memory only, cleared when the browser closes) so the service worker can
 *   send without asking again; `lock()` wipes it.
 */
const RECORD_KEY = "vault";
const SESSION_KEY = "vaultKey";
export const PBKDF2_ROUNDS = 600_000;
export const MIN_PASSPHRASE = 8;
const AAD = new TextEncoder().encode("sendas-bridge:vault:v1");

interface VaultRecord {
  v: 1;
  salt: string;
  rounds: number;
  /** `iv.ciphertext`, base64. Plaintext is JSON `{ [senderId]: secret }`. */
  data: string;
}

type Secrets = Record<string, string>;

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function derive(passphrase: string, salt: Uint8Array<ArrayBuffer>, rounds: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: rounds, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
}

async function seal(key: CryptoKey, secrets: Secrets): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: AAD },
    key,
    new TextEncoder().encode(JSON.stringify(secrets)),
  );
  return `${b64(iv)}.${b64(new Uint8Array(data))}`;
}

async function open(key: CryptoKey, data: string): Promise<Secrets> {
  const [iv, ciphertext] = data.split(".");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(iv!), additionalData: AAD },
    key,
    unb64(ciphertext!),
  );
  return JSON.parse(new TextDecoder().decode(plain)) as Secrets;
}

export class WrongPassphraseError extends Error {
  constructor() {
    super("That passphrase is wrong.");
  }
}

export class LockedError extends Error {
  constructor() {
    super("SendAs Bridge is locked. Enter your passphrase to continue.");
  }
}

export class Vault {
  private memoryKey: CryptoKey | null = null;

  constructor(
    private local: Store,
    private session: Store | null,
    private rounds = PBKDF2_ROUNDS,
    /** How long an unlock stays valid. */
    private ttlMs = 12 * 60 * 60 * 1000,
  ) {}

  async exists(): Promise<boolean> {
    return !!(await this.local.get<VaultRecord>(RECORD_KEY));
  }

  async create(passphrase: string): Promise<void> {
    if (passphrase.length < MIN_PASSPHRASE)
      throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`);
    if (await this.exists()) throw new Error("A passphrase is already set.");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await derive(passphrase, salt, this.rounds);
    await this.local.set(RECORD_KEY, {
      v: 1,
      salt: b64(salt),
      rounds: this.rounds,
      data: await seal(key, {}),
    } satisfies VaultRecord);
    await this.cache(key);
  }

  async unlock(passphrase: string): Promise<void> {
    const record = await this.local.get<VaultRecord>(RECORD_KEY);
    if (!record) throw new Error("No passphrase is set yet.");
    const key = await derive(passphrase, unb64(record.salt), record.rounds);
    try {
      await open(key, record.data);
    } catch {
      throw new WrongPassphraseError();
    }
    await this.cache(key);
  }

  async lock(): Promise<void> {
    this.memoryKey = null;
    await this.session?.remove(SESSION_KEY);
  }

  private async cache(key: CryptoKey): Promise<void> {
    this.memoryKey = key;
    if (this.session) {
      const raw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
      await this.session.set(SESSION_KEY, { key: b64(raw), until: Date.now() + this.ttlMs });
    }
  }

  private async currentKey(): Promise<CryptoKey | null> {
    if (this.session) {
      const cached = await this.session.get<{ key: string; until: number }>(SESSION_KEY);
      if (!cached || cached.until < Date.now()) {
        this.memoryKey = null;
        return null;
      }
      if (!this.memoryKey) {
        this.memoryKey = await crypto.subtle.importKey("raw", unb64(cached.key), "AES-GCM", true, [
          "encrypt",
          "decrypt",
        ]);
      }
    }
    return this.memoryKey;
  }

  async isUnlocked(): Promise<boolean> {
    return (await this.currentKey()) !== null;
  }

  private async load(): Promise<{ key: CryptoKey; record: VaultRecord; secrets: Secrets }> {
    const key = await this.currentKey();
    const record = await this.local.get<VaultRecord>(RECORD_KEY);
    if (!key || !record) throw new LockedError();
    return { key, record, secrets: await open(key, record.data) };
  }

  async get(id: string): Promise<string | undefined> {
    return (await this.load()).secrets[id];
  }

  async set(id: string, secret: string): Promise<void> {
    const { key, record, secrets } = await this.load();
    secrets[id] = secret;
    await this.local.set(RECORD_KEY, { ...record, data: await seal(key, secrets) });
  }

  async remove(id: string): Promise<void> {
    const { key, record, secrets } = await this.load();
    delete secrets[id];
    await this.local.set(RECORD_KEY, { ...record, data: await seal(key, secrets) });
  }

  /** Re-encrypts everything under a new passphrase (requires the vault to be unlocked). */
  async changePassphrase(next: string): Promise<void> {
    if (next.length < MIN_PASSPHRASE) throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`);
    const { secrets } = await this.load();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await derive(next, salt, this.rounds);
    await this.local.set(RECORD_KEY, {
      v: 1,
      salt: b64(salt),
      rounds: this.rounds,
      data: await seal(key, secrets),
    } satisfies VaultRecord);
    await this.cache(key);
  }

  /** Forgets the passphrase and every stored secret. */
  async reset(): Promise<void> {
    await this.lock();
    await this.local.remove(RECORD_KEY);
  }
}
