import crypto from "node:crypto";
import { deliveryKey } from "./dedupe.mjs";
import { isMailbox } from "./mailbox.mjs";
import { buildRecoveryLink } from "./recovery-link.mjs";

const EVENT = "one-time-password-token-request.created";
const PURPOSE = "reset_password";
export const DEFAULT_EMAIL_DEADLINE_MS = 8000;

function outcome(status, code) {
  return { status, code };
}

function asObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value
    : null;
}

function wipeCredential(payload) {
  if (typeof payload.one_time_password_token === "string") {
    payload.one_time_password_token = "";
  }
  const info = asObject(payload.user_authentication_info);
  if (info && typeof info.email === "string") info.email = "";
}

export function secretsMatch(expected, presented) {
  const left = crypto
    .createHash("sha256")
    .update(typeof expected === "string" ? expected : "", "utf8")
    .digest();
  const right = crypto
    .createHash("sha256")
    .update(typeof presented === "string" ? presented : "", "utf8")
    .digest();
  const equal = crypto.timingSafeEqual(left, right);
  return (
    typeof expected === "string" &&
    expected.length > 0 &&
    typeof presented === "string" &&
    equal
  );
}

export function headerSecret(headers) {
  if (!headers || typeof headers !== "object") return "";
  const value = headers["x-moltin-secret-key"];
  return typeof value === "string" ? value : "";
}

function classify(parsed) {
  const root = asObject(parsed);
  if (!root) return { action: "malformed" };
  if (root.triggered_by !== EVENT) return { action: "ignore", code: "ignored_event" };
  const payload = asObject(root.payload);
  if (!payload) return { action: "malformed" };
  if (typeof payload.purpose !== "string") {
    wipeCredential(payload);
    return { action: "malformed" };
  }
  // A recognizable OTP event with another purpose is acknowledged even when
  // recovery-specific OTP or recipient fields are absent. reset_password still
  // requires those fields below.
  if (payload.purpose !== PURPOSE) {
    wipeCredential(payload);
    return { action: "ignore", code: "ignored_purpose" };
  }
  const otp = payload.one_time_password_token;
  const info = asObject(payload.user_authentication_info);
  const recipient = info && typeof info.email === "string" ? info.email : "";
  wipeCredential(payload);
  if (typeof otp !== "string" || otp.length === 0 || otp.length > 2048) {
    return { action: "malformed" };
  }
  if (!info || typeof info.email !== "string" || recipient.length === 0) {
    return { action: "malformed" };
  }
  if (!isMailbox(recipient)) return { action: "invalid_recipient" };
  return { action: "deliver", otp, recipient };
}

function settle(sendPromise, deadlineMs) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timeout"), deadlineMs);
  });
  return Promise.race([
    sendPromise.then(
      () => "ok",
      () => "fail"
    ),
    timeout,
  ]).finally(() => clearTimeout(timer));
}

/**
 * Authenticate one webhook POST and, for reset_password only, ask the
 * injected send function to deliver a recovery link.
 * This function does not redeem a recovery one-time password or change a password.
 */
export async function handleWebhook(input) {
  if (!secretsMatch(input.secret, headerSecret(input.headers))) {
    return outcome(401, "auth_rejected");
  }

  let parsed;
  try {
    parsed = JSON.parse(input.rawBody ?? "");
  } catch {
    return outcome(400, "malformed");
  }

  const event = classify(parsed);
  if (event.action === "ignore") return outcome(204, event.code);
  if (event.action === "invalid_recipient") {
    return outcome(400, "invalid_recipient");
  }
  if (event.action !== "deliver") return outcome(400, "malformed");

  const key = deliveryKey(event.otp);
  const claim = input.dedupe.claim(key);
  if (claim.status === "duplicate") return outcome(204, "duplicate");
  if (claim.status === "pending") return outcome(503, "pending");

  const deadlineMs =
    Number.isInteger(input.deadlineMs) && input.deadlineMs > 0
      ? input.deadlineMs
      : DEFAULT_EMAIL_DEADLINE_MS;

  let recoveryUrl = "";
  try {
    recoveryUrl = buildRecoveryLink(input.resetPasswordUrl, event.otp);
  } catch {
    input.dedupe.release(key, claim.generation);
    event.otp = "";
    return outcome(503, "email_failed");
  }
  event.otp = "";

  const sendPromise = Promise.resolve().then(() =>
    input.send({ to: event.recipient, recoveryUrl })
  );
  sendPromise.catch(() => {});

  const settled = await settle(sendPromise, deadlineMs);
  if (settled === "ok") {
    input.dedupe.commit(key, claim.generation);
    return outcome(204, "accepted");
  }
  if (settled === "fail") {
    input.dedupe.release(key, claim.generation);
    return outcome(503, "email_failed");
  }

  sendPromise.then(
    () => input.dedupe.commit(key, claim.generation),
    () => input.dedupe.release(key, claim.generation)
  );
  return outcome(503, "email_deadline");
}
