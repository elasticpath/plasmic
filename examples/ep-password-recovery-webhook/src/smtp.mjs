import nodemailer from "nodemailer";
import { assertMailbox } from "./mailbox.mjs";

export class EmailDeliveryError extends Error {
  constructor(code) {
    super(code);
    this.name = "EmailDeliveryError";
    this.code = code;
  }
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

function assertRecoveryUrl(value) {
  if (typeof value !== "string" || /[\r\n]/.test(value) || value.length > 4096) {
    throw new EmailDeliveryError("message");
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new EmailDeliveryError("message");
  }
  const local = LOCAL_HOSTS.has(url.hostname);
  const allowed =
    url.protocol === "https:" || (url.protocol === "http:" && local);
  if (!allowed || url.username || url.password || url.search) {
    throw new EmailDeliveryError("message");
  }
  if (!url.hash.startsWith("#token=") || url.hash === "#token=") {
    throw new EmailDeliveryError("message");
  }
  return value;
}

function messageText(recoveryUrl) {
  return [
    "Reset your password by opening this page and entering your username.",
    "",
    recoveryUrl,
    "",
    "If you did not ask to reset your password, you can ignore this message.",
  ].join("\n");
}

export function buildSmtpTransportOptions(options) {
  const auth =
    options.user || options.pass
      ? { user: options.user || "", pass: options.pass || "" }
      : undefined;
  return {
    host: options.host,
    port: options.port,
    secure: options.secure === true,
    auth,
    requireTLS: options.requireTLS === true,
    ignoreTLS: options.ignoreTLS === true,
    connectionTimeout: options.timeoutMs,
    greetingTimeout: options.timeoutMs,
    socketTimeout: options.timeoutMs,
    logger: false,
    debug: false,
    tls: {
      minVersion: "TLSv1.2",
    },
  };
}

export function createSmtpSender(options) {
  const local = LOCAL_HOSTS.has(options.host);
  if (options.ignoreTLS && !local) {
    return async function send() {
      throw new EmailDeliveryError("smtp");
    };
  }

  return async function send({ to, recoveryUrl }) {
    let recipient;
    let from;
    let link;
    try {
      recipient = assertMailbox(to);
      from = assertMailbox(options.from);
      link = assertRecoveryUrl(recoveryUrl);
    } catch (error) {
      throw new EmailDeliveryError(error && error.code === "mailbox" ? "mailbox" : "message");
    }

    const transporter = nodemailer.createTransport(buildSmtpTransportOptions(options));
    try {
      await transporter.sendMail({
        from: { name: "", address: from },
        to: { name: "", address: recipient },
        subject: "Reset your password",
        text: messageText(link),
        disableFileAccess: true,
        disableUrlAccess: true,
      });
    } catch {
      throw new EmailDeliveryError("smtp");
    } finally {
      transporter.close();
    }
  };
}

export { assertMailbox };
