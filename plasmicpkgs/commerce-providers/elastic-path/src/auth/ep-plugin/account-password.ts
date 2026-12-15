/**
 * Authenticated password change.
 *
 * The browser sends the two passwords. The member, username, realm, and
 * password-profile record come from the session and the store. Verification
 * mints an account-management token that this module reads only for
 * `meta.account_member_id` and then drops.
 */
import { updatePasswordProfileInfo } from "@epcc-sdk/sdks-shopper";
import { buildFixedTokenEpClient } from "../../ep-server-functions/fixed-token-ep-client";
import { EP_ACCOUNT_TOKEN_HEADER, accountTokenHeaders } from "./envelope";

export const CHANGE_PASSWORD_BODY_MESSAGE =
  "Body must include { currentPassword, newPassword }.";
export const CURRENT_PASSWORD_INVALID_MESSAGE =
  "The current password is incorrect.";
export const PASSWORD_REJECTED_MESSAGE = "The new password was rejected.";
export const PASSWORD_PROFILE_UNAVAILABLE_MESSAGE =
  "Password sign-in is not available for this account.";
export const PASSWORD_UPSTREAM_MESSAGE =
  "The password could not be changed. Please try again.";

const PASSWORD_PROFILE_INFO_TYPE = "user_authentication_password_profile_info";

export class AccountPasswordError extends Error {
  readonly status: number;
  readonly code:
    | "current_password_invalid"
    | "password_rejected"
    | "password_profile_unavailable"
    | "upstream_error";

  constructor(
    code: AccountPasswordError["code"],
    status: number,
    message: string
  ) {
    super(message);
    this.name = "AccountPasswordError";
    this.code = code;
    this.status = status;
  }
}

function unavailable(): AccountPasswordError {
  return new AccountPasswordError(
    "password_profile_unavailable",
    502,
    PASSWORD_PROFILE_UNAVAILABLE_MESSAGE
  );
}

function upstream(): AccountPasswordError {
  return new AccountPasswordError(
    "upstream_error",
    502,
    PASSWORD_UPSTREAM_MESSAGE
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function nonemptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * `identity.changePassword()` may send only the two passwords, untrimmed.
 * Anything else names an identity this operation derives itself.
 */
export function parseChangePasswordBody(
  body: unknown
): { ok: true; currentPassword: string; newPassword: string } | { ok: false } {
  if (!isRecord(body)) return { ok: false };
  const keys = Object.keys(body);
  if (
    keys.length !== 2 ||
    !keys.includes("currentPassword") ||
    !keys.includes("newPassword")
  ) {
    return { ok: false };
  }
  if (
    !nonemptyString(body.currentPassword) ||
    !nonemptyString(body.newPassword)
  ) {
    return { ok: false };
  }
  return {
    ok: true,
    currentPassword: body.currentPassword,
    newPassword: body.newPassword,
  };
}

function indicatesAnotherPage(
  body: Record<string, unknown>,
  rowCount: number
): boolean {
  const links = isRecord(body.links) ? body.links : null;
  if (nonemptyString(links?.next)) return true;
  const meta = isRecord(body.meta) ? body.meta : null;
  const results = meta && isRecord(meta.results) ? meta.results : null;
  if (
    typeof results?.total === "number" &&
    Number.isFinite(results.total) &&
    results.total > rowCount
  ) {
    return true;
  }
  const page = meta && isRecord(meta.page) ? meta.page : null;
  return (
    typeof page?.total === "number" &&
    Number.isFinite(page.total) &&
    page.total > 1
  );
}

/**
 * The one password-profile record for the configured profile.
 *
 * Matching is by `password_profile_id` before the record's own fields are
 * checked, so a second malformed row for the same profile is still ambiguous.
 * A list that names another page is refused whole.
 */
export async function readMatchingPasswordProfileInfo(input: {
  host: string;
  implicitToken: string;
  accountToken: string;
  realmId: string;
  memberId: string;
  passwordProfileId: string;
}): Promise<{ id: string; username: string; relatedMemberId: string }> {
  const url =
    `${input.host}/v2/authentication-realms/${encodeURIComponent(
      input.realmId
    )}` +
    `/user-authentication-info/${encodeURIComponent(input.memberId)}` +
    "/user-authentication-password-profile-info";

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${input.implicitToken}`,
        ...accountTokenHeaders({ accountToken: input.accountToken }),
      },
    });
  } catch {
    throw upstream();
  }

  if (!response.ok) {
    await response.text().catch(() => "");
    throw upstream();
  }

  const body = (await response.json().catch(() => null)) as unknown;
  if (!isRecord(body) || !Array.isArray(body.data)) throw unavailable();
  if (indicatesAnotherPage(body, body.data.length)) throw unavailable();

  const matching = body.data.filter(
    (row) =>
      isRecord(row) && row.password_profile_id === input.passwordProfileId
  );
  if (matching.length !== 1) throw unavailable();

  const record = matching[0] as Record<string, unknown>;
  if (record.type !== PASSWORD_PROFILE_INFO_TYPE) throw unavailable();
  if (!nonemptyString(record.id) || !nonemptyString(record.username)) {
    throw unavailable();
  }
  const relationships = isRecord(record.relationships)
    ? record.relationships
    : null;
  const userAuthenticationInfo =
    relationships && isRecord(relationships.user_authentication_info)
      ? relationships.user_authentication_info
      : null;
  const related = userAuthenticationInfo && isRecord(userAuthenticationInfo.data)
    ? userAuthenticationInfo.data
    : null;
  const relatedMemberId =
    related && nonemptyString(related.id) ? related.id : "";
  return {
    id: record.id,
    username: record.username,
    relatedMemberId,
  };
}

/**
 * Checks the current password without keeping the token the call mints.
 *
 * HTTP 400 is Elastic Path's invalid-credential response. Any other failure,
 * including a 201 that names no member, is an upstream failure. A 201 that
 * names a different member is refused with the same public invalid-password
 * result, which does not include that member's id.
 */
export async function verifyAccountMemberPassword(input: {
  host: string;
  implicitToken: string;
  username: string;
  passwordProfileId: string;
  currentPassword: string;
  memberId: string;
}): Promise<void> {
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
          authentication_mechanism: "password",
          password_profile_id: input.passwordProfileId,
          username: input.username,
          password: input.currentPassword,
        },
      }),
    });
  } catch {
    throw upstream();
  }

  if (response.status === 400) {
    await response.text().catch(() => "");
    throw new AccountPasswordError(
      "current_password_invalid",
      401,
      CURRENT_PASSWORD_INVALID_MESSAGE
    );
  }
  if (response.status !== 201) {
    await response.text().catch(() => "");
    throw upstream();
  }

  const body = (await response.json().catch(() => null)) as {
    meta?: { account_member_id?: unknown };
  } | null;
  const memberId = body?.meta?.account_member_id;
  if (!nonemptyString(memberId)) throw upstream();
  if (memberId !== input.memberId) {
    throw new AccountPasswordError(
      "current_password_invalid",
      401,
      CURRENT_PASSWORD_INVALID_MESSAGE
    );
  }
}

export async function updateAccountMemberPassword(input: {
  host: string;
  clientId: string;
  implicitToken: string;
  accountToken: string;
  realmId: string;
  memberId: string;
  passwordProfileInfoId: string;
  newPassword: string;
}): Promise<void> {
  const client = buildFixedTokenEpClient({
    host: input.host,
    clientId: input.clientId,
    token: input.implicitToken,
  });

  let result: Awaited<ReturnType<typeof updatePasswordProfileInfo>>;
  try {
    result = await updatePasswordProfileInfo({
      client,
      path: {
        realmId: input.realmId,
        userAuthInfoId: input.memberId,
        passwordProfileInfoId: input.passwordProfileInfoId,
      },
      body: {
        data: {
          id: input.passwordProfileInfoId,
          type: PASSWORD_PROFILE_INFO_TYPE,
          password: input.newPassword,
        },
      },
      headers: { [EP_ACCOUNT_TOKEN_HEADER]: input.accountToken },
    });
  } catch {
    throw upstream();
  }

  if (!result.response) throw upstream();
  // Live-tested contract: the password-profile update succeeds only on HTTP 200.
  if (result.response.status === 200) return;
  await result.response.text?.().catch(() => "");
  if (result.response.status === 400 || result.response.status === 422) {
    throw new AccountPasswordError(
      "password_rejected",
      400,
      PASSWORD_REJECTED_MESSAGE
    );
  }
  throw upstream();
}
