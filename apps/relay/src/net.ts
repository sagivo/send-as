/**
 * Outbound TCP for SMTP and IMAP. Workers open sockets with `cloudflare:sockets`
 * (ports 465/587/2525 work; port 25 is blocked by Cloudflare). The import is
 * lazy and the connector is swappable so unit tests never need the runtime.
 */
export interface SocketLike {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  opened?: Promise<unknown>;
  startTls?(): SocketLike;
  close(): Promise<void> | void;
}

export interface ConnectTarget {
  hostname: string;
  port: number;
  /** `on`: TLS from the first byte (465/993). `starttls`: plain first, upgrade later. */
  tls: "on" | "starttls";
}

export type ConnectFn = (target: ConnectTarget) => Promise<SocketLike>;

const workersConnect: ConnectFn = async ({ hostname, port, tls }) => {
  const { connect } = await import("cloudflare:sockets");
  return connect({ hostname, port }, { secureTransport: tls === "on" ? "on" : "starttls", allowHalfOpen: false });
};

let connector: ConnectFn = workersConnect;

export function getConnector(): ConnectFn {
  return connector;
}

/** Test hook: replace the TCP connector (pass nothing to restore the default). */
export function setConnector(next?: ConnectFn): void {
  connector = next ?? workersConnect;
}

export type MailStage = "connect" | "tls" | "auth" | "send" | "copy";

/** A mail-protocol failure with a user-presentable message and the stage it happened in. */
export class MailError extends Error {
  constructor(
    public stage: MailStage,
    message: string,
    /** Retrying the same message will not help (e.g. bad password, rejected recipient). */
    public permanent = true,
    public code?: number,
  ) {
    super(message);
    this.name = "MailError";
  }
}

/** Line-oriented reader/writer over a socket, with a timeout on every read. */
export class Channel {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  private buffer = "";
  private decoder = new TextDecoder();
  private encoder = new TextEncoder();

  constructor(
    public socket: SocketLike,
    private timeoutMs: number,
    private stage: MailStage = "connect",
  ) {
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
  }

  setStage(stage: MailStage) {
    this.stage = stage;
  }

  private async timed<T>(promise: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new MailError(this.stage, "The server took too long to respond.", false)),
        this.timeoutMs,
      );
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  async opened(): Promise<void> {
    if (!this.socket.opened) return;
    try {
      await this.timed(this.socket.opened);
    } catch (error) {
      if (error instanceof MailError) throw error;
      throw new MailError("connect", "Couldn't connect to the server. Check the host name and port.", false);
    }
  }

  /** Next line without its line ending. */
  async readLine(): Promise<string> {
    for (;;) {
      const newline = this.buffer.indexOf("\n");
      if (newline >= 0) {
        const line = this.buffer.slice(0, newline).replace(/\r$/, "");
        this.buffer = this.buffer.slice(newline + 1);
        return line;
      }
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await this.timed(this.reader.read());
      } catch (error) {
        if (error instanceof MailError) throw error;
        throw new MailError(this.stage, "The connection was closed unexpectedly.", false);
      }
      if (result.done) throw new MailError(this.stage, "The server closed the connection unexpectedly.", false);
      this.buffer += this.decoder.decode(result.value, { stream: true });
    }
  }

  async write(data: string | Uint8Array): Promise<void> {
    try {
      await this.timed(this.writer.write(typeof data === "string" ? this.encoder.encode(data) : data));
    } catch (error) {
      if (error instanceof MailError) throw error;
      throw new MailError(this.stage, "The connection was closed unexpectedly.", false);
    }
  }

  /** Switch the same connection to TLS (after STARTTLS was accepted). */
  upgradeToTls(): void {
    if (!this.socket.startTls) throw new MailError("tls", "TLS upgrade isn't supported here.");
    this.reader.releaseLock();
    this.writer.releaseLock();
    this.socket = this.socket.startTls();
    this.reader = this.socket.readable.getReader();
    this.writer = this.socket.writable.getWriter();
    this.buffer = "";
  }

  async close(): Promise<void> {
    try {
      this.reader.releaseLock();
      this.writer.releaseLock();
      await this.socket.close();
    } catch {
      // already closed
    }
  }
}
