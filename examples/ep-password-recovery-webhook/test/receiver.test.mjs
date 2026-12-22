import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { configFromEnv, smtpOptionsFromEnv } from "../src/config.mjs";
import { createDedupe, deliveryKey } from "../src/dedupe.mjs";
import { main } from "../src/main.mjs";
import { isMailbox } from "../src/mailbox.mjs";
import { buildRecoveryLink } from "../src/recovery-link.mjs";
import { createServer, logCode, MAX_BODY_BYTES, start } from "../src/server.mjs";
import { buildSmtpTransportOptions, createSmtpSender } from "../src/smtp.mjs";
import { handleWebhook } from "../src/webhook.mjs";

const SECRET = "synthetic-webhook-secret";
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FIXTURE = JSON.parse(
  readFileSync(path.join(ROOT, "fixtures/reset-password-event.json"), "utf8")
);
const UNRELATED_FIXTURE = JSON.parse(
  readFileSync(
    path.join(ROOT, "fixtures/unrelated-otp-purpose-event.json"),
    "utf8"
  )
);
const OTP = FIXTURE.payload.one_time_password_token;
const EMAIL = FIXTURE.payload.user_authentication_info.email;
const RESET_URL = "https://shop.example/account/password";
const ENCODED_TOKEN = "a%2Bb%2Fc%3D%3D%3F%26%3D%20%23";

function envelope(overrides = {}) {
  const payload = {
    ...FIXTURE.payload,
    user_authentication_info: { ...FIXTURE.payload.user_authentication_info },
    ...(overrides.payload || {}),
  };
  return {
    ...FIXTURE,
    ...overrides,
    payload,
  };
}

function harness(send) {
  const calls = [];
  const logs = [];
  const dedupe = createDedupe();
  const sender =
    send ||
    (async (message) => {
      calls.push({ to: message.to, recoveryUrl: message.recoveryUrl });
    });
  return {
    calls,
    logs,
    dedupe,
    post(body, headers = {}) {
      const rawBody = typeof body === "string" ? body : JSON.stringify(body);
      return handleWebhook({
        headers: { "x-moltin-secret-key": SECRET, ...headers },
        rawBody,
        secret: SECRET,
        resetPasswordUrl: RESET_URL,
        send: sender,
        dedupe,
      }).then((result) => {
        logs.push(result.code);
        return result;
      });
    },
  };
}

function baseEnv(overrides = {}) {
  return {
    WEBHOOK_SECRET: SECRET,
    RESET_PASSWORD_URL: "https://shop.example/reset-password",
    SMTP_HOST: "smtp.example",
    SMTP_PORT: "587",
    SMTP_USER: "smtp-user",
    SMTP_PASS: "smtp-pass",
    EMAIL_FROM: "recovery@example.invalid",
    ...overrides,
  };
}

test("valid webhook sends one recovery link built from RESET_PASSWORD_URL", async () => {
  const hook = harness();
  const result = await hook.post(envelope());
  assert.equal(result.status, 204);
  assert.equal(result.code, "accepted");
  assert.equal(hook.calls.length, 1);
  assert.equal(hook.calls[0].to, "shopper@example.invalid");
  assert.equal(
    hook.calls[0].recoveryUrl,
    "https://shop.example/account/password#token=synthetic-recovery-token"
  );
});

test("invalid shared secret is rejected before the payload is accepted", async () => {
  const hook = harness();
  const result = await hook.post("{", {
    "x-moltin-secret-key": "incorrect-webhook-secret",
  });
  assert.equal(result.status, 401);
  assert.equal(result.code, "auth_rejected");
  assert.equal(hook.calls.length, 0);
});

test("missing shared secret is rejected", async () => {
  const hook = harness();
  const result = await hook.post(envelope(), { "x-moltin-secret-key": "" });
  assert.equal(result.status, 401);
  assert.equal(hook.calls.length, 0);
});

test("malformed JSON is rejected after a valid secret", async () => {
  const hook = harness();
  const result = await hook.post("{");
  assert.equal(result.status, 400);
  assert.equal(result.code, "malformed");
  assert.equal(hook.calls.length, 0);
});

test("a matching event without the verified payload fields is malformed", async () => {
  const hook = harness();
  const missingToken = envelope();
  delete missingToken.payload.one_time_password_token;
  const missingEmail = envelope();
  delete missingEmail.payload.user_authentication_info.email;
  const missingPurpose = envelope();
  delete missingPurpose.payload.purpose;
  const nested = {
    id: "00000000-0000-4000-8000-000000000099",
    triggered_by: "one-time-password-token-request.created",
    payload: {
      data: {
        purpose: "reset_password",
        one_time_password_token: OTP,
        user_authentication_info: { email: EMAIL },
      },
    },
  };
  for (const body of [missingToken, missingEmail, missingPurpose, nested]) {
    const result = await hook.post(body);
    assert.equal(result.status, 400);
    assert.equal(result.code, "malformed");
  }
  assert.equal(hook.calls.length, 0);
});

test("a different event type is acknowledged and ignored", async () => {
  const hook = harness();
  const result = await hook.post(envelope({ triggered_by: "order.paid" }));
  assert.equal(result.status, 204);
  assert.equal(result.code, "ignored_event");
  assert.equal(hook.calls.length, 0);
});

test("an unrelated OTP purpose is acknowledged and the OTP is not sent", async () => {
  const hook = harness();
  const result = await hook.post(UNRELATED_FIXTURE);
  assert.equal(result.status, 204);
  assert.equal(result.code, "ignored_purpose");
  assert.equal(hook.calls.length, 0);
});

test("an unrelated OTP purpose does not require recovery OTP or recipient fields", async () => {
  const hook = harness();
  const missingRecoveryFields = {
    triggered_by: "one-time-password-token-request.created",
    payload: { purpose: UNRELATED_FIXTURE.payload.purpose },
  };
  const result = await hook.post(missingRecoveryFields);
  assert.equal(result.status, 204);
  assert.equal(result.code, "ignored_purpose");
  assert.equal(hook.calls.length, 0);
});

test("malformed OTP events are rejected instead of acknowledged", async () => {
  const hook = harness();
  const missingPurpose = {
    triggered_by: "one-time-password-token-request.created",
    payload: {
      one_time_password_token: OTP,
      user_authentication_info: { email: EMAIL },
    },
  };
  const nonStringPurpose = envelope({ payload: { purpose: 1 } });
  const missingPayload = {
    triggered_by: "one-time-password-token-request.created",
  };
  const resetWithoutRecipient = envelope();
  delete resetWithoutRecipient.payload.user_authentication_info.email;
  for (const body of [
    missingPurpose,
    nonStringPurpose,
    missingPayload,
    resetWithoutRecipient,
  ]) {
    const result = await hook.post(body);
    assert.equal(result.status, 400);
    assert.equal(result.code, "malformed");
  }
  assert.equal(hook.calls.length, 0);
});

test("recovery link keeps the configured page and encodes the token", () => {
  const token = "a+b/c==?&= #";
  const link = buildRecoveryLink("https://shop.example/account/password", token);
  assert.equal(
    link,
    `https://shop.example/account/password#token=${ENCODED_TOKEN}`
  );
  assert.equal(link.includes("?"), false);
  assert.equal(link.includes("/reset-password"), false);
  assert.equal(decodeURIComponent(link.split("#token=")[1]), token);
});

test("reset page URL validation allows only the documented forms", () => {
  assert.equal(
    buildRecoveryLink("http://localhost:3000/custom-reset", "token"),
    "http://localhost:3000/custom-reset#token=token"
  );
  assert.equal(
    buildRecoveryLink("http://127.0.0.1/custom-reset", "token"),
    "http://127.0.0.1/custom-reset#token=token"
  );
  for (const value of [
    "http://shop.example/reset",
    "http://[::1]/reset",
    "https://user:secret@shop.example/reset",
    "https://shop.example/reset?next=1",
    "https://shop.example/reset#section",
    "not a url",
  ]) {
    assert.throws(() => buildRecoveryLink(value, "token"));
  }
});

test("the recovery URL omits shopper identifiers carried beside the OTP", async () => {
  const hook = harness();
  const result = await hook.post(
    envelope({
      payload: {
        username: "member-not-in-url",
        account_member_id: "member-id-not-in-url",
        account_id: "account-id-not-in-url",
      },
    })
  );
  assert.equal(result.status, 204);
  const link = hook.calls[0].recoveryUrl;
  assert.equal(link.includes("member-not-in-url"), false);
  assert.equal(link.includes("member-id-not-in-url"), false);
  assert.equal(link.includes("account-id-not-in-url"), false);
  assert.equal(link.includes("shopper@example.invalid"), false);
});

test("duplicate deliveries of the same OTP send one email, including a new event id", async () => {
  const hook = harness();
  const first = await hook.post(envelope({ id: "event-a" }));
  const second = await hook.post(envelope({ id: "event-b", attempt: 2 }));
  assert.equal(first.status, 204);
  assert.equal(second.status, 204);
  assert.equal(second.code, "duplicate");
  assert.equal(hook.calls.length, 1);
  const third = await hook.post(
    envelope({
      id: "event-c",
      payload: { one_time_password_token: "synthetic-recovery-token-2" },
    })
  );
  assert.equal(third.status, 204);
  assert.equal(third.code, "accepted");
  assert.equal(hook.calls.length, 2);
});

test("dedupe key is a SHA-256 of the recovery one-time password", () => {
  assert.equal(
    deliveryKey("synthetic-recovery-token"),
    "cfc8c5fe4296c3f0e72fb9af97a94f7f980c614f19e330b2dd9f414f8bd01437"
  );
});

test("overlapping deliveries claim the OTP once", async () => {
  let releaseSend;
  const gate = new Promise((resolve) => {
    releaseSend = resolve;
  });
  let started = 0;
  const hook = harness(async (message) => {
    started += 1;
    hook.calls.push(message);
    await gate;
  });
  const firstPromise = hook.post(envelope());
  const secondPromise = hook.post(envelope({ id: "event-overlap" }));
  const second = await secondPromise;
  assert.equal(started, 1);
  assert.equal(second.status, 503);
  assert.equal(second.code, "pending");
  releaseSend();
  const first = await firstPromise;
  assert.equal(first.status, 204);
  assert.equal(hook.calls.length, 1);
  const third = await hook.post(envelope({ id: "event-after" }));
  assert.equal(third.code, "duplicate");
  assert.equal(hook.calls.length, 1);
});

test("a failed send releases the claim so a retry can deliver", async () => {
  let fail = true;
  const hook = harness(async (message) => {
    if (fail) throw new Error("provider down");
    hook.calls.push(message);
  });
  const first = await hook.post(envelope());
  fail = false;
  const second = await hook.post(envelope({ attempt: 2 }));
  assert.equal(first.status, 503);
  assert.equal(first.code, "email_failed");
  assert.equal(second.status, 204);
  assert.equal(second.code, "accepted");
  assert.equal(hook.calls.length, 1);
});

test("an expired in-memory claim can be delivered again", () => {
  let time = 1_000;
  const dedupe = createDedupe({ ttlMs: 1_000, now: () => time });
  const key = deliveryKey("synthetic-recovery-token");
  const first = dedupe.claim(key);
  assert.equal(first.status, "fresh");
  dedupe.commit(key, first.generation);
  assert.equal(dedupe.claim(key).status, "duplicate");
  time = 2_000;
  assert.equal(dedupe.claim(key).status, "fresh");
});

test("startup rejects invalid configuration without echoing it", () => {
  assert.throws(() => configFromEnv(baseEnv({ WEBHOOK_SECRET: "short" })), (error) => {
    assert.equal(error.message, "config_secret");
    return true;
  });
  assert.throws(
    () =>
      configFromEnv(
        baseEnv({
          RESET_PASSWORD_URL: "http://embedded-user:embedded-pass@shop.example/reset",
        })
      ),
    (error) => {
      assert.equal(error.message, "config_reset_url");
      return true;
    }
  );
  assert.throws(
    () => configFromEnv(baseEnv({ SMTP_HOST: "smtp.example", SMTP_ALLOW_INSECURE: "1" })),
    (error) => {
      assert.equal(error.message, "config_smtp_tls");
      return true;
    }
  );
  assert.throws(() => configFromEnv(baseEnv({ SMTP_PORT: "0" })), (error) => {
    assert.equal(error.message, "config_smtp_port");
    return true;
  });
  assert.throws(() => configFromEnv(baseEnv({ EMAIL_FROM: "not-an-email" })), (error) => {
    assert.equal(error.message, "config_sender");
    return true;
  });
  for (const port of ["0", "-1", "abc", "1.5", "65536", "70000"]) {
    assert.throws(() => configFromEnv(baseEnv({ PORT: port })), (error) => {
      assert.equal(error.message, "config_port");
      return true;
    });
  }
  assert.throws(() => configFromEnv(baseEnv({ HOST: "http://0.0.0.0" })), (error) => {
    assert.equal(error.message, "config_host");
    return true;
  });
});

test("startup accepts the reset page URL, host, and port", () => {
  const config = configFromEnv(
    baseEnv({
      RESET_PASSWORD_URL: "http://localhost:3000/custom-reset",
      HOST: "0.0.0.0",
      PORT: "9090",
      SMTP_HOST: "127.0.0.1",
      SMTP_ALLOW_INSECURE: "1",
      SMTP_SECURE: "false",
    }),
    {}
  );
  assert.equal(config.resetPasswordUrl, "http://localhost:3000/custom-reset");
  assert.equal(config.host, "0.0.0.0");
  assert.equal(config.port, 9090);
  assert.equal(configFromEnv(baseEnv({ PORT: "1" })).port, 1);
  assert.equal(configFromEnv(baseEnv({ PORT: "65535" })).port, 65535);
  assert.equal(typeof config.send, "function");
});

test("start binds the configured host and port", async () => {
  const logs = [];
  const server = await start({
    host: "127.0.0.1",
    port: 0,
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    dedupe: createDedupe(),
    log(code) {
      logs.push(code);
    },
    async send() {},
  });
  try {
    const address = server.address();
    assert.equal(address.address, "127.0.0.1");
    assert.equal(typeof address.port, "number");
    assert.ok(address.port > 0);
    assert.deepEqual(logs, ["recovery_listening"]);
    const health = await fetch(`http://127.0.0.1:${address.port}/healthz`);
    assert.equal(health.status, 200);
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("an injected sender does not require SMTP settings", () => {
  let called = false;
  const config = configFromEnv(
    {
      WEBHOOK_SECRET: SECRET,
      RESET_PASSWORD_URL: "https://shop.example/account/password",
    },
    {
      send: async () => {
        called = true;
      },
    }
  );
  assert.equal(typeof config.send, "function");
  assert.equal(called, false);
});

test("HTTP responses stay empty and logs omit credentials", async () => {
  const logs = [];
  const mail = [];
  const server = createServer({
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    dedupe: createDedupe(),
    log(code) {
      logs.push(code);
    },
    async send(message) {
      mail.push(message);
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  try {
    assert.equal(server.address().address, "127.0.0.1");
    const response = await fetch(`http://127.0.0.1:${port}/?discarded=1`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-moltin-secret-key": SECRET,
      },
      body: JSON.stringify(
        envelope({
          integration: {
            configuration: { secret_key: SECRET, url: "https://webhook.example" },
          },
        })
      ),
    });
    const text = await response.text();
    assert.equal(response.status, 204);
    assert.equal(text, "");
    const health = await fetch(`http://127.0.0.1:${port}/healthz`);
    assert.equal(health.status, 200);
    assert.equal(await health.text(), "");
    const wrongMethod = await fetch(`http://127.0.0.1:${port}/`, { method: "GET" });
    assert.equal(wrongMethod.status, 405);
    const visible = `${text}\n${logs.join("\n")}`;
    for (const secret of [OTP, EMAIL, SECRET, mail[0].recoveryUrl]) {
      assert.equal(visible.includes(secret), false);
    }
    assert.deepEqual(logs, ["accepted", "method"]);
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("an oversized body is refused", async () => {
  const calls = [];
  const server = createServer({
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    dedupe: createDedupe(),
    log() {},
    async send(message) {
      calls.push(message);
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`, {
      method: "POST",
      headers: { "x-moltin-secret-key": SECRET },
      body: "x".repeat(MAX_BODY_BYTES + 1),
    });
    assert.equal(response.status, 413);
    assert.equal(await response.text(), "");
    assert.equal(calls.length, 0);
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("log codes that are not status tokens are dropped", () => {
  const chunks = [];
  const original = process.stderr.write;
  process.stderr.write = (chunk, encoding, callback) => {
    chunks.push(String(chunk));
    if (typeof encoding === "function") encoding();
    else if (typeof callback === "function") callback();
    return true;
  };
  try {
    logCode("shopper@example.invalid");
    logCode("accepted");
  } finally {
    process.stderr.write = original;
  }
  assert.deepEqual(chunks, ["accepted\n"]);
});

test("the receiver does not redeem OTPs or change passwords", async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || "GET" });
    throw new Error("network disabled");
  };
  try {
    const hook = harness();
    const result = await hook.post(envelope());
    assert.equal(result.status, 204);
    assert.equal(calls.length, 0);
    const source = ["webhook.mjs", "server.mjs", "smtp.mjs", "config.mjs", "main.mjs", "dedupe.mjs", "recovery-link.mjs"]
      .map((file) => readFileSync(path.join(ROOT, "src", file), "utf8"))
      .join("\n");
    assert.equal(source.includes("account-members/tokens"), false);
    assert.equal(source.includes("authentication_mechanism"), false);
    assert.equal(source.includes("password-profiles"), false);
  } finally {
    globalThis.fetch = original;
  }
});

function listen(handler) {
  const server = net.createServer(handler);
  server.listen(0, "127.0.0.1");
  return once(server, "listening").then(() => server);
}

test("SMTP rejection and timeout throw a code and do not keep a pending claim", async () => {
  const rejected = await listen((socket) => {
    socket.write("220 local\r\n");
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let newline = buffer.indexOf("\r\n");
      while (newline !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 2);
        if (line.toUpperCase().startsWith("MAIL FROM")) socket.write("550 rejected\r\n");
        else if (line.toUpperCase().startsWith("QUIT")) {
          socket.write("221 bye\r\n");
          socket.end();
        } else socket.write("250 ok\r\n");
        newline = buffer.indexOf("\r\n");
      }
    });
  });
  try {
    const sender = createSmtpSender({
      host: "127.0.0.1",
      port: rejected.address().port,
      from: "recovery@example.invalid",
      secure: false,
      requireTLS: false,
      ignoreTLS: true,
      timeoutMs: 2000,
      user: "smtp-user",
      pass: "super-secret-pass",
    });
    await assert.rejects(
      sender({
        to: EMAIL,
        recoveryUrl: `${RESET_URL}#token=synthetic-recovery-token`,
      }),
      (error) => {
        assert.equal(error.message, "smtp");
        assert.equal(JSON.stringify(error).includes("super-secret-pass"), false);
        return true;
      }
    );
  } finally {
    rejected.close();
  }

  const hanging = await listen(() => {});
  const calls = [];
  let failWithSmtp = true;
  const dedupe = createDedupe();
  const smtpSend = createSmtpSender({
    host: "127.0.0.1",
    port: hanging.address().port,
    from: "recovery@example.invalid",
    secure: false,
    requireTLS: false,
    ignoreTLS: true,
    timeoutMs: 300,
  });
  const send = async (message) => {
    if (failWithSmtp) await smtpSend(message);
    else calls.push(message);
  };
  try {
    const first = await handleWebhook({
      headers: { "x-moltin-secret-key": SECRET },
      rawBody: JSON.stringify(envelope()),
      secret: SECRET,
      resetPasswordUrl: RESET_URL,
      send,
      dedupe,
    });
    failWithSmtp = false;
    const second = await handleWebhook({
      headers: { "x-moltin-secret-key": SECRET },
      rawBody: JSON.stringify(envelope({ attempt: 2 })),
      secret: SECRET,
      resetPasswordUrl: RESET_URL,
      send,
      dedupe,
    });
    assert.equal(first.status, 503);
    assert.equal(first.code, "email_failed");
    assert.equal(second.status, 204);
    assert.equal(calls.length, 1);
  } finally {
    hanging.close();
  }
});

test("SMTP delivery writes the recovery link and not a shopper username", async () => {
  const received = [];
  const recipients = [];
  const smtp = await listen((socket) => {
    socket.write("220 local\r\n");
    let buffer = "";
    let mode = "commands";
    let data = "";
    socket.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      if (mode === "data") {
        data += text;
        if (data.includes("\r\n.\r\n")) {
          received.push(data);
          data = "";
          mode = "commands";
          socket.write("250 queued\r\n");
        }
        return;
      }
      buffer += text;
      let newline = buffer.indexOf("\r\n");
      while (newline !== -1 && mode === "commands") {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 2);
        if (line.toUpperCase().startsWith("RCPT TO:")) recipients.push(line);
        if (line.toUpperCase() === "DATA") {
          mode = "data";
          socket.write("354 go\r\n");
          break;
        }
        socket.write("250 ok\r\n");
        newline = buffer.indexOf("\r\n");
      }
    });
  });
  try {
    const recoveryUrl = buildRecoveryLink(RESET_URL, "synthetic-recovery-token");
    const sender = createSmtpSender({
      host: "127.0.0.1",
      port: smtp.address().port,
      from: "recovery@example.invalid",
      secure: false,
      requireTLS: false,
      ignoreTLS: true,
      timeoutMs: 2000,
    });
    await sender({ to: EMAIL, recoveryUrl });
    assert.equal(received.length, 1);
    assert.equal(received[0].includes(recoveryUrl), true);
    assert.equal(received[0].includes("member-not-in-url"), false);
    assert.equal(received[0].includes("shopper@example.invalid"), true);
    assert.deepEqual(recipients, ["RCPT TO:<shopper@example.invalid>"]);
  } finally {
    smtp.close();
  }
});

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withServer(config, run) {
  const server = createServer(config);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await run(server.address().port);
  } finally {
    server.close();
    await once(server, "close");
  }
}

test("HTTP rejects a display-name recipient without sending or logging secrets", async () => {
  const logs = [];
  const mail = [];
  const displayNameRecipient = "Shopper <shopper@example.invalid>";
  await withServer(
    {
      secret: SECRET,
      resetPasswordUrl: RESET_URL,
      dedupe: createDedupe(),
      log(code) {
        logs.push(code);
      },
      async send(message) {
        mail.push(message);
      },
    },
    async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-moltin-secret-key": SECRET,
        },
        body: JSON.stringify(
          envelope({
            payload: {
              user_authentication_info: { email: displayNameRecipient },
            },
          })
        ),
      });
      const text = await response.text();
      assert.equal(response.status, 400);
      assert.equal(text, "");
      assert.equal(mail.length, 0);
      assert.deepEqual(logs, ["invalid_recipient"]);
      const visible = `${text}\n${logs.join("\n")}`;
      for (const secret of [
        displayNameRecipient,
        EMAIL,
        OTP,
        SECRET,
        RESET_URL,
        `${RESET_URL}#token=${OTP}`,
      ]) {
        assert.equal(visible.includes(secret), false);
      }
    }
  );
});

test("mailbox validation rejects address-list and display-name syntax", async () => {
  for (const value of [
    "shopper@example.invalid",
    "user.name+tag@example.co.uk",
    "recovery@localhost",
    "o'brien@example.com",
  ]) {
    assert.equal(isMailbox(value), true);
  }
  const rejected = [
    "shopper@example.invalid,other@example.invalid",
    "shopper@example.invalid;other@example.invalid",
    "Shopper <shopper@example.invalid>",
    '"shopper"@example.invalid',
    "shopper@example.invalid (comment)",
    "shopper@example.invalid\r\nbcc:other@example.invalid",
    "shopper@@example.invalid",
    ".shopper@example.invalid",
  ];
  for (const value of rejected) {
    assert.equal(isMailbox(value), false);
  }

  const hook = harness();
  for (const value of rejected) {
    const result = await hook.post(
      envelope({
        payload: { user_authentication_info: { email: value } },
      })
    );
    assert.equal(result.status, 400);
    assert.equal(result.code, "invalid_recipient");
  }
  assert.equal(hook.calls.length, 0);

  const sender = createSmtpSender({
    host: "127.0.0.1",
    port: 1,
    from: "recovery@example.invalid",
    secure: false,
    requireTLS: false,
    ignoreTLS: true,
    timeoutMs: 200,
  });
  await assert.rejects(
    sender({
      to: "Shopper <shopper@example.invalid>",
      recoveryUrl: `${RESET_URL}#token=synthetic-recovery-token`,
    }),
    (error) => {
      assert.equal(error.message, "mailbox");
      return true;
    }
  );
});

test("a slow SMTP greeting still hits the overall send deadline", async () => {
  const smtp = await listen((socket) => {
    const greeting = "220 local\r\n";
    let index = 0;
    const drip = () => {
      if (socket.destroyed || index >= greeting.length) return;
      socket.write(greeting[index]);
      index += 1;
      setTimeout(drip, 80);
    };
    drip();
  });
  const dedupe = createDedupe({ pendingTtlMs: 5_000 });
  const send = createSmtpSender({
    host: "127.0.0.1",
    port: smtp.address().port,
    from: "recovery@example.invalid",
    secure: false,
    requireTLS: false,
    ignoreTLS: true,
    timeoutMs: 1000,
  });
  try {
    const started = Date.now();
    const first = await handleWebhook({
      headers: { "x-moltin-secret-key": SECRET },
      rawBody: JSON.stringify(envelope()),
      secret: SECRET,
      resetPasswordUrl: RESET_URL,
      send,
      dedupe,
      deadlineMs: 250,
    });
    const elapsed = Date.now() - started;
    assert.equal(first.status, 503);
    assert.equal(first.code, "email_deadline");
    assert.ok(elapsed < 800);
    const second = await handleWebhook({
      headers: { "x-moltin-secret-key": SECRET },
      rawBody: JSON.stringify(envelope({ attempt: 2 })),
      secret: SECRET,
      resetPasswordUrl: RESET_URL,
      send,
      dedupe,
      deadlineMs: 250,
    });
    assert.equal(second.status, 503);
    assert.equal(second.code, "pending");
  } finally {
    smtp.close();
    await delay(50);
  }
});

test("a send that never settles returns at the deadline and later expires", async () => {
  let time = 1_000;
  const dedupe = createDedupe({ pendingTtlMs: 100, now: () => time });
  const calls = [];
  let hang = true;
  const send = async (message) => {
    calls.push(message);
    if (hang) await new Promise(() => {});
  };
  const started = Date.now();
  const first = await handleWebhook({
    headers: { "x-moltin-secret-key": SECRET },
    rawBody: JSON.stringify(envelope()),
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    send,
    dedupe,
    deadlineMs: 40,
  });
  assert.equal(first.status, 503);
  assert.equal(first.code, "email_deadline");
  assert.ok(Date.now() - started < 500);
  const pending = await handleWebhook({
    headers: { "x-moltin-secret-key": SECRET },
    rawBody: JSON.stringify(envelope({ attempt: 2 })),
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    send,
    dedupe,
    deadlineMs: 40,
  });
  assert.equal(pending.code, "pending");
  assert.equal(calls.length, 1);
  time = 1_200;
  hang = false;
  const recovered = await handleWebhook({
    headers: { "x-moltin-secret-key": SECRET },
    rawBody: JSON.stringify(envelope({ attempt: 3 })),
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    send,
    dedupe,
    deadlineMs: 40,
  });
  assert.equal(recovered.status, 204);
  assert.equal(recovered.code, "accepted");
  assert.equal(calls.length, 2);
});

test("a send that finishes after the deadline still records success or failure", async () => {
  let releaseSuccess;
  const successGate = new Promise((resolve) => {
    releaseSuccess = resolve;
  });
  const successCalls = [];
  const successDedupe = createDedupe({ pendingTtlMs: 5_000 });
  const successSend = async (message) => {
    successCalls.push(message);
    await successGate;
  };
  const timedOut = await handleWebhook({
    headers: { "x-moltin-secret-key": SECRET },
    rawBody: JSON.stringify(envelope()),
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    send: successSend,
    dedupe: successDedupe,
    deadlineMs: 30,
  });
  assert.equal(timedOut.code, "email_deadline");
  const stillPending = await handleWebhook({
    headers: { "x-moltin-secret-key": SECRET },
    rawBody: JSON.stringify(envelope({ attempt: 2 })),
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    send: successSend,
    dedupe: successDedupe,
    deadlineMs: 30,
  });
  assert.equal(stillPending.code, "pending");
  releaseSuccess();
  await delay(20);
  const afterSuccess = await handleWebhook({
    headers: { "x-moltin-secret-key": SECRET },
    rawBody: JSON.stringify(envelope({ attempt: 3 })),
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    send: successSend,
    dedupe: successDedupe,
    deadlineMs: 30,
  });
  assert.equal(afterSuccess.code, "duplicate");
  assert.equal(successCalls.length, 1);

  let releaseFailure;
  const failureGate = new Promise((resolve) => {
    releaseFailure = resolve;
  });
  const failureCalls = [];
  let failLate = true;
  const failureDedupe = createDedupe({ pendingTtlMs: 5_000 });
  const failureSend = async (message) => {
    failureCalls.push(message);
    if (failLate) {
      await failureGate;
      throw new Error("late failure");
    }
  };
  const lateTimeout = await handleWebhook({
    headers: { "x-moltin-secret-key": SECRET },
    rawBody: JSON.stringify(envelope()),
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    send: failureSend,
    dedupe: failureDedupe,
    deadlineMs: 30,
  });
  assert.equal(lateTimeout.code, "email_deadline");
  releaseFailure();
  await delay(20);
  failLate = false;
  const retried = await handleWebhook({
    headers: { "x-moltin-secret-key": SECRET },
    rawBody: JSON.stringify(envelope({ attempt: 2 })),
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    send: failureSend,
    dedupe: failureDedupe,
    deadlineMs: 200,
  });
  assert.equal(retried.status, 204);
  assert.equal(retried.code, "accepted");
  assert.equal(failureCalls.length, 2);
});

test("dedupe evicts the oldest success when maxEntries is reached", () => {
  const dedupe = createDedupe({ maxEntries: 2, ttlMs: 60_000 });
  for (const otp of ["one", "two", "three"]) {
    const claim = dedupe.claim(deliveryKey(otp));
    assert.equal(claim.status, "fresh");
    dedupe.commit(deliveryKey(otp), claim.generation);
  }
  assert.equal(dedupe.claim(deliveryKey("two")).status, "duplicate");
  assert.equal(dedupe.claim(deliveryKey("three")).status, "duplicate");
  assert.equal(dedupe.claim(deliveryKey("one")).status, "fresh");
});

test("SMTP transport options keep TLS defaults and omit redundant servername", () => {
  const remote = buildSmtpTransportOptions(
    smtpOptionsFromEnv(
      baseEnv({
        SMTP_HOST: "smtp.example",
        SMTP_PORT: "587",
        SMTP_USER: "",
        SMTP_PASS: "",
      })
    )
  );
  assert.equal(remote.secure, false);
  assert.equal(remote.requireTLS, true);
  assert.equal(remote.ignoreTLS, false);
  assert.equal(remote.auth, undefined);
  assert.equal(remote.tls.minVersion, "TLSv1.2");
  assert.equal("servername" in remote.tls, false);

  const implicit = buildSmtpTransportOptions(
    smtpOptionsFromEnv(baseEnv({ SMTP_PORT: "465" }))
  );
  assert.equal(implicit.secure, true);
  assert.equal(implicit.requireTLS, false);

  const local = buildSmtpTransportOptions(
    smtpOptionsFromEnv(
      baseEnv({
        SMTP_HOST: "127.0.0.1",
        SMTP_SECURE: "false",
        SMTP_ALLOW_INSECURE: "1",
      })
    )
  );
  assert.equal(local.ignoreTLS, true);
  assert.equal(local.requireTLS, false);
});

test("startup accepts optional SMTP authentication and rejects a partial pair", () => {
  const openRelay = configFromEnv(
    baseEnv({ SMTP_USER: "", SMTP_PASS: "" })
  );
  assert.equal(typeof openRelay.send, "function");
  assert.equal(openRelay.deadlineMs, 8000);
  assert.throws(
    () => configFromEnv(baseEnv({ SMTP_USER: "smtp-user", SMTP_PASS: "" })),
    (error) => {
      assert.equal(error.message, "config_smtp_auth");
      return true;
    }
  );
  assert.throws(
    () => configFromEnv(baseEnv({ EMAIL_FROM: "Name <recovery@example.invalid>" })),
    (error) => {
      assert.equal(error.message, "config_sender");
      return true;
    }
  );
  assert.throws(
    () => configFromEnv(baseEnv({ EMAIL_DEADLINE_MS: "9500" })),
    (error) => {
      assert.equal(error.message, "config_deadline");
      return true;
    }
  );
});

test("main reports a safe startup code", async () => {
  const chunks = [];
  const original = process.stderr.write;
  const previous = process.exitCode;
  process.stderr.write = (chunk) => {
    chunks.push(String(chunk));
    return true;
  };
  try {
    await main({
      WEBHOOK_SECRET: "too-short",
      RESET_PASSWORD_URL: "https://shop.example/reset-password",
    });
  } finally {
    process.stderr.write = original;
    process.exitCode = previous;
  }
  assert.deepEqual(chunks, ["config_secret\n"]);
  assert.equal(chunks.join("").includes("too-short"), false);
});

test("HTTP rejects a bad secret before reading an oversized body", async () => {
  const calls = [];
  await withServer(
    {
      secret: SECRET,
      resetPasswordUrl: RESET_URL,
      dedupe: createDedupe(),
      log() {},
      async send(message) {
        calls.push(message);
      },
    },
    async (port) => {
      const missing = await fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(envelope()),
      });
      assert.equal(missing.status, 401);
      assert.equal(await missing.text(), "");

      const invalid = await fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-moltin-secret-key": "incorrect-webhook-secret",
        },
        body: "x".repeat(MAX_BODY_BYTES + 1),
      });
      assert.equal(invalid.status, 401);
      assert.equal(await invalid.text(), "");
      assert.equal(calls.length, 0);
    }
  );
});

test("HTTP returns 503 while a delivery is pending and when the deadline expires", async () => {
  let releaseSend;
  const gate = new Promise((resolve) => {
    releaseSend = resolve;
  });
  const calls = [];
  await withServer(
    {
      secret: SECRET,
      resetPasswordUrl: RESET_URL,
      dedupe: createDedupe({ pendingTtlMs: 5_000 }),
      deadlineMs: 80,
      log() {},
      async send(message) {
        calls.push(message);
        await gate;
      },
    },
    async (port) => {
      const firstPromise = fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-moltin-secret-key": SECRET,
        },
        body: JSON.stringify(envelope()),
      });
      await delay(20);
      const pending = await fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-moltin-secret-key": SECRET,
        },
        body: JSON.stringify(envelope({ attempt: 2 })),
      });
      assert.equal(pending.status, 503);
      assert.equal(await pending.text(), "");
      const first = await firstPromise;
      assert.equal(first.status, 503);
      assert.equal(await first.text(), "");
      assert.equal(calls.length, 1);
      releaseSend();
      await delay(20);
      const duplicate = await fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-moltin-secret-key": SECRET,
        },
        body: JSON.stringify(envelope({ attempt: 3 })),
      });
      assert.equal(duplicate.status, 204);
      assert.equal(calls.length, 1);
    }
  );
});

test("custom adapter configuration keeps the send deadline", () => {
  const config = configFromEnv(
    {
      WEBHOOK_SECRET: SECRET,
      RESET_PASSWORD_URL: "https://shop.example/account/password",
      EMAIL_DEADLINE_MS: "1500",
    },
    {
      send: async () => {},
    }
  );
  assert.equal(config.deadlineMs, 1500);
  assert.equal(typeof config.send, "function");
});

test("SMTP adapter delivers to an apostrophe mailbox", async () => {
  const recipients = [];
  const smtp = await listen((socket) => {
    socket.write("220 local\r\n");
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let newline = buffer.indexOf("\r\n");
      while (newline !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 2);
        if (line.toUpperCase().startsWith("RCPT TO:")) recipients.push(line);
        if (line.toUpperCase() === "DATA") socket.write("354 go\r\n");
        else if (line.toUpperCase().startsWith("QUIT")) {
          socket.write("221 bye\r\n");
          socket.end();
        } else socket.write("250 ok\r\n");
        newline = buffer.indexOf("\r\n");
      }
    });
  });
  try {
    const send = createSmtpSender({
      host: "127.0.0.1",
      port: smtp.address().port,
      from: "recovery@example.invalid",
      secure: false,
      requireTLS: false,
      ignoreTLS: true,
      timeoutMs: 2000,
    });
    const result = await handleWebhook({
      headers: { "x-moltin-secret-key": SECRET },
      rawBody: JSON.stringify(
        envelope({
          payload: { user_authentication_info: { email: "o'brien@example.com" } },
        })
      ),
      secret: SECRET,
      resetPasswordUrl: RESET_URL,
      send,
      dedupe: createDedupe(),
    });
    assert.equal(result.status, 204);
    assert.equal(result.code, "accepted");
    assert.deepEqual(recipients, ["RCPT TO:<o'brien@example.com>"]);
  } finally {
    smtp.close();
  }
});

test("a late failure does not release a newer pending claim", async () => {
  let time = 1_000;
  const dedupe = createDedupe({ pendingTtlMs: 100, now: () => time });
  let failA;
  const sendA = new Promise((_, reject) => {
    failA = reject;
  });
  let releaseB;
  const gateB = new Promise((resolve) => {
    releaseB = resolve;
  });
  let sends = 0;
  const send = async () => {
    sends += 1;
    if (sends === 1) await sendA;
    else await gateB;
  };

  const first = await handleWebhook({
    headers: { "x-moltin-secret-key": SECRET },
    rawBody: JSON.stringify(envelope()),
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    send,
    dedupe,
    deadlineMs: 30,
  });
  assert.equal(first.code, "email_deadline");

  time = 1_200;
  const secondPromise = handleWebhook({
    headers: { "x-moltin-secret-key": SECRET },
    rawBody: JSON.stringify(envelope({ attempt: 2 })),
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    send,
    dedupe,
    deadlineMs: 5_000,
  });
  await delay(20);
  assert.equal(sends, 2);

  failA(new Error("late failure"));
  await delay(20);

  const duringB = await handleWebhook({
    headers: { "x-moltin-secret-key": SECRET },
    rawBody: JSON.stringify(envelope({ attempt: 3 })),
    secret: SECRET,
    resetPasswordUrl: RESET_URL,
    send,
    dedupe,
    deadlineMs: 30,
  });
  assert.equal(duringB.status, 503);
  assert.equal(duringB.code, "pending");
  assert.equal(sends, 2);

  releaseB();
  const second = await secondPromise;
  assert.equal(second.status, 204);
  assert.equal(second.code, "accepted");
});
