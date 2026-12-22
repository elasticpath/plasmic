import http from "node:http";
import { handleWebhook, headerSecret, secretsMatch } from "./webhook.mjs";

export const MAX_BODY_BYTES = 65536;
export const DEFAULT_HEADERS_TIMEOUT_MS = 10000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

export function logCode(code) {
  if (typeof code === "string" && /^[a-z0-9_]+$/.test(code)) {
    process.stderr.write(`${code}\n`);
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let failed = false;
    const fail = (status) => {
      if (failed) return;
      failed = true;
      chunks.length = 0;
      req.pause();
      const error = new Error(status === 413 ? "too_large" : "malformed");
      error.status = status;
      reject(error);
    };
    req.on("data", (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        fail(413);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (failed) return;
      const raw = Buffer.concat(chunks).toString("utf8");
      chunks.length = 0;
      resolve(raw);
    });
    req.on("error", () => fail(400));
  });
}

function finish(res, status, code, log) {
  if (code && code !== "healthy" && typeof log === "function") log(code);
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    "content-length": "0",
    "cache-control": "no-store",
    connection: "close",
  });
  res.end();
}

export function createServer(config) {
  const log = config.log || logCode;
  const server = http.createServer(async (req, res) => {
    let requestPath = "/";
    try {
      requestPath = new URL(req.url || "/", "http://127.0.0.1").pathname;
    } catch {
      requestPath = "/";
    }
    try {
      if (req.method === "GET" && requestPath === "/healthz") {
        finish(res, 200, "healthy", log);
        return;
      }
      if (requestPath !== "/") {
        finish(res, 404, "not_found", log);
        return;
      }
      if (req.method !== "POST") {
        finish(res, 405, "method", log);
        return;
      }
      if (!secretsMatch(config.secret, headerSecret(req.headers))) {
        finish(res, 401, "auth_rejected", log);
        req.resume();
        return;
      }
      const rawBody = await readBody(req);
      const result = await handleWebhook({
        headers: req.headers,
        rawBody,
        secret: config.secret,
        resetPasswordUrl: config.resetPasswordUrl,
        send: config.send,
        dedupe: config.dedupe,
        deadlineMs: config.deadlineMs,
      });
      finish(res, result.status, result.code, log);
    } catch (error) {
      const status = error && error.status === 413 ? 413 : 400;
      finish(res, status, status === 413 ? "too_large" : "malformed", log);
      req.destroy();
    }
  });
  server.headersTimeout = config.headersTimeoutMs || DEFAULT_HEADERS_TIMEOUT_MS;
  server.requestTimeout = config.requestTimeoutMs || DEFAULT_REQUEST_TIMEOUT_MS;
  server.timeout = config.socketTimeoutMs || DEFAULT_REQUEST_TIMEOUT_MS;
  return server;
}

export function start(config) {
  const server = createServer(config);
  const log = config.log || logCode;
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, config.host, () => {
      log("recovery_listening");
      resolve(server);
    });
  });
}
