import { betterAuth } from "better-auth";
import { getCookieCache, setCookieCache } from "better-auth/cookies";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_HOST_ALLOWLIST } from "../../host-allowlist";
import { EP_ACCOUNT_TOKEN_HEADER } from "../envelope";
import { epPlugin } from "../ep-plugin";

const SECRET = "x".repeat(48);
const EP_HOST = "https://api.test.elasticpath.com";
const EP_CLIENT_ID = "test-client-id";
const PROFILE = "profile-1";
const USERNAME = "buyer-login";
const PASSWORD = "Passw0rd!";
const MEMBER_ID = "member-1";
const RECORD_ID = "password-info-1";
const REALM = "realm-1";
const NEW_PASSWORD = "N3w-password!";
const VERIFICATION_TOKEN = "verification-token-must-not-leak";

const ACCOUNTS = [
  { id: "acct-north", name: "Acme North" },
  { id: "acct-south", name: "Acme South" },
];

const CURRENT_INVALID = "The current password is incorrect.";
const REJECTED = "The new password was rejected.";
const UNAVAILABLE = "Password sign-in is not available for this account.";
const UPSTREAM = "The password could not be changed. Please try again.";
const INVALID_BODY = "Body must include { currentPassword, newPassword }.";

let originalFetch: typeof fetch;
let tokenGeneration = 0;
let store: {
  accounts: { id: string; name: string }[];
  ttlSeconds: number;
};
let profileRecords: unknown[] | null = null;
let profileListBody: Record<string, unknown> | null = null;
let profileStatus = 200;
let profileThrow: Error | null = null;
let verifyResponse: { status: number; body: unknown } | null = null;
let verifyThrow: Error | null = null;
let updateResponse: { status: number; body: unknown } | null = null;
let updateThrow: Error | null = null;
let settingsResponse: { status: number; body: unknown } | null = null;
let settingsThrow: Error | null = null;
let profilesResponse: { status: number; body: unknown } | null = null;
let fetchUrls: string[];
let profileReads: {
  url: string;
  authorization: string | null;
  accountToken: string | null;
}[];
let verifyCalls: {
  url: string;
  authorization: string | null;
  accountToken: string | null;
  body: unknown;
}[];
let updateCalls: {
  url: string;
  method: string;
  authorization: string | null;
  accountToken: string | null;
  body: unknown;
}[];
let consoleError: ReturnType<typeof vi.spyOn>;
let consoleLog: ReturnType<typeof vi.spyOn>;
let consoleWarn: ReturnType<typeof vi.spyOn>;

function accountTokenFor(id: string): string {
  return `token-${id}-gen${tokenGeneration}`;
}

function expiresIso(seconds: number): string {
  return new Date(
    (Math.floor(Date.now() / 1000) + seconds) * 1000
  ).toISOString();
}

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

function passwordRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: RECORD_ID,
    type: "user_authentication_password_profile_info",
    username: USERNAME,
    password_profile_id: PROFILE,
    ...overrides,
  };
}

function installFetch() {
  fetchUrls = [];
  profileReads = [];
  verifyCalls = [];
  updateCalls = [];
  globalThis.fetch = vi.fn(async (url: any, init: any = {}) => {
    const request = await requestParts(url, init);
    const u = request.u;
    fetchUrls.push(u);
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
      if (settingsThrow) throw settingsThrow;
      if (settingsResponse)
        return json(settingsResponse.body, settingsResponse.status);
      return json({
        data: {
          relationships: { authentication_realm: { data: { id: REALM } } },
        },
      });
    }
    if (
      u.includes("/password-profiles") &&
      !u.includes("password-profile-info")
    ) {
      if (profilesResponse)
        return json(profilesResponse.body, profilesResponse.status);
      return json({ data: [{ id: PROFILE, name: "password" }] });
    }
    if (u.includes("/user-authentication-password-profile-info")) {
      const call = {
        url: u,
        method: request.method,
        authorization: headerValue(request.headers, "Authorization"),
        accountToken: headerValue(request.headers, EP_ACCOUNT_TOKEN_HEADER),
        body: request.body,
      };
      if (request.method === "PUT") {
        updateCalls.push(call);
        if (updateThrow) throw updateThrow;
        if (updateResponse)
          return json(updateResponse.body, updateResponse.status);
        return json({
          data: {
            id: RECORD_ID,
            type: "user_authentication_password_profile_info",
          },
        });
      }
      profileReads.push({
        url: call.url,
        authorization: call.authorization,
        accountToken: call.accountToken,
      });
      if (profileThrow) throw profileThrow;
      if (profileStatus !== 200) {
        return json(
          { errors: [{ detail: "profile read forbidden", title: "ignored" }] },
          profileStatus
        );
      }
      return json(
        profileListBody ?? { data: profileRecords ?? [passwordRecord()] }
      );
    }
    if (u.startsWith(`${EP_HOST}/v2/account-members/tokens`)) {
      if (!u.includes("page[limit]")) {
        verifyCalls.push({
          url: u,
          authorization: headerValue(request.headers, "Authorization"),
          accountToken: headerValue(request.headers, EP_ACCOUNT_TOKEN_HEADER),
          body: request.body,
        });
        if (verifyThrow) throw verifyThrow;
        if (verifyResponse)
          return json(verifyResponse.body, verifyResponse.status);
        return json(
          {
            meta: { account_member_id: MEMBER_ID },
            data: [
              {
                account_id: "acct-north",
                token: VERIFICATION_TOKEN,
                type: "account_management_authentication_token",
                expires: expiresIso(3600),
              },
            ],
          },
          201
        );
      }
      const parsed = new URL(u);
      const limit = Number(parsed.searchParams.get("page[limit]") ?? 100);
      const offset = Number(parsed.searchParams.get("page[offset]") ?? 0);
      const page = store.accounts.slice(offset, offset + limit);
      return json(
        {
          meta: {
            account_member_id: MEMBER_ID,
            results: { total: store.accounts.length },
          },
          data: page.map((account) => ({
            account_id: account.id,
            account_name: account.name,
            token: accountTokenFor(account.id),
            type: "account_management_authentication_token",
            expires: expiresIso(store.ttlSeconds),
          })),
        },
        201
      );
    }
    throw new Error(`Unexpected URL: ${u}`);
  }) as any;
}

beforeEach(() => {
  originalFetch = globalThis.fetch;
  tokenGeneration = 0;
  profileRecords = null;
  profileListBody = null;
  profileStatus = 200;
  profileThrow = null;
  verifyResponse = null;
  verifyThrow = null;
  updateResponse = null;
  updateThrow = null;
  settingsResponse = null;
  settingsThrow = null;
  profilesResponse = null;
  store = { accounts: [...ACCOUNTS], ttlSeconds: 86400 };
  installFetch();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
  consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.useRealTimers();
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

function setCookieValues(res: Response): string[] {
  const values: string[] = [];
  res.headers.forEach((v: string, k: string) => {
    if (k.toLowerCase() === "set-cookie") values.push(v);
  });
  return values;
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
    body: { username: "sign-in-name", password: PASSWORD },
    headers: new Headers({ cookie: cookies }),
    asResponse: true,
  });
  return { res, cookies: mergeCookies(cookies, res) };
}

async function signedIn(auth: any) {
  let cookies = await anonymous(auth);
  ({ cookies } = await signIn(auth, cookies));
  return cookies;
}

async function sessionOf(cookies: string) {
  const cache = await getCookieCache(new Headers({ cookie: cookies }), {
    secret: SECRET,
    strategy: "jwe",
    isSecure: false,
  } as any);
  return (cache as any).session;
}

async function replaceCachedSession(
  auth: any,
  cookies: string,
  update: (session: any) => void
) {
  const cache = await getCookieCache(new Headers({ cookie: cookies }), {
    secret: SECRET,
    strategy: "jwe",
    isSecure: false,
  } as any);
  update((cache as any).session);
  const ctx = await auth.$context;
  const jar: string[] = [];
  await setCookieCache(
    {
      context: ctx,
      getCookie() {
        return null;
      },
      setCookie(name: string, value: string) {
        jar.push(`${name}=${value}`);
      },
    } as any,
    { session: (cache as any).session, user: (cache as any).user }
  );
  return jar.join("; ");
}

/**
 * The route must not write a session cookie. `returnedCookies` is the jar
 * after applying this response's Set-Cookie headers, so it changes when the
 * route replaces the session. This does not speak to Elastic Path token
 * lifetime after a password change.
 */
async function expectSessionCookieUntouched(
  requestCookies: string,
  res: Response,
  returnedCookies: string,
  before: { epMemberId: string; epAccessToken: string; epAccount: unknown }
) {
  expect(setCookieValues(res)).toEqual([]);
  expect(returnedCookies).toBe(requestCookies);
  const after = await sessionOf(returnedCookies);
  expect(after.epMemberId).toBe(before.epMemberId);
  expect(after.epAccessToken).toBe(before.epAccessToken);
  expect(after.epAccount).toEqual(before.epAccount);
  expect(JSON.stringify(after)).not.toContain(VERIFICATION_TOKEN);
}

async function changePassword(auth: any, cookies: string, body: unknown) {
  const res = await auth.api.epAccountChangePassword({
    body,
    headers: new Headers({ cookie: cookies }),
    asResponse: true,
  });
  return { res, cookies: mergeCookies(cookies, res), body: await res.json() };
}

function passwords(currentPassword = PASSWORD, newPassword = NEW_PASSWORD) {
  return { currentPassword, newPassword };
}

function loggedText(): string {
  return [consoleError, consoleLog, consoleWarn]
    .flatMap((spy) => spy.mock.calls.flat().map((part) => String(part)))
    .join("\n");
}

function resetCalls() {
  fetchUrls = [];
  profileReads = [];
  verifyCalls = [];
  updateCalls = [];
}

describe("changing the signed-in member's password", () => {
  it("refuses when there is no session, before the body is validated", async () => {
    const auth = buildAuth();
    resetCalls();
    const { res, body } = await changePassword(auth, "", {
      memberId: "someone",
      currentPassword: "",
    });
    expect(res.status).toBe(401);
    expect(body.code).toBe("no_session");
    expect(body.code).not.toBe("invalid_input");
    expect(fetchUrls).toEqual([]);
  });

  it("refuses an anonymous session before any password call", async () => {
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(401);
    expect(body.code).toBe("no_account_member");
    expect(fetchUrls).toEqual([]);
  });

  it("does not call Elastic Path when the member has no organisation", async () => {
    const auth = buildAuth();
    store.accounts = [];
    const cookies = await signedIn(auth);
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(401);
    expect(body.code).toBe("no_account_credential");
    expect(fetchUrls).toEqual([]);
  });

  it("does not call Elastic Path for a lapsed selected credential", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    store.ttlSeconds = 1;
    const cookies = await signedIn(auth);
    vi.setSystemTime(Date.now() + 5_000);
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(401);
    expect(body.code).toBe("account_lapsed");
    expect(fetchUrls).toEqual([]);
  });

  it("does not call Elastic Path for an expired anchor", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const auth = buildAuth();
    store.ttlSeconds = 1;
    const cookies = await signedIn(auth);
    vi.setSystemTime(Date.now() + 5_000);
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(401);
    expect(body.code).toBe("no_account_credential");
    expect(fetchUrls).toEqual([]);
  });

  it("refuses a session that has no store host", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    let cookies = await signedIn(auth);
    cookies = await replaceCachedSession(auth, cookies, (session) => {
      session.epHost = "";
    });
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({ code: "upstream_error", message: UPSTREAM });
    expect(fetchUrls).toEqual([]);
  });

  it.each([
    [null],
    [[]],
    ["secret"],
    [{ currentPassword: PASSWORD }],
    [{ newPassword: NEW_PASSWORD }],
    [{ currentPassword: "", newPassword: NEW_PASSWORD }],
    [{ currentPassword: PASSWORD, newPassword: "" }],
    [{ currentPassword: 1, newPassword: NEW_PASSWORD }],
    [{ currentPassword: PASSWORD, newPassword: ["next"] }],
    [
      {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        username: USERNAME,
      },
    ],
    [
      {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        memberId: MEMBER_ID,
      },
    ],
    [
      {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        accountId: "acct-north",
      },
    ],
    [
      {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        passwordProfileId: PROFILE,
      },
    ],
    [
      {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        token: "browser-token",
      },
    ],
    [
      {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      },
    ],
  ])("rejects %j and does not call Elastic Path", async (payload) => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, payload);
    expect(res.status).toBe(400);
    expect(body).toMatchObject({
      error: "invalid_input",
      code: "invalid_input",
      message: INVALID_BODY,
    });
    expect(fetchUrls).toEqual([]);
  });

  it("keeps a password's surrounding spaces", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    resetCalls();
    const { res } = await changePassword(auth, cookies, {
      currentPassword: " secret ",
      newPassword: " next ",
    });
    expect(res.status).toBe(200);
    expect(verifyCalls[0].body).toMatchObject({
      data: { password: " secret ", username: USERNAME },
    });
    expect(updateCalls[0].body).toEqual({
      data: {
        id: RECORD_ID,
        type: "user_authentication_password_profile_info",
        password: " next ",
      },
    });
  });

  it("accepts a password of only spaces and does not trim it", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    resetCalls();
    const { res } = await changePassword(auth, cookies, {
      currentPassword: "   ",
      newPassword: "  ",
    });
    expect(res.status).toBe(200);
    expect(verifyCalls[0].body).toMatchObject({
      data: { password: "   ", username: USERNAME },
    });
    expect(updateCalls[0].body).toEqual({
      data: {
        id: RECORD_ID,
        type: "user_authentication_password_profile_info",
        password: "  ",
      },
    });
  });

  it("derives the realm, member, username, and profile from the server", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    let cookies = await signedIn(auth);
    cookies = await replaceCachedSession(auth, cookies, (session) => {
      session.epAccessToken = "session-implicit-token";
    });
    resetCalls();

    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(200);
    expect(body).toEqual({});
    expect(profileReads).toEqual([
      {
        url: `${EP_HOST}/v2/authentication-realms/${REALM}/user-authentication-info/${MEMBER_ID}/user-authentication-password-profile-info`,
        authorization: "Bearer session-implicit-token",
        accountToken: accountTokenFor("acct-north"),
      },
    ]);
    expect(verifyCalls).toEqual([
      {
        url: `${EP_HOST}/v2/account-members/tokens`,
        authorization: "Bearer session-implicit-token",
        accountToken: null,
        body: {
          data: {
            type: "account_management_authentication_token",
            authentication_mechanism: "password",
            password_profile_id: PROFILE,
            username: USERNAME,
            password: PASSWORD,
          },
        },
      },
    ]);
    expect(updateCalls[0]).toMatchObject({
      method: "PUT",
      url: `${EP_HOST}/v2/authentication-realms/${REALM}/user-authentication-info/${MEMBER_ID}/user-authentication-password-profile-info/${RECORD_ID}`,
      authorization: "Bearer session-implicit-token",
      accountToken: accountTokenFor("acct-north"),
      body: {
        data: {
          id: RECORD_ID,
          type: "user_authentication_password_profile_info",
          password: NEW_PASSWORD,
        },
      },
    });
    expect(Object.keys((updateCalls[0].body as any).data)).toEqual([
      "id",
      "type",
      "password",
    ]);
  });

  it("uses the anchor credential when no organisation is selected", async () => {
    const auth = buildAuth();
    const cookies = await signedIn(auth);
    resetCalls();
    const { res } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(200);
    expect(profileReads[0].accountToken).toBe(accountTokenFor("acct-north"));
    expect(updateCalls[0].accountToken).toBe(accountTokenFor("acct-north"));
  });

  it("uses the configured profile id rather than rediscovering it", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    resetCalls();
    await changePassword(auth, cookies, passwords());
    expect(fetchUrls.some((url) => url.includes("/password-profiles"))).toBe(
      false
    );
    expect((verifyCalls[0].body as any).data.password_profile_id).toBe(PROFILE);
  });

  it("reports an unreadable password profile as unavailable and does not verify", async () => {
    const auth = buildAuth({ passwordProfileId: undefined });
    const cookies = await anonymous(auth);
    const signed = await replaceCachedSession(auth, cookies, (session) => {
      session.epMemberId = MEMBER_ID;
      session.epAnchorToken = {
        token: "anchor-token",
        expires: Math.floor(Date.now() / 1000) + 3600,
      };
    });
    profilesResponse = {
      status: 200,
      body: {
        data: [
          { id: "profile-1", name: "one" },
          { id: "profile-2", name: "two" },
        ],
      },
    };
    resetCalls();
    const { res, body } = await changePassword(auth, signed, passwords());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "password_profile_unavailable",
      message: UNAVAILABLE,
    });
    expect(JSON.stringify(body)).not.toContain("profile-1");
    expect(JSON.stringify(body)).not.toContain("profile-2");
    expect(verifyCalls).toEqual([]);
    expect(updateCalls).toEqual([]);
  });

  it.each([
    ["no rows", []],
    [
      "only another profile",
      [passwordRecord({ password_profile_id: "other-profile" })],
    ],
    [
      "an SSO record",
      [
        {
          id: "oidc-1",
          type: "user_authentication_oidc_profile_info",
          oidc_profile_id: "oidc",
        },
      ],
    ],
    [
      "two rows for the configured profile",
      [
        passwordRecord(),
        passwordRecord({ id: "password-info-2", username: "" }),
      ],
    ],
    ["a matching row with no id", [passwordRecord({ id: "" })]],
    ["a matching row with no username", [passwordRecord({ username: "" })]],
    [
      "a matching row of the wrong type",
      [passwordRecord({ type: "user_authentication_oidc_profile_info" })],
    ],
  ])("rejects %s before verification", async (_label, records) => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    profileRecords = records;
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "password_profile_unavailable",
      message: UNAVAILABLE,
    });
    expect(JSON.stringify(body)).not.toContain(USERNAME);
    expect(verifyCalls).toEqual([]);
    expect(updateCalls).toEqual([]);
  });

  it.each([
    [
      "a next link",
      { data: [passwordRecord()], links: { next: `${EP_HOST}/next-page` } },
    ],
    [
      "a larger result total",
      { data: [passwordRecord()], meta: { results: { total: 2 } } },
    ],
    [
      "another page",
      { data: [passwordRecord()], meta: { page: { total: 2 } } },
    ],
  ])("fails closed on %s", async (_label, listBody) => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    profileListBody = listBody;
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(502);
    expect(body.code).toBe("password_profile_unavailable");
    expect(JSON.stringify(body)).not.toContain("next-page");
    expect(verifyCalls).toEqual([]);
    expect(updateCalls).toEqual([]);
  });

  it("treats a profile-info transport failure as upstream and does not verify", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    profileThrow = new Error(`socket down ${USERNAME} ${PASSWORD}`);
    resetCalls();
    consoleError.mockClear();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({ code: "upstream_error", message: UPSTREAM });
    expect(JSON.stringify(body)).not.toContain(PASSWORD);
    expect(loggedText()).not.toContain(PASSWORD);
    expect(verifyCalls).toEqual([]);
    expect(updateCalls).toEqual([]);
  });

  it("treats a non-200 profile-info read as upstream and does not verify", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    profileStatus = 403;
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({ code: "upstream_error", message: UPSTREAM });
    expect(JSON.stringify(body)).not.toContain("forbidden");
    expect(verifyCalls).toEqual([]);
    expect(updateCalls).toEqual([]);
  });

  it("maps a rejected current password to a static 401 and does not update", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    verifyResponse = {
      status: 400,
      body: { errors: [{ detail: `unknown user ${USERNAME}`, title: "bad" }] },
    };
    resetCalls();
    const before = await sessionOf(cookies);
    const { res, cookies: returned, body } = await changePassword(
      auth,
      cookies,
      passwords()
    );
    expect(res.status).toBe(401);
    expect(body).toEqual({
      error: "current_password_invalid",
      code: "current_password_invalid",
      message: CURRENT_INVALID,
    });
    expect(JSON.stringify(body)).not.toContain(USERNAME);
    expect(JSON.stringify(body)).not.toContain(VERIFICATION_TOKEN);
    expect(updateCalls).toEqual([]);
    await expectSessionCookieUntouched(cookies, res, returned, before);
  });

  it.each([
    [401, "unauthorized detail"],
    [403, "forbidden detail"],
    [422, "unprocessable detail"],
    [500, "token store failed"],
    [503, "token store unavailable"],
  ])(
    "maps verification HTTP %s to upstream and does not update",
    async (status, detail) => {
      const auth = buildAuth();
      store.accounts = [ACCOUNTS[0]];
      const cookies = await signedIn(auth);
      verifyResponse = { status, body: { errors: [{ detail }] } };
      resetCalls();
      const { res, body } = await changePassword(auth, cookies, passwords());
      expect(res.status).toBe(502);
      expect(body).toEqual({
        error: "upstream_error",
        code: "upstream_error",
        message: UPSTREAM,
      });
      expect(JSON.stringify(body)).not.toContain(detail);
      expect(body.message).not.toBe(CURRENT_INVALID);
      expect(updateCalls).toEqual([]);
    }
  );

  it("refuses a verification that names a different member and hides that id", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    verifyResponse = {
      status: 201,
      body: {
        meta: { account_member_id: "other-member" },
        data: [{ token: VERIFICATION_TOKEN, account_id: "acct-other" }],
      },
    };
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(401);
    expect(body).toMatchObject({
      code: "current_password_invalid",
      message: CURRENT_INVALID,
    });
    expect(JSON.stringify(body)).not.toContain("other-member");
    expect(JSON.stringify(body)).not.toContain(VERIFICATION_TOKEN);
    expect(updateCalls).toEqual([]);
    expect(setCookieValues(res)).toEqual([]);
  });

  it("treats a 201 with no member id as upstream and does not update", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    verifyResponse = {
      status: 201,
      body: { meta: {}, data: [{ token: VERIFICATION_TOKEN }] },
    };
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({ code: "upstream_error", message: UPSTREAM });
    expect(JSON.stringify(body)).not.toContain(VERIFICATION_TOKEN);
    expect(body.message).not.toBe(CURRENT_INVALID);
    expect(updateCalls).toEqual([]);
  });

  it("treats a verification transport failure as upstream and does not update", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    verifyThrow = new Error(`socket down ${PASSWORD} ${VERIFICATION_TOKEN}`);
    resetCalls();
    consoleError.mockClear();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({ code: "upstream_error", message: UPSTREAM });
    expect(JSON.stringify(body)).not.toContain(PASSWORD);
    expect(loggedText()).not.toContain(PASSWORD);
    expect(loggedText()).not.toContain(VERIFICATION_TOKEN);
    expect(updateCalls).toEqual([]);
  });

  it.each([
    [400, "password too short"],
    [422, "password was used before"],
  ])("maps update HTTP %s to password_rejected", async (status, detail) => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    updateResponse = {
      status,
      body: { errors: [{ detail, title: "ignored" }] },
    };
    resetCalls();
    const before = await sessionOf(cookies);
    const { res, cookies: returned, body } = await changePassword(
      auth,
      cookies,
      passwords()
    );
    expect(res.status).toBe(400);
    expect(body).toEqual({
      error: "password_rejected",
      code: "password_rejected",
      message: REJECTED,
    });
    expect(JSON.stringify(body)).not.toContain(detail);
    expect(JSON.stringify(body)).not.toContain(NEW_PASSWORD);
    expect(JSON.stringify(body)).not.toContain(VERIFICATION_TOKEN);
    await expectSessionCookieUntouched(cookies, res, returned, before);
  });

  it.each([
    [401, "update unauthorized"],
    [403, "update forbidden"],
    [500, "update failed"],
  ])("maps update HTTP %s to upstream", async (status, detail) => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    updateResponse = { status, body: { errors: [{ detail }] } };
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({ code: "upstream_error", message: UPSTREAM });
    expect(JSON.stringify(body)).not.toContain(detail);
    expect(setCookieValues(res)).toEqual([]);
  });

  it("maps an update transport failure to upstream without the thrown error", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    updateThrow = new Error(
      `socket down ${NEW_PASSWORD} ${VERIFICATION_TOKEN}`
    );
    resetCalls();
    consoleError.mockClear();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({ code: "upstream_error", message: UPSTREAM });
    expect(JSON.stringify(body)).not.toContain(NEW_PASSWORD);
    expect(loggedText()).not.toContain(NEW_PASSWORD);
    expect(loggedText()).not.toContain(VERIFICATION_TOKEN);
  });

  it("returns an empty body and leaves the session unchanged", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    const before = await sessionOf(cookies);
    resetCalls();
    consoleError.mockClear();
    consoleLog.mockClear();
    consoleWarn.mockClear();
    const { res, cookies: returned, body } = await changePassword(
      auth,
      cookies,
      passwords()
    );
    expect(res.status).toBe(200);
    expect(body).toEqual({});
    expect(JSON.stringify(body)).not.toContain(VERIFICATION_TOKEN);
    expect(JSON.stringify(body)).not.toContain(USERNAME);
    expect(JSON.stringify(body)).not.toContain(NEW_PASSWORD);
    await expectSessionCookieUntouched(cookies, res, returned, before);
    const after = await sessionOf(returned);
    expect(after.epAccount.token).toBe(accountTokenFor("acct-north"));
    expect(after.epAccount.token).not.toBe(VERIFICATION_TOKEN);
    expect(loggedText()).not.toContain(PASSWORD);
    expect(loggedText()).not.toContain(NEW_PASSWORD);
    expect(loggedText()).not.toContain(VERIFICATION_TOKEN);
    expect(loggedText()).not.toContain(USERNAME);
  });

  it("reports a settings failure as upstream and does not read the profile", async () => {
    const auth = buildAuth();
    store.accounts = [ACCOUNTS[0]];
    const cookies = await signedIn(auth);
    settingsResponse = {
      status: 403,
      body: { errors: [{ detail: "settings forbidden", title: "ignored" }] },
    };
    resetCalls();
    const { res, body } = await changePassword(auth, cookies, passwords());
    expect(res.status).toBe(502);
    expect(body).toMatchObject({ code: "upstream_error", message: UPSTREAM });
    expect(JSON.stringify(body)).not.toContain("settings forbidden");
    expect(profileReads).toEqual([]);
    expect(verifyCalls).toEqual([]);
    expect(updateCalls).toEqual([]);
  });
});
