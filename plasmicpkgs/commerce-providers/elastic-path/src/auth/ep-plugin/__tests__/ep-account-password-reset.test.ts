import { betterAuth } from "better-auth";
import { getCookieCache } from "better-auth/cookies";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_HOST_ALLOWLIST } from "../../host-allowlist";
import { EP_ACCOUNT_TOKEN_HEADER } from "../envelope";
import { epPlugin } from "../ep-plugin";
import {
  INVALID_RECOVERY_MESSAGE,
  RESET_AFTER_REDEMPTION_MESSAGE,
  RESET_BODY_MESSAGE,
  RESET_REJECTED_MESSAGE,
  RESET_SUPPORT_MESSAGE,
  RESET_UPSTREAM_MESSAGE,
} from "../account-password-reset";
import {
  RECOVERY_EMAIL_MESSAGE,
  RECOVERY_UNAVAILABLE_MESSAGE,
} from "../account-password-recovery";

const SECRET = "x".repeat(48);
const EP_HOST = "https://api.test.elasticpath.com";
const EP_CLIENT_ID = "test-client-id";
const PROFILE = "profile-1";
const OTHER_PROFILE = "profile-2";
const REALM = "realm-1";
const USERNAME = "buyer-login";
const OTHER_USERNAME = "other-login";
const PASSWORD = "Passw0rd!";
const NEW_PASSWORD = "new-secret-must-not-leak";
const MEMBER_ID = "member-1";
const OTHER_MEMBER = "member-2";
const RECORD_ID = "record-1";
const OTP = "otp-secret-must-not-leak";
const LOGIN_TOKEN = "login-account-token-must-not-leak";
const RESET_TOKEN = "reset-account-token-must-not-leak";
const SECOND_TOKEN = "second-account-token-must-not-leak";
const UPSTREAM_DETAIL = "upstream-detail-must-not-leak";

const PROFILE_COLLECTION = `${EP_HOST}/v2/authentication-realms/${REALM}/password-profiles`;
const PROFILE_INFO = `${EP_HOST}/v2/authentication-realms/${REALM}/user-authentication-info/${MEMBER_ID}/user-authentication-password-profile-info`;

let originalFetch: typeof fetch;
let profileBody: Record<string, unknown> | null = null;
let profileStatus = 200;
let redeemStatus = 201;
let redeemBody: unknown = null;
let redeemThrow: Error | null = null;
let infoStatus = 200;
let infoRecords: Record<string, unknown>[] | null = null;
let updateStatus = 200;
let updateThrow: Error | null = null;
let profilesList: { id: string; name?: string }[] | null = null;
let consoleError: ReturnType<typeof vi.spyOn>;
let consoleLog: ReturnType<typeof vi.spyOn>;
let consoleWarn: ReturnType<typeof vi.spyOn>;
let requests: {
  url: string;
  method: string;
  authorization: string | null;
  accountToken: string | null;
  body: unknown;
}[];

function headerValue(
  headers: HeadersInit | undefined,
  name: string
): string | null {
  if (!headers) return null;
  if (headers instanceof Headers) return headers.get(name);
  if (Array.isArray(headers)) {
    const found = headers.find(
      ([key]) => key.toLowerCase() === name.toLowerCase()
    );
    return found ? found[1] : null;
  }
  const record = headers as Record<string, string>;
  return record[name] ?? record[name.toLowerCase()] ?? null;
}

function jsonBody(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function requestParts(url: any, init: any = {}) {
  if (typeof Request !== "undefined" && url instanceof Request) {
    return {
      u: url.url,
      method: url.method,
      headers: url.headers,
      body: jsonBody(await url.clone().text()),
    };
  }
  return {
    u: String(url),
    method: init.method ?? "GET",
    headers: init.headers,
    body: jsonBody(typeof init.body === "string" ? init.body : ""),
  };
}

function profileDocument(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    data: {
      id: PROFILE,
      type: "password_profile",
      name: "Customers",
      username_format: "any",
      enable_one_time_password_token: true,
      ...overrides,
    },
  };
}

function passwordRecord(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id: RECORD_ID,
    type: "user_authentication_password_profile_info",
    username: USERNAME,
    password_profile_id: PROFILE,
    ...overrides,
  };
}

function tokenEntry(token: string, accountId = "acct-north") {
  return {
    account_id: accountId,
    account_name: "Acme North",
    token,
    type: "account_management_authentication_token",
    expires: new Date(Date.now() + 86400_000).toISOString(),
  };
}

function redeemDocument(overrides?: {
  memberId?: unknown;
  entries?: unknown[];
  total?: number;
}) {
  return {
    meta: {
      account_member_id:
        overrides && "memberId" in overrides ? overrides.memberId : MEMBER_ID,
      results: { total: overrides?.total ?? overrides?.entries?.length ?? 1 },
    },
    data: overrides?.entries ?? [tokenEntry(RESET_TOKEN)],
  };
}

function installFetch() {
  requests = [];
  globalThis.fetch = vi.fn(async (url: any, init: any = {}) => {
    const request = await requestParts(url, init);
    const u = request.u.split("?")[0];
    requests.push({
      url: request.u,
      method: request.method,
      authorization: headerValue(request.headers, "Authorization"),
      accountToken: headerValue(request.headers, EP_ACCOUNT_TOKEN_HEADER),
      body: request.body,
    });
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      });

    if (u === `${EP_HOST}/oauth/access_token`) {
      return json({
        access_token: "anon-token",
        token_type: "Bearer",
        expires: Math.floor(Date.now() / 1000) + 3600,
        expires_in: 3600,
      });
    }
    if (u === `${EP_HOST}/v2/settings/account-authentication`) {
      return json({
        data: {
          relationships: { authentication_realm: { data: { id: REALM } } },
        },
      });
    }
    if (u === PROFILE_COLLECTION) {
      const found = profilesList ?? [{ id: PROFILE, name: "Customers" }];
      return json({ data: found });
    }
    if (u === `${PROFILE_COLLECTION}/${PROFILE}`) {
      if (profileStatus !== 200) {
        return json(
          { errors: [{ title: "hidden", detail: UPSTREAM_DETAIL }] },
          profileStatus
        );
      }
      return json(profileBody ?? profileDocument());
    }
    if (u.includes("/user-authentication-password-profile-info")) {
      if (request.method === "PUT") {
        if (updateThrow) throw updateThrow;
        if (updateStatus !== 200) {
          return json(
            { errors: [{ detail: UPSTREAM_DETAIL, title: "rejected" }] },
            updateStatus
          );
        }
        return json({
          data: {
            id: RECORD_ID,
            type: "user_authentication_password_profile_info",
          },
        });
      }
      if (infoStatus !== 200) {
        return json(
          { errors: [{ detail: UPSTREAM_DETAIL, title: "hidden" }] },
          infoStatus
        );
      }
      return json({ data: infoRecords ?? [passwordRecord()] });
    }
    if (u.startsWith(`${EP_HOST}/v2/account-members/tokens`)) {
      const mechanism = (request.body as any)?.data?.authentication_mechanism;
      if (mechanism === "passwordless") {
        if (redeemThrow) throw redeemThrow;
        return json(redeemBody ?? redeemDocument(), redeemStatus);
      }
      return json(redeemDocument({ entries: [tokenEntry(LOGIN_TOKEN)] }), 201);
    }
    throw new Error(`Unexpected URL: ${u}`);
  }) as any;
}

beforeEach(() => {
  originalFetch = globalThis.fetch;
  profileBody = null;
  profileStatus = 200;
  redeemStatus = 201;
  redeemBody = null;
  redeemThrow = null;
  infoStatus = 200;
  infoRecords = null;
  updateStatus = 200;
  updateThrow = null;
  profilesList = null;
  installFetch();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
  consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function buildAuth(options: { passwordProfileId?: string } = {}) {
  return betterAuth({
    secret: SECRET,
    baseURL: "http://localhost:3000",
    plugins: [
      epPlugin({
        hostAllowlist: DEFAULT_HOST_ALLOWLIST,
        clientId: EP_CLIENT_ID,
        host: EP_HOST,
        passwordProfileId:
          "passwordProfileId" in options ? options.passwordProfileId : PROFILE,
      }),
    ],
    session: {
      cookieCache: { enabled: true, strategy: "jwe", refreshCache: true },
    },
  } as any);
}

function mergeCookies(prior: string, res: Response): string {
  const map = new Map<string, string>();
  for (const part of prior.split(";")) {
    const head = part.trim();
    const eq = head.indexOf("=");
    if (eq < 0) continue;
    map.set(head.slice(0, eq).trim(), head.slice(eq + 1).trim());
  }
  res.headers.forEach((v: string, k: string) => {
    if (k.toLowerCase() !== "set-cookie") return;
    const head = v.split(";")[0];
    const eq = head.indexOf("=");
    if (eq < 0) return;
    map.set(head.slice(0, eq).trim(), head.slice(eq + 1).trim());
  });
  return [...map.entries()].map(([n, v]) => `${n}=${v}`).join("; ");
}

async function anonymous(auth: any) {
  const res = await auth.api.epAnonymous({
    body: {},
    headers: new Headers(),
    asResponse: true,
  });
  return mergeCookies("", res);
}

async function signIn(auth: any, cookies: string) {
  const res = await auth.api.epAccountLogin({
    body: { username: USERNAME, password: PASSWORD },
    headers: new Headers({ cookie: cookies }),
    asResponse: true,
  });
  return mergeCookies(cookies, res);
}

async function reset(auth: any, cookies: string, body: unknown) {
  const res = await auth.api.epAccountResetPassword({
    body,
    headers: new Headers({ cookie: cookies }),
    asResponse: true,
  });
  return { res, cookies: mergeCookies(cookies, res), body: await res.json() };
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    username: USERNAME,
    recoveryToken: OTP,
    newPassword: NEW_PASSWORD,
    ...overrides,
  };
}

function redeemCalls() {
  return requests.filter((request) => {
    const body = request.body as any;
    return (
      request.url.includes("/v2/account-members/tokens") &&
      body?.data?.authentication_mechanism === "passwordless"
    );
  });
}

function profileReads() {
  return requests.filter(
    (request) =>
      request.url.includes("/user-authentication-password-profile-info") &&
      request.method !== "PUT"
  );
}

function updateCalls() {
  return requests.filter(
    (request) =>
      request.url.includes("/user-authentication-password-profile-info") &&
      request.method === "PUT"
  );
}

function loggedText(): string {
  return [consoleError, consoleLog, consoleWarn]
    .flatMap((spy) => spy.mock.calls.flat().map((part) => String(part)))
    .join("\n");
}

function expectNoSecrets(body: unknown) {
  const text = `${JSON.stringify(body)}\n${loggedText()}`;
  for (const secret of [
    OTP,
    NEW_PASSWORD,
    PASSWORD,
    LOGIN_TOKEN,
    RESET_TOKEN,
    SECOND_TOKEN,
    UPSTREAM_DETAIL,
    MEMBER_ID,
    RECORD_ID,
    USERNAME,
  ]) {
    expect(text).not.toContain(secret);
  }
}

async function sessionOf(cookies: string) {
  const cached = await getCookieCache(new Headers({ cookie: cookies }), {
    secret: SECRET,
    strategy: "jwe",
    isSecure: false,
  } as any);
  return (cached as any).session;
}

describe("resetting a password with a recovery token", () => {
  it("refuses when there is no session, before the body is validated", async () => {
    const auth = buildAuth();
    requests.length = 0;
    const { res, body } = await reset(auth, "", payload({ username: "" }));
    expect(res.status).toBe(401);
    expect(body.code).toBe("no_session");
    expect(requests.filter((request) => request.url.startsWith(EP_HOST))).toEqual(
      []
    );
  });

  it("rejects a body that is not exactly the three nonempty strings", async () => {
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    for (const candidate of [
      {},
      { username: USERNAME, recoveryToken: OTP },
      { username: "", recoveryToken: OTP, newPassword: NEW_PASSWORD },
      { username: USERNAME, recoveryToken: "", newPassword: NEW_PASSWORD },
      { username: USERNAME, recoveryToken: OTP, newPassword: "" },
      { ...payload(), confirmPassword: NEW_PASSWORD },
      { ...payload(), memberId: MEMBER_ID },
      { ...payload(), passwordProfileId: PROFILE },
    ]) {
      requests.length = 0;
      const { res, body } = await reset(auth, cookies, candidate);
      expect(res.status).toBe(400);
      expect(body).toMatchObject({
        code: "invalid_input",
        message: RESET_BODY_MESSAGE,
      });
      expect(redeemCalls()).toEqual([]);
    }
  });

  it("redeems the token and updates the matching password profile", async () => {
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    requests.length = 0;
    const { res, cookies: returned, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(200);
    expect(body).toEqual({});
    expect(returned).toBe(cookies);
    expect(redeemCalls()).toHaveLength(1);
    expect(redeemCalls()[0].body).toEqual({
      data: {
        type: "account_management_authentication_token",
        authentication_mechanism: "passwordless",
        password_profile_id: PROFILE,
        username: USERNAME,
        one_time_password_token: OTP,
      },
    });
    expect(redeemCalls()[0].authorization).toBe("Bearer anon-token");
    expect(redeemCalls()[0].accountToken).toBeNull();
    expect(profileReads()).toHaveLength(1);
    expect(profileReads()[0].accountToken).toBe(RESET_TOKEN);
    expect(profileReads()[0].url.split("?")[0]).toBe(PROFILE_INFO);
    expect(updateCalls()).toHaveLength(1);
    expect(updateCalls()[0].accountToken).toBe(RESET_TOKEN);
    expect(updateCalls()[0].url.split("?")[0]).toBe(`${PROFILE_INFO}/${RECORD_ID}`);
    expect((updateCalls()[0].body as any).data).toMatchObject({
      id: RECORD_ID,
      type: "user_authentication_password_profile_info",
      password: NEW_PASSWORD,
    });
    expectNoSecrets(body);
    const session = await sessionOf(returned);
    expect(session.epMemberId).toBeFalsy();
    expect(session.epAccount).toBeFalsy();
  });

  it("leaves an existing signed-in session unchanged", async () => {
    const auth = buildAuth();
    let cookies = await anonymous(auth);
    cookies = await signIn(auth, cookies);
    const before = await sessionOf(cookies);
    expect(before.epMemberId).toBe(MEMBER_ID);
    expect(before.epAccount.token).toBe(LOGIN_TOKEN);
    requests.length = 0;
    const { res, cookies: returned, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(200);
    expect(body).toEqual({});
    expect(returned).toBe(cookies);
    const after = await sessionOf(returned);
    expect(after.epMemberId).toBe(MEMBER_ID);
    expect(after.epAccount.token).toBe(LOGIN_TOKEN);
    expect(after.epAccount.token).not.toBe(RESET_TOKEN);
    expect(JSON.stringify(after)).not.toContain(RESET_TOKEN);
    expect(JSON.stringify(after)).not.toContain(OTP);
    expect(JSON.stringify(after)).not.toContain(NEW_PASSWORD);
  });

  it("uses the first account token when redemption returns several", async () => {
    redeemBody = redeemDocument({
      entries: [tokenEntry(RESET_TOKEN, "acct-1"), tokenEntry(SECOND_TOKEN, "acct-2")],
      total: 2,
    });
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    requests.length = 0;
    const { res } = await reset(auth, cookies, payload());
    expect(res.status).toBe(200);
    expect(profileReads()[0].accountToken).toBe(RESET_TOKEN);
    expect(updateCalls()[0].accountToken).toBe(RESET_TOKEN);
    expect(JSON.stringify(updateCalls())).not.toContain(SECOND_TOKEN);
  });

  it.each([400, 404, 409, 410, 422])(
    "maps redemption HTTP %s to invalid recovery and does not update",
    async (status) => {
      redeemStatus = status;
      redeemBody = { errors: [{ detail: UPSTREAM_DETAIL }] };
      const auth = buildAuth();
      const cookies = await anonymous(auth);
      requests.length = 0;
      const { res, body } = await reset(auth, cookies, payload());
      expect(res.status).toBe(400);
      expect(body).toMatchObject({
        code: "invalid_recovery",
        message: INVALID_RECOVERY_MESSAGE,
      });
      expect(profileReads()).toEqual([]);
      expect(updateCalls()).toEqual([]);
      expectNoSecrets(body);
    }
  );

  it.each([401, 403])(
    "maps redemption HTTP %s to upstream and does not update",
    async (status) => {
      redeemStatus = status;
      redeemBody = { errors: [{ detail: UPSTREAM_DETAIL }] };
      const auth = buildAuth();
      const cookies = await anonymous(auth);
      requests.length = 0;
      const { res, body } = await reset(auth, cookies, payload());
      expect(res.status).toBe(502);
      expect(body).toMatchObject({
        code: "upstream_error",
        message: RESET_UPSTREAM_MESSAGE,
      });
      expect(body.message).not.toBe(INVALID_RECOVERY_MESSAGE);
      expect(profileReads()).toEqual([]);
      expect(updateCalls()).toEqual([]);
      expect(redeemCalls()).toHaveLength(1);
      expectNoSecrets(body);
    }
  );

  it("maps an unexpected redemption status to a failure that asks for a new link", async () => {
    redeemStatus = 500;
    redeemBody = { errors: [{ detail: UPSTREAM_DETAIL }] };
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "upstream_error",
      message: RESET_AFTER_REDEMPTION_MESSAGE,
    });
    expect(updateCalls()).toEqual([]);
    expectNoSecrets(body);
  });

  it("does not update when redemption names no account token", async () => {
    redeemBody = redeemDocument({ entries: [], total: 0 });
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    requests.length = 0;
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "password_profile_unavailable",
      message: RESET_SUPPORT_MESSAGE,
    });
    expect(body.message).not.toContain("recovery link");
    expect(JSON.stringify(body)).not.toContain("account");
    expect(redeemCalls()).toHaveLength(1);
    expect(updateCalls()).toEqual([]);
    expectNoSecrets(body);
  });

  it("does not update when redemption names no member", async () => {
    redeemBody = redeemDocument({ memberId: "", entries: [tokenEntry(RESET_TOKEN)] });
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(502);
    expect(body.code).toBe("upstream_error");
    expect(body.message).toBe(RESET_AFTER_REDEMPTION_MESSAGE);
    expect(updateCalls()).toEqual([]);
    expectNoSecrets(body);
  });

  it("hides a username mismatch and does not update", async () => {
    infoRecords = [passwordRecord({ username: OTHER_USERNAME })];
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    requests.length = 0;
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(400);
    expect(body).toMatchObject({
      code: "invalid_recovery",
      message: INVALID_RECOVERY_MESSAGE,
    });
    expect(profileReads()).toHaveLength(1);
    expect(updateCalls()).toEqual([]);
    expect(JSON.stringify(body)).not.toContain(OTHER_USERNAME);
    expectNoSecrets(body);
  });

  it("hides a member mismatch and does not update", async () => {
    infoRecords = [
      passwordRecord({
        relationships: {
          user_authentication_info: { data: { id: OTHER_MEMBER } },
        },
      }),
    ];
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(400);
    expect(body.code).toBe("invalid_recovery");
    expect(updateCalls()).toEqual([]);
    expect(JSON.stringify(body)).not.toContain(OTHER_MEMBER);
    expectNoSecrets(body);
  });

  it.each([400, 422])(
    "maps password update HTTP %s to a rejected password after redemption",
    async (status) => {
      updateStatus = status;
      const auth = buildAuth();
      const cookies = await anonymous(auth);
      requests.length = 0;
      const { res, body } = await reset(auth, cookies, payload());
      expect(res.status).toBe(400);
      expect(body).toMatchObject({
        code: "password_rejected",
        message: RESET_REJECTED_MESSAGE,
      });
      expect(redeemCalls()).toHaveLength(1);
      expect(updateCalls()).toHaveLength(1);
      expectNoSecrets(body);
    }
  );

  it("maps a later password-update failure to a new-link error and does not redeem again", async () => {
    updateStatus = 500;
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    requests.length = 0;
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "upstream_error",
      message: RESET_AFTER_REDEMPTION_MESSAGE,
    });
    expect(redeemCalls()).toHaveLength(1);
    expect(updateCalls().length).toBeGreaterThan(0);
    expectNoSecrets(body);
  });

  it("hides a password-update transport error", async () => {
    updateThrow = new Error(`socket down ${NEW_PASSWORD} ${RESET_TOKEN} ${OTP}`);
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    consoleError.mockClear();
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(502);
    expect(body.message).toBe(RESET_AFTER_REDEMPTION_MESSAGE);
    expectNoSecrets(body);
  });

  it("maps a redemption transport failure to a new-link error and does not redeem again", async () => {
    redeemThrow = new Error(`socket down ${OTP} ${NEW_PASSWORD}`);
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    requests.length = 0;
    consoleError.mockClear();
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "upstream_error",
      message: RESET_AFTER_REDEMPTION_MESSAGE,
    });
    expect(redeemCalls()).toHaveLength(1);
    expect(profileReads()).toEqual([]);
    expect(updateCalls()).toEqual([]);
    expectNoSecrets(body);
  });

  it("maps a profile read failure after redemption to a new-link error", async () => {
    infoStatus = 500;
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    requests.length = 0;
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "upstream_error",
      message: RESET_AFTER_REDEMPTION_MESSAGE,
    });
    expect(redeemCalls()).toHaveLength(1);
    expect(profileReads()).toHaveLength(1);
    expect(updateCalls()).toEqual([]);
    expectNoSecrets(body);
  });

  it("rejects an email-format username before redemption", async () => {
    profileBody = profileDocument({ username_format: "email" });
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    requests.length = 0;
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(400);
    expect(body).toMatchObject({
      code: "invalid_input",
      message: RECOVERY_EMAIL_MESSAGE,
    });
    expect(redeemCalls()).toEqual([]);
  });

  it("does not redeem when one-time passwords are disabled", async () => {
    profileBody = profileDocument({ enable_one_time_password_token: false });
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "password_profile_unavailable",
      message: RECOVERY_UNAVAILABLE_MESSAGE,
    });
    expect(body.message).not.toBe(RESET_AFTER_REDEMPTION_MESSAGE);
    expect(redeemCalls()).toEqual([]);
  });

  it("does not redeem when the realm has several profiles and none is configured", async () => {
    profilesList = [
      { id: PROFILE, name: "Customers" },
      { id: OTHER_PROFILE, name: "Staff" },
    ];
    const auth = buildAuth({ passwordProfileId: undefined });
    const cookies = await anonymous(auth);
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "password_profile_unavailable",
      message: RECOVERY_UNAVAILABLE_MESSAGE,
    });
    expect(JSON.stringify(body)).not.toContain(PROFILE);
    expect(JSON.stringify(body)).not.toContain(OTHER_PROFILE);
    expect(redeemCalls()).toEqual([]);
  });

  it("reports a settings failure before redemption as a retryable upstream error", async () => {
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    requests.length = 0;
    globalThis.fetch = vi.fn(async (url: any, init: any = {}) => {
      const request = await requestParts(url, init);
      const u = request.u.split("?")[0];
      if (u === `${EP_HOST}/v2/settings/account-authentication`) {
        return new Response(
          JSON.stringify({ errors: [{ detail: UPSTREAM_DETAIL }] }),
          { status: 503 }
        );
      }
      throw new Error(`Unexpected URL: ${u}`);
    }) as any;
    const { res, body } = await reset(auth, cookies, payload());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "upstream_error",
      message: RESET_UPSTREAM_MESSAGE,
    });
    expect(JSON.stringify(body)).not.toContain(UPSTREAM_DETAIL);
    expect(body.message).not.toBe(RESET_AFTER_REDEMPTION_MESSAGE);
  });
});
