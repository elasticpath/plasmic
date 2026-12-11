/**
 * Password-recovery request.
 *
 * The browser sends a username. The realm and password profile come from the
 * store. This starts an Elastic Path one-time-password request and discards
 * whatever that call returns, including a token.
 */
export const RECOVERY_BODY_MESSAGE = "Body must include { username }.";
export const RECOVERY_EMAIL_MESSAGE = "Enter a valid email address.";
export const RECOVERY_UNAVAILABLE_MESSAGE =
  "Password recovery is not available.";
export const RECOVERY_UPSTREAM_MESSAGE =
  "Password recovery could not be started. Please try again.";

const PASSWORD_PROFILE_TYPE = "password_profile";
const OTP_REQUEST_TYPE = "one_time_password_token_request";
const EMAIL_USERNAME = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class PasswordRecoveryError extends Error {
  readonly status: number;
  readonly code: "invalid_input" | "password_profile_unavailable" | "upstream_error";

  constructor(
    code: PasswordRecoveryError["code"],
    status: number,
    message: string
  ) {
    super(message);
    this.name = "PasswordRecoveryError";
    this.code = code;
    this.status = status;
  }
}

function unavailable(): PasswordRecoveryError {
  return new PasswordRecoveryError(
    "password_profile_unavailable",
    502,
    RECOVERY_UNAVAILABLE_MESSAGE
  );
}

function upstream(): PasswordRecoveryError {
  return new PasswordRecoveryError(
    "upstream_error",
    502,
    RECOVERY_UPSTREAM_MESSAGE
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function nonemptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * The body may contain only `username`. The value is used as supplied.
 * This route does not trim or normalize it. Anything else names a realm,
 * profile, or purpose this operation derives.
 */
export function parsePasswordRecoveryBody(
  body: unknown
): { ok: true; username: string } | { ok: false } {
  if (!isRecord(body)) return { ok: false };
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== "username") return { ok: false };
  if (!nonemptyString(body.username)) return { ok: false };
  return { ok: true, username: body.username };
}

async function discard(response: Response): Promise<void> {
  await response.text().catch(() => "");
}

function passwordProfileUrl(input: {
  host: string;
  realmId: string;
  passwordProfileId: string;
}): string {
  return (
    `${input.host}/v2/authentication-realms/${encodeURIComponent(
      input.realmId
    )}` + `/password-profiles/${encodeURIComponent(input.passwordProfileId)}`
  );
}

/**
 * The configured profile's username rule and whether recovery requests are enabled.
 *
 * `enable_one_time_password_token` is off unless the profile says `true`.
 * A missing profile is a configuration failure, found before any username is sent.
 */
export async function readPasswordProfileRecoverySettings(input: {
  host: string;
  implicitToken: string;
  realmId: string;
  passwordProfileId: string;
}): Promise<{ usernameFormat: "email" | "any" }> {
  const url = passwordProfileUrl(input);

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${input.implicitToken}` },
    });
  } catch {
    throw upstream();
  }

  if (response.status === 404) {
    await discard(response);
    throw unavailable();
  }
  if (!response.ok) {
    await discard(response);
    throw upstream();
  }

  const body = (await response.json().catch(() => null)) as unknown;
  const data = isRecord(body) && isRecord(body.data) ? body.data : null;
  if (!data || data.type !== PASSWORD_PROFILE_TYPE) throw unavailable();
  if (data.enable_one_time_password_token !== true) throw unavailable();
  if (data.username_format !== "email" && data.username_format !== "any") {
    throw unavailable();
  }
  return { usernameFormat: data.username_format };
}

/**
 * Asks Elastic Path to start password recovery for this username.
 *
 * HTTP 201 and 202 are acceptance. Their bodies are discarded: a 201 may
 * carry the one-time password. HTTP 404 is the generic not-found response.
 * The profile was loaded before this call, so that 404 is treated as an
 * unknown username and answered with the same acceptance. HTTP 400 and 422
 * are the spec's validation and constraint failures, not a documented
 * unknown-user result, and stay failures. Any other status, including HTTP
 * 429, stays a failure. No status is logged.
 */
export async function requestResetPasswordOtp(input: {
  host: string;
  implicitToken: string;
  realmId: string;
  passwordProfileId: string;
  username: string;
}): Promise<void> {
  const url = `${passwordProfileUrl(input)}/one-time-password-token-request`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.implicitToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        data: {
          type: OTP_REQUEST_TYPE,
          purpose: "reset_password",
          username: input.username,
        },
      }),
    });
  } catch {
    throw upstream();
  }

  if (
    response.status === 201 ||
    response.status === 202 ||
    response.status === 404
  ) {
    await discard(response);
    return;
  }
  await discard(response);
  throw upstream();
}

export function assertUsernameFormat(
  username: string,
  usernameFormat: "email" | "any"
): void {
  if (usernameFormat === "email" && !EMAIL_USERNAME.test(username)) {
    throw new PasswordRecoveryError(
      "invalid_input",
      400,
      RECOVERY_EMAIL_MESSAGE
    );
  }
}
