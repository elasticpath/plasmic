import { createDedupe } from "./dedupe.mjs";
import { isLocalHost } from "./local-host.mjs";
import { assertMailbox } from "./mailbox.mjs";
import { assertResetPasswordUrl } from "./recovery-link.mjs";
import { createSmtpSender } from "./smtp.mjs";
import { DEFAULT_EMAIL_DEADLINE_MS } from "./webhook.mjs";

export class ConfigError extends Error {
  constructor(code) {
    super(code);
    this.name = "ConfigError";
    this.code = code;
  }
}

function requiredText(value, code, { min = 1, max = 2048 } = {}) {
  if (typeof value !== "string" || value.length < min || value.length > max) {
    throw new ConfigError(code);
  }
  if (/[\r\n]/.test(value)) throw new ConfigError(code);
  return value;
}

function optionalText(value, code, { max = 512 } = {}) {
  if (value === undefined || value === "") return "";
  return requiredText(value, code, { min: 1, max });
}

function requiredInteger(value, min, max, code) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) throw new ConfigError(code);
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new ConfigError(code);
  }
  return parsed;
}

function optionalInteger(value, fallback, min, max, code) {
  if (value === undefined || value === "") return fallback;
  return requiredInteger(value, min, max, code);
}

export function smtpOptionsFromEnv(env) {
  const host = requiredText(env.SMTP_HOST, "config_smtp_host", { max: 255 });
  const port = requiredInteger(env.SMTP_PORT, 1, 65535, "config_smtp_port");
  const user = optionalText(env.SMTP_USER, "config_smtp_auth");
  const pass = optionalText(env.SMTP_PASS, "config_smtp_auth");
  if ((user && !pass) || (!user && pass)) throw new ConfigError("config_smtp_auth");
  let from;
  try {
    from = assertMailbox(env.EMAIL_FROM);
  } catch {
    throw new ConfigError("config_sender");
  }

  const timeoutMs = optionalInteger(env.SMTP_TIMEOUT_MS, 8000, 1000, 9000, "config_timeout");

  let secure;
  if (env.SMTP_SECURE === undefined || env.SMTP_SECURE === "") {
    secure = port === 465;
  } else if (env.SMTP_SECURE === "true") {
    secure = true;
  } else if (env.SMTP_SECURE === "false") {
    secure = false;
  } else {
    throw new ConfigError("config_smtp_tls");
  }

  const allowInsecure = env.SMTP_ALLOW_INSECURE === "1";
  if (
    env.SMTP_ALLOW_INSECURE !== undefined &&
    env.SMTP_ALLOW_INSECURE !== "" &&
    env.SMTP_ALLOW_INSECURE !== "1"
  ) {
    throw new ConfigError("config_smtp_tls");
  }
  const local = isLocalHost(host);
  if (allowInsecure && (!local || secure)) throw new ConfigError("config_smtp_tls");

  return {
    host,
    port,
    user,
    pass,
    from,
    timeoutMs,
    secure,
    requireTLS: !secure && !allowInsecure,
    ignoreTLS: allowInsecure,
  };
}

export function configFromEnv(env = process.env, options = {}) {
  const secret = requiredText(env.WEBHOOK_SECRET, "config_secret", {
    min: 16,
    max: 512,
  });

  let resetPasswordUrl;
  try {
    const parsed = assertResetPasswordUrl(env.RESET_PASSWORD_URL);
    resetPasswordUrl = `${parsed.origin}${parsed.pathname}`;
  } catch {
    throw new ConfigError("config_reset_url");
  }

  const host =
    env.HOST === undefined || env.HOST === ""
      ? "127.0.0.1"
      : requiredText(env.HOST, "config_host", { max: 255 });
  if (host.includes("://") || host.includes("@") || host.includes("/")) {
    throw new ConfigError("config_host");
  }

  const port =
    env.PORT === undefined || env.PORT === ""
      ? 8080
      : requiredInteger(env.PORT, 1, 65535, "config_port");

  const deadlineMs = optionalInteger(
    env.EMAIL_DEADLINE_MS,
    DEFAULT_EMAIL_DEADLINE_MS,
    1000,
    9000,
    "config_deadline"
  );
  const send =
    typeof options.send === "function"
      ? options.send
      : createSmtpSender(smtpOptionsFromEnv(env));

  return {
    host,
    port,
    secret,
    resetPasswordUrl,
    send,
    deadlineMs,
    dedupe: options.dedupe || createDedupe(),
    log: options.log,
  };
}
