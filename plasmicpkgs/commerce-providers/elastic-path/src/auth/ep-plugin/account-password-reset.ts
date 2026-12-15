/**
 * Password reset.
 *
 * The browser sends a username, a recovery one-time password, and a new
 * password. The realm and password profile come from the store. Redemption
 * mints an account-management token that this module uses for the profile
 * read and the password update, then drops. That token is not written onto
 * the shopper session.
 *
 * A redemption that returns HTTP 201 may already have consumed the one-time
 * password. A later failure does not try to use it again.
 */
import {
  AccountPasswordError,
  readMatchingPasswordProfileInfo,
  updateAccountMemberPassword,
} from "./account-password";
import {
  PasswordRecoveryError,
  RECOVERY_EMAIL_MESSAGE,
  RECOVERY_UNAVAILABLE_MESSAGE,
  assertUsernameFormat,
  readPasswordProfileRecoverySettings,
} from "./account-password-recovery";

export const RESET_BODY_MESSAGE =
  "Body must include { username, recoveryToken, newPassword }.";
export const INVALID_RECOVERY_MESSAGE =
  "This recovery link is invalid or has expired.";
export const RESET_REJECTED_MESSAGE =
  "The new password was rejected. Request a new recovery link and try again.";
export const RESET_UPSTREAM_MESSAGE =
  "The password could not be reset. Please try again.";
export const RESET_AFTER_REDEMPTION_MESSAGE =
  "The password could not be reset. Request a new recovery link and try again.";
export const RESET_SUPPORT_MESSAGE =
  "The password could not be reset. Contact the store for help.";

const INVALID_REDEMPTION_STATUSES = new Set([400, 404, 409, 410, 422]);

export class PasswordResetError extends Error {
  readonly status: number;
  readonly code:
    | "invalid_input"
    | "invalid_recovery"
    | "password_rejected"
    | "password_profile_unavailable"
    | "upstream_error";

  constructor(
    code: PasswordResetError["code"],
    status: number,
    message: string
  ) {
    super(message);
    this.name = "PasswordResetError";
    this.code = code;
    this.status = status;
  }
}

function invalidRecovery(): PasswordResetError {
  return new PasswordResetError(
    "invalid_recovery",
    400,
    INVALID_RECOVERY_MESSAGE
  );
}

function upstreamBefore(): PasswordResetError {
  return new PasswordResetError("upstream_error", 502, RESET_UPSTREAM_MESSAGE);
}

function upstreamAfter(): PasswordResetError {
  return new PasswordResetError(
    "upstream_error",
    502,
    RESET_AFTER_REDEMPTION_MESSAGE
  );
}

function unavailableBefore(): PasswordResetError {
  return new PasswordResetError(
    "password_profile_unavailable",
    502,
    RECOVERY_UNAVAILABLE_MESSAGE
  );
}

function unavailableAfter(): PasswordResetError {
  return new PasswordResetError(
    "password_profile_unavailable",
    502,
    RESET_AFTER_REDEMPTION_MESSAGE
  );
}

function noAccountToken(): PasswordResetError {
  return new PasswordResetError(
    "password_profile_unavailable",
    502,
    RESET_SUPPORT_MESSAGE
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function nonemptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * The body may contain only `username`, `recoveryToken`, and `newPassword`.
 * The values are used as supplied. This route does not trim or normalize
 * them. Anything else names an identity this operation derives.
 */
export function parseResetPasswordBody(
  body: unknown
):
  | {
      ok: true;
      username: string;
      recoveryToken: string;
      newPassword: string;
    }
  | { ok: false } {
  if (!isRecord(body)) return { ok: false };
  const keys = Object.keys(body);
  if (
    keys.length !== 3 ||
    !keys.includes("username") ||
    !keys.includes("recoveryToken") ||
    !keys.includes("newPassword")
  ) {
    return { ok: false };
  }
  if (
    !nonemptyString(body.username) ||
    !nonemptyString(body.recoveryToken) ||
    !nonemptyString(body.newPassword)
  ) {
    return { ok: false };
  }
  return {
    ok: true,
    username: body.username,
    recoveryToken: body.recoveryToken,
    newPassword: body.newPassword,
  };
}

async function discard(response: Response): Promise<void> {
  await response.text().catch(() => "");
}

function beforeRedemption(err: unknown): PasswordResetError {
  if (err instanceof PasswordRecoveryError) {
    if (err.code === "invalid_input") {
      return new PasswordResetError("invalid_input", 400, RECOVERY_EMAIL_MESSAGE);
    }
    if (err.code === "password_profile_unavailable") return unavailableBefore();
    return upstreamBefore();
  }
  return upstreamBefore();
}

/**
 * Redeems the recovery one-time password.
 *
 * HTTP 201 is acceptance. The account-management token in that body is
 * returned to the caller and is not logged. HTTP 400, 404, 409, 410, and
 * 422 are the same invalid-recovery result. HTTP 401 and 403 are an upstream
 * failure: those statuses are not a rejected code. A 201 that names no
 * member, or no usable account-management token, has already been accepted
 * by Elastic Path, so it is not reported as an invalid link. No usable
 * token asks the shopper to contact the store. Another recovery link does
 * not add an organisation.
 */
export async function redeemRecoveryToken(input: {
  host: string;
  implicitToken: string;
  passwordProfileId: string;
  username: string;
  recoveryToken: string;
}): Promise<{ memberId: string; accountToken: string }> {
  let response: Response;
  try {
    response = await fetch(`${input.host}/v2/account-members/tokens`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.implicitToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        data: {
          type: "account_management_authentication_token",
          authentication_mechanism: "passwordless",
          password_profile_id: input.passwordProfileId,
          username: input.username,
          one_time_password_token: input.recoveryToken,
        },
      }),
    });
  } catch {
    throw upstreamAfter();
  }

  if (INVALID_REDEMPTION_STATUSES.has(response.status)) {
    await discard(response);
    throw invalidRecovery();
  }
  if (response.status === 401 || response.status === 403) {
    await discard(response);
    throw upstreamBefore();
  }
  if (response.status !== 201) {
    await discard(response);
    throw upstreamAfter();
  }

  const body = (await response.json().catch(() => null)) as {
    data?: unknown;
    meta?: { account_member_id?: unknown };
  } | null;
  const memberId = body?.meta?.account_member_id;
  const entries = body && Array.isArray(body.data) ? body.data : [];
  let accountToken = "";
  for (const entry of entries) {
    if (!isRecord(entry) || !nonemptyString(entry.token)) continue;
    accountToken = entry.token;
    break;
  }
  if (body) body.data = null;

  if (!nonemptyString(memberId)) throw upstreamAfter();
  if (!accountToken) throw noAccountToken();
  return { memberId, accountToken };
}

/**
 * Redeems the recovery token, checks the password-profile username, and
 * updates the password. Does not sign the shopper in.
 */
export async function resetPasswordWithRecoveryToken(input: {
  host: string;
  clientId: string;
  implicitToken: string;
  realmId: string;
  passwordProfileId: string;
  username: string;
  recoveryToken: string;
  newPassword: string;
}): Promise<void> {
  let settings: { usernameFormat: "email" | "any" };
  try {
    settings = await readPasswordProfileRecoverySettings({
      host: input.host,
      implicitToken: input.implicitToken,
      realmId: input.realmId,
      passwordProfileId: input.passwordProfileId,
    });
    assertUsernameFormat(input.username, settings.usernameFormat);
  } catch (err) {
    throw beforeRedemption(err);
  }

  const redeemed = await redeemRecoveryToken({
    host: input.host,
    implicitToken: input.implicitToken,
    passwordProfileId: input.passwordProfileId,
    username: input.username,
    recoveryToken: input.recoveryToken,
  });

  let record: { id: string; username: string; relatedMemberId: string };
  try {
    record = await readMatchingPasswordProfileInfo({
      host: input.host,
      implicitToken: input.implicitToken,
      accountToken: redeemed.accountToken,
      realmId: input.realmId,
      memberId: redeemed.memberId,
      passwordProfileId: input.passwordProfileId,
    });
  } catch (err) {
    if (
      err instanceof AccountPasswordError &&
      err.code === "password_profile_unavailable"
    ) {
      throw unavailableAfter();
    }
    throw upstreamAfter();
  }

  if (
    (record.relatedMemberId && record.relatedMemberId !== redeemed.memberId) ||
    record.username !== input.username
  ) {
    throw invalidRecovery();
  }

  try {
    await updateAccountMemberPassword({
      host: input.host,
      clientId: input.clientId,
      implicitToken: input.implicitToken,
      accountToken: redeemed.accountToken,
      realmId: input.realmId,
      memberId: redeemed.memberId,
      passwordProfileInfoId: record.id,
      newPassword: input.newPassword,
    });
  } catch (err) {
    if (
      err instanceof AccountPasswordError &&
      err.code === "password_rejected"
    ) {
      throw new PasswordResetError(
        "password_rejected",
        400,
        RESET_REJECTED_MESSAGE
      );
    }
    throw upstreamAfter();
  }
}
