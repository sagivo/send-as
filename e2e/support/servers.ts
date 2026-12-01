/**
 * Local stand-ins for everything the extension talks to:
 *  - MockProviders: an HTTPS server that answers as api.resend.com / api.postmarkapp.com /
 *    api.sendgrid.com / api.mailgun.net / cloudflare-dns.com (Chromium maps those hosts to it).
 *  - SmtpSink: a real SMTP server (STARTTLS + AUTH) that records what it receives.
 *  - RelayServer: the REAL relay handler (apps/relay) served over HTTP, speaking real SMTP to the sink
 *    through Node sockets (the Worker's cloudflare:sockets are swapped for net/tls).
 */
import { createServer as createHttpServer, type IncomingMessage, type Server } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import net from "node:net";
import tls from "node:tls";
import { simpleParser, type ParsedMail } from "mailparser";
import selfsigned from "selfsigned";
import { SMTPServer } from "smtp-server";
import { handle } from "../../apps/relay/src/index";
import { setConnector, type ConnectFn, type SocketLike } from "../../apps/relay/src/net";

export const PROVIDER_PORT = 8443;
export const RELAY_PORT = 8789;
export const SMTP_PORT = 2525;
export const SMTP_USER = "smtpuser";
export const SMTP_PASS = "smtppass";
export const RELAY_SECRET = "e2e-relay-secret-e2e-relay-secret";
export const PROVIDER_HOSTS = [
  "api.resend.com",
  "api.postmarkapp.com",
  "api.sendgrid.com",
  "api.mailgun.net",
  "cloudflare-dns.com",
];
/** Chromium flag value mapping every provider host to the mock server. */
export const hostRules = PROVIDER_HOSTS.map((host) => `MAP ${host} 127.0.0.1:${PROVIDER_PORT}`).join(",");

const pems = selfsigned.generate([{ name: "commonName", value: "localhost" }], {
  days: 2,
  keySize: 2048,
  algorithm: "sha256",
});

async function body(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export interface Received {
  host: string;
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  json?: any;
}

/** DNS records answered by the fake DNS-over-HTTPS endpoint. */
export const zone: Record<string, string[]> = {
  "TXT:biz.test": ["v=spf1 include:amazonses.com ~all"],
  "TXT:amazonses.com": ["v=spf1 ip4:199.255.192.0/22 -all"],
  "TXT:resend._domainkey.biz.test": ["v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GN"],
  "TXT:_dmarc.biz.test": ["v=DMARC1; p=quarantine; rua=mailto:dmarc@biz.test"],
};

export class MockProviders {
  received: Received[] = [];
  private server = createHttpsServer({ key: pems.private, cert: pems.cert }, async (req, res) => {
    const raw = await body(req);
    const host = (req.headers.host ?? "").split(":")[0]!;
    const url = new URL(req.url ?? "/", `https://${host}`);
    const text = raw.toString("utf8");
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    this.received.push({ host, method: req.method ?? "GET", path: url.pathname, headers: req.headers, text, json });
    const reply = (status: number, payload: unknown = {}) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    };
    const auth = String(req.headers.authorization ?? req.headers["x-postmark-server-token"] ?? "");
    if (auth.includes("BADKEY"))
      return host === "api.resend.com"
        ? reply(403, { name: "invalid_api_key", message: "API key is invalid" })
        : reply(401, { message: "Unauthorized" });

    if (host === "cloudflare-dns.com") {
      const answers = (zone[`${url.searchParams.get("type")}:${url.searchParams.get("name")}`] ?? []).map((data) => ({
        type: url.searchParams.get("type") === "TXT" ? 16 : 1,
        data: `"${data}"`,
      }));
      return reply(200, { Status: 0, Answer: answers });
    }
    if (host === "api.resend.com")
      return req.method === "GET" ? reply(200, { data: [] }) : reply(200, { id: "re_mock" });
    if (host === "api.postmarkapp.com")
      return req.method === "GET" ? reply(200, { Name: "mock" }) : reply(200, { MessageID: "pm_mock", ErrorCode: 0 });
    if (host === "api.sendgrid.com")
      return req.method === "GET" ? reply(200, { scopes: ["mail.send"] }) : (res.writeHead(202), res.end());
    if (host === "api.mailgun.net")
      return req.method === "GET"
        ? reply(200, { domain: { name: "mg.biz.test" } })
        : reply(200, { id: "<mg_mock>", message: "Queued" });
    reply(404, { message: "unknown host" });
  });

  start() {
    return new Promise<void>((resolve) => this.server.listen(PROVIDER_PORT, "127.0.0.1", resolve));
  }
  stop() {
    return new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
  /** Requests that sent a message (not credential checks). */
  sends(host: string) {
    return this.received.filter((r) => r.host === host && r.method === "POST");
  }
  reset() {
    this.received = [];
  }
}

export interface SinkMessage {
  from: string;
  rcpts: string[];
  parsed: ParsedMail;
}

export class SmtpSink {
  messages: SinkMessage[] = [];
  private server = new SMTPServer({
    secure: false, // STARTTLS is offered; AUTH only after it
    key: pems.private,
    cert: pems.cert,
    authMethods: ["PLAIN", "LOGIN"],
    onAuth: (auth, _session, callback) =>
      auth.username === SMTP_USER && auth.password === SMTP_PASS
        ? callback(null, { user: 1 })
        : callback(new Error("Invalid username or password")),
    onData: (stream, session, callback) => {
      simpleParser(stream)
        .then((parsed) => {
          this.messages.push({
            from: (session.envelope.mailFrom && session.envelope.mailFrom.address) || "",
            rcpts: session.envelope.rcptTo.map((r) => r.address),
            parsed,
          });
          callback();
        })
        .catch(callback);
    },
  });
  start() {
    return new Promise<void>((resolve) => this.server.listen(SMTP_PORT, "127.0.0.1", resolve));
  }
  stop() {
    return new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
  reset() {
    this.messages = [];
  }
}

/** Node net/tls stand-in for cloudflare:sockets (only the surface the relay's SMTP/IMAP clients use). */
function adapt(socket: net.Socket | tls.TLSSocket, host: string, secure: boolean): SocketLike {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const onData = (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk));
  const onEnd = () => {
    try {
      controller.close();
    } catch {
      // already closed
    }
  };
  const readable = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
      socket.on("data", onData);
      socket.on("end", onEnd);
      socket.on("error", (error) => {
        try {
          controller.error(error);
        } catch {
          // already closed
        }
      });
    },
  });
  const writable = new WritableStream<Uint8Array>({
    write: (chunk) =>
      new Promise<void>((resolve, reject) => socket.write(chunk, (error) => (error ? reject(error) : resolve()))),
  });
  return {
    readable,
    writable,
    opened: new Promise((resolve, reject) =>
      socket.once(secure ? "secureConnect" : "connect", resolve).once("error", reject),
    ),
    startTls() {
      socket.off("data", onData);
      socket.off("end", onEnd);
      return adapt(
        tls.connect({
          socket: socket as net.Socket,
          servername: net.isIP(host) ? undefined : host,
          rejectUnauthorized: false,
        }),
        host,
        true,
      );
    },
    close: () => void socket.destroy(),
  };
}

const nodeConnector: ConnectFn = async ({ hostname, port, tls: mode }) =>
  mode === "on"
    ? adapt(
        tls.connect({
          host: hostname,
          port,
          servername: net.isIP(hostname) ? undefined : hostname,
          rejectUnauthorized: false,
        }),
        hostname,
        true,
      )
    : adapt(net.connect({ host: hostname, port }), hostname, false);

/** Serves the real relay Worker code over HTTP on localhost. */
export class RelayServer {
  private server: Server;
  constructor(env: Record<string, string> = {}) {
    const config = {
      RELAY_SECRET,
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(SMTP_PORT),
      SMTP_SECURITY: "starttls",
      SMTP_USER,
      SMTP_PASS,
      ALLOWED_FROM: "relay@biz.test",
      ...env,
    } as unknown as Env;
    this.server = createHttpServer(async (req, res) => {
      const payload = req.method === "GET" || req.method === "HEAD" ? undefined : await body(req);
      const request = new Request(`http://localhost:${RELAY_PORT}${req.url}`, {
        method: req.method,
        headers: Object.fromEntries(
          Object.entries(req.headers).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])),
        ),
        body: payload ? new Uint8Array(payload) : undefined,
      });
      const response = await handle(request, config);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
  }
  start() {
    setConnector(nodeConnector);
    return new Promise<void>((resolve) => this.server.listen(RELAY_PORT, "127.0.0.1", resolve));
  }
  stop() {
    setConnector();
    return new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}
