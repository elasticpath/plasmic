import { betterAuth } from "better-auth";
import { getCookieCache } from "better-auth/cookies";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EP_IDENTITY_ROUTES } from "../../../identity/operations";
import { DEFAULT_HOST_ALLOWLIST } from "../../host-allowlist";
import { EP_ACCOUNT_TOKEN_HEADER } from "../envelope";
import { epPlugin } from "../ep-plugin";
import {
  RECOVERY_BODY_MESSAGE,
  RECOVERY_EMAIL_MESSAGE,
  RECOVERY_UNAVAILABLE_MESSAGE,
  RECOVERY_UPSTREAM_MESSAGE,
} from "../account-password-recovery";

const SECRET = "x".repeat(48);
const EP_HOST = "https://api.test.elasticpath.com";
const EP_CLIENT_ID = "test-client-id";
const PROFILE = "profile-1";
const OTHER_PROFILE = "profile-2";
const REALM = "realm-1";
const USERNAME = "buyer-login";
const PASSWORD = "Passw0rd!";
const MEMBER_ID = "member-1";
const OTP_SECRET = "otp-secret-must-not-leak";
const UPSTREAM_DETAIL = "upstream-detail-must-not-leak";
const ACCOUNT_TOKEN = "account-token-must-not-leak";

const PROFILE_COLLECTION = `${EP_HOST}/v2/authentication-realms/${REALM}/password-profiles`;
const RECOVERY_PATH = EP_IDENTITY_ROUTES.requestPasswordRecovery.path;
const HANDLER_RECOVERY_URL = `http://localhost:3000/api/auth${RECOVERY_PATH}`;
const HANDLER_CHANGE_URL =
  "http://localhost:3000/api/auth/ep/account/password/change";

let originalFetch: typeof fetch;
let profileBody: Record<string, unknown> | null = null;
let profileStatus = 200;
let profileThrow: Error | null = null;
let otpStatus = 202;
let otpBody: unknown = { accepted: true };
let otpThrow: Error | null = null;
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

function otpUrl(profileId = PROFILE): string {
  return `${PROFILE_COLLECTION}/${profileId}/one-time-password-token-request`;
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
      if (profileThrow) throw profileThrow;
      if (profileStatus !== 200) {
        return json(
          { errors: [{ title: "hidden", detail: UPSTREAM_DETAIL }] },
          profileStatus
        );
      }
      return json(profileBody ?? profileDocument());
    }
    if (u === otpUrl(PROFILE) || u === otpUrl(OTHER_PROFILE)) {
      if (otpThrow) throw otpThrow;
      return json(
        otpBody ?? { data: { token: OTP_SECRET } },
        otpStatus
      );
    }
    if (u.startsWith(`${EP_HOST}/v2/account-members/tokens`)) {
      return json(
        {
          meta: {
            account_member_id: MEMBER_ID,
            results: { total: 1 },
          },
          data: [
            {
              account_id: "acct-north",
              account_name: "Acme North",
              token: ACCOUNT_TOKEN,
              type: "account_management_authentication_token",
              expires: new Date(Date.now() + 86400_000).toISOString(),
            },
          ],
        },
        201
      );
    }
    throw new Error(`Unexpected URL: ${u}`);
  }) as any;
}

beforeEach(() => {
  originalFetch = globalThis.fetch;
  profileBody = null;
  profileStatus = 200;
  profileThrow = null;
  otpStatus = 202;
  otpBody = { accepted: true };
  otpThrow = null;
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

function buildAuth(options: {
  passwordProfileId?: string;
  rateLimit?: boolean;
} = {}) {
  return betterAuth({
    secret: SECRET,
    baseURL: "http://localhost:3000",
    rateLimit: options.rateLimit ? { enabled: true } : undefined,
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
    body: { username: USERNAME, password: PASSWORD },
    headers: new Headers({ cookie: cookies }),
    asResponse: true,
  });
  return mergeCookies(cookies, res);
}

async function recover(auth: any, cookies: string, body: unknown) {
  const res = await auth.api.epAccountRequestPasswordRecovery({
    body,
    headers: new Headers({ cookie: cookies }),
    asResponse: true,
  });
  return { res, cookies: mergeCookies(cookies, res), body: await res.json() };
}

async function handlerPost(auth: any, url: string, cookies: string, body: unknown) {
  const res = await auth.handler(
    new Request(url, {
      method: "POST",
      headers: {
        cookie: cookies,
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify(body),
    })
  );
  return res as Response;
}

function otpCalls() {
  return requests.filter((request) => request.url.includes("one-time-password"));
}

function profileReads() {
  return requests.filter(
    (request) => request.url.split("?")[0] === `${PROFILE_COLLECTION}/${PROFILE}`
  );
}

function collectionReads() {
  return requests.filter(
    (request) => request.url.split("?")[0] === PROFILE_COLLECTION
  );
}

function loggedText(): string {
  return [consoleError, consoleLog, consoleWarn]
    .flatMap((spy) => spy.mock.calls.flat().map((part) => String(part)))
    .join("\n");
}

function expectNoSecrets(body: unknown) {
  const text = `${JSON.stringify(body)}\n${loggedText()}`;
  expect(text).not.toContain(OTP_SECRET);
  expect(text).not.toContain(UPSTREAM_DETAIL);
  expect(text).not.toContain(ACCOUNT_TOKEN);
  expect(text).not.toContain(USERNAME);
}

describe("requesting password recovery", () => {
  it("refuses when there is no session, before the body is validated", async () => {
    const auth = buildAuth();
    requests.length = 0;
    const { res, body } = await recover(auth, "", { username: "" });
    expect(res.status).toBe(401);
    expect(body.code).toBe("no_session");
    expect(requests.filter((request) => request.url.startsWith(EP_HOST))).toEqual(
      []
    );
  });

  it("rejects a body that is not exactly a nonempty username", async () => {
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    for (const payload of [
      {},
      { username: "" },
      { username: "buyer", purpose: "reset_password" },
      { username: "buyer", passwordProfileId: PROFILE },
      { username: 7 },
    ]) {
      requests.length = 0;
      const { res, body } = await recover(auth, cookies, payload);
      expect(res.status).toBe(400);
      expect(body).toMatchObject({
        code: "invalid_input",
        message: RECOVERY_BODY_MESSAGE,
      });
      expect(otpCalls()).toEqual([]);
    }
  });

  it("requests a reset OTP for an anonymous shopper and discards a 202 body", async () => {
    otpBody = {
      data: { token: OTP_SECRET, username: USERNAME, detail: UPSTREAM_DETAIL },
    };
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    requests.length = 0;
    const { res, cookies: returned, body } = await recover(auth, cookies, {
      username: USERNAME,
    });
    expect(res.status).toBe(200);
    expect(body).toEqual({});
    expect(setCookieValues(res)).toEqual([]);
    expect(returned).toBe(cookies);
    expect(collectionReads()).toEqual([]);
    expect(profileReads()).toHaveLength(1);
    expect(profileReads()[0].authorization).toBe("Bearer anon-token");
    expect(profileReads()[0].accountToken).toBeNull();
    expect(otpCalls()).toEqual([
      expect.objectContaining({
        method: "POST",
        url: otpUrl(),
        authorization: "Bearer anon-token",
        accountToken: null,
        body: {
          data: {
            type: "one_time_password_token_request",
            purpose: "reset_password",
            username: USERNAME,
          },
        },
      }),
    ]);
    expectNoSecrets(body);
  });

  it("discards a token-bearing HTTP 201 and still confirms", async () => {
    otpStatus = 201;
    otpBody = {
      data: {
        id: "otp-request-1",
        type: "one_time_password_token_request",
        purpose: "reset_password",
        username: USERNAME,
        token: OTP_SECRET,
        expires_at: "2026-12-08T12:00:00Z",
      },
    };
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    const { res, body } = await recover(auth, cookies, { username: USERNAME });
    expect(res.status).toBe(200);
    expect(body).toEqual({});
    expectNoSecrets(body);
  });

  it("confirms an unknown username reported as HTTP 404", async () => {
    otpStatus = 404;
    otpBody = {
      errors: [{ title: "Not Found", status: "404", detail: UPSTREAM_DETAIL }],
    };
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    const { res, body } = await recover(auth, cookies, { username: USERNAME });
    expect(res.status).toBe(200);
    expect(body).toEqual({});
    expectNoSecrets(body);
  });

  it.each([400, 422, 500])(
    "keeps HTTP %s as a fixed upstream failure",
    async (status) => {
      otpStatus = status;
      otpBody = {
        errors: [{ title: "hidden", detail: UPSTREAM_DETAIL, token: OTP_SECRET }],
      };
      const auth = buildAuth();
      const cookies = await anonymous(auth);
      const { res, body } = await recover(auth, cookies, { username: USERNAME });
      expect(res.status).toBe(502);
      expect(body).toEqual({
        error: "upstream_error",
        code: "upstream_error",
        message: RECOVERY_UPSTREAM_MESSAGE,
      });
      expectNoSecrets(body);
    }
  );

  it("reports a transport failure without the username", async () => {
    otpThrow = new Error(`connect ${USERNAME} ${OTP_SECRET}`);
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    const { res, body } = await recover(auth, cookies, { username: USERNAME });
    expect(res.status).toBe(502);
    expect(body.message).toBe(RECOVERY_UPSTREAM_MESSAGE);
    expectNoSecrets(body);
  });

  it("accepts a non-email username when the profile format is any", async () => {
    profileBody = profileDocument({ username_format: "any" });
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    const { res } = await recover(auth, cookies, { username: "shopper-42" });
    expect(res.status).toBe(200);
    expect(otpCalls()[0].body).toMatchObject({
      data: { username: "shopper-42", purpose: "reset_password" },
    });
  });

  it("rejects a non-email username when the profile format is email", async () => {
    profileBody = profileDocument({ username_format: "email" });
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    requests.length = 0;
    const { res, body } = await recover(auth, cookies, { username: "shopper-42" });
    expect(res.status).toBe(400);
    expect(body).toMatchObject({
      code: "invalid_input",
      message: RECOVERY_EMAIL_MESSAGE,
    });
    expect(otpCalls()).toEqual([]);
    const { res: ok } = await recover(auth, cookies, {
      username: "shopper@example.com",
    });
    expect(ok.status).toBe(200);
  });

  it("does not call Elastic Path when one-time passwords are disabled", async () => {
    profileBody = profileDocument({ enable_one_time_password_token: false });
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    const { res, body } = await recover(auth, cookies, { username: USERNAME });
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "password_profile_unavailable",
      message: RECOVERY_UNAVAILABLE_MESSAGE,
    });
    expect(otpCalls()).toEqual([]);
  });

  it("does not call Elastic Path when the profile omits the one-time-password flag", async () => {
    profileBody = profileDocument();
    delete (profileBody.data as Record<string, unknown>)
      .enable_one_time_password_token;
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    const { res, body } = await recover(auth, cookies, { username: USERNAME });
    expect(body.code).toBe("password_profile_unavailable");
    expect(res.status).toBe(502);
    expect(otpCalls()).toEqual([]);
  });

  it("treats a missing password profile as unavailable before requesting an OTP", async () => {
    profileStatus = 404;
    const auth = buildAuth();
    const cookies = await anonymous(auth);
    const { res, body } = await recover(auth, cookies, { username: USERNAME });
    expect(res.status).toBe(502);
    expect(body.message).toBe(RECOVERY_UNAVAILABLE_MESSAGE);
    expect(JSON.stringify(body)).not.toContain(UPSTREAM_DETAIL);
    expect(otpCalls()).toEqual([]);
  });

  it("uses the discovered profile when the realm has one and none is configured", async () => {
    profilesList = [{ id: PROFILE, name: "Customers" }];
    const auth = buildAuth({ passwordProfileId: undefined });
    const cookies = await anonymous(auth);
    requests.length = 0;
    const { res } = await recover(auth, cookies, { username: USERNAME });
    expect(res.status).toBe(200);
    expect(collectionReads().length).toBeGreaterThan(0);
    expect(otpCalls()[0].url).toBe(otpUrl(PROFILE));
  });

  it("refuses an ambiguous realm without listing profile ids", async () => {
    profilesList = [
      { id: PROFILE, name: "Customers" },
      { id: OTHER_PROFILE, name: "Staff" },
    ];
    const auth = buildAuth({ passwordProfileId: undefined });
    const cookies = await anonymous(auth);
    const { res, body } = await recover(auth, cookies, { username: USERNAME });
    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      code: "password_profile_unavailable",
      message: RECOVERY_UNAVAILABLE_MESSAGE,
    });
    expect(JSON.stringify(body)).not.toContain(PROFILE);
    expect(JSON.stringify(body)).not.toContain(OTHER_PROFILE);
    expect(otpCalls()).toEqual([]);
  });

  it("allows a signed-in shopper and does not send the account token", async () => {
    const auth = buildAuth();
    let cookies = await anonymous(auth);
    cookies = await signIn(auth, cookies);
    const session = await getCookieCache(new Headers({ cookie: cookies }), {
      secret: SECRET,
      strategy: "jwe",
      isSecure: false,
    } as any);
    expect((session as any).session.epMemberId).toBe(MEMBER_ID);
    requests.length = 0;
    const { res, cookies: returned, body } = await recover(auth, cookies, {
      username: USERNAME,
    });
    expect(res.status).toBe(200);
    expect(body).toEqual({});
    expect(returned).toBe(cookies);
    expect(otpCalls()[0].authorization).toBe("Bearer anon-token");
    expect(otpCalls()[0].accountToken).toBeNull();
    expect(JSON.stringify(otpCalls()[0])).not.toContain(ACCOUNT_TOKEN);
  });

  it("limits the registered recovery route to 3 requests per 60 seconds and leaves password change alone", async () => {
    const plugin = epPlugin({
      hostAllowlist: DEFAULT_HOST_ALLOWLIST,
      clientId: EP_CLIENT_ID,
      host: EP_HOST,
      passwordProfileId: PROFILE,
    });
    const match = plugin.rateLimit![0].pathMatcher;
    expect(match(EP_IDENTITY_ROUTES.requestPasswordRecovery.path)).toBe(true);
    expect(match(EP_IDENTITY_ROUTES.changePassword.path)).toBe(false);

    const auth = buildAuth({ rateLimit: true });
    const cookies = await anonymous(auth);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const res = await handlerPost(auth, HANDLER_CHANGE_URL, cookies, {
        currentPassword: "old",
        newPassword: "new",
      });
      expect(res.status).not.toBe(429);
    }
    const before = otpCalls().length;
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const res = await handlerPost(auth, HANDLER_RECOVERY_URL, cookies, {
        username: USERNAME,
      });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
    expect(otpCalls().length - before).toBe(3);
  });
});
