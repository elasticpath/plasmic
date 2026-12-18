/** Asserts what a call site can observe: where the request goes, and what comes back. */
import {
  createEpIdentityClient,
  epIdentityErrorCode,
} from "../client";
import { EP_IDENTITY_ROUTES } from "../operations";

interface Call {
  url: string;
  init: RequestInit;
}

function fetchStub(
  respond: (call: Call) => Response | Promise<Response>
): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fn = (async (input: any, init: any = {}) => {
    calls.push({ url: String(input), init });
    return respond({ url: String(input), init });
  }) as unknown as typeof fetch;
  return { fetch: fn, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const ENVELOPE = {
  user: { id: "u1", email: "buyer@example.com" },
  session: { id: "s1", userId: "u1", epMemberId: "m1" },
};

describe("createEpIdentityClient", () => {
  it("reaches every operation without the caller naming a path", async () => {
    const stub = fetchStub(() => json(ENVELOPE));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await client.getSession();
    await client.signInAnonymously();
    await client.refresh();
    await client.login({ username: "buyer@example.com", password: "pw" });
    await client.register({
      username: "buyer@example.com",
      password: "pw",
      name: "Buyer",
      email: "buyer@example.com",
    });
    await client.roster();
    await client.selectAccount({ accountId: "acct-1" });
    await client.rollAccount();
    await client.logout();
    await client.member();
    await client.accountAddresses();
    await client.accountOrders();
    await client.accountOrderPage({ limit: 10, offset: 20 });
    await client.accountOrder({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" });
    await client.createAccountAddress({ line_1: "1 High Street" });
    await client.deleteAccountAddress({ id: "addr-1" });
    await client.updateAccountAddress({ id: "addr-1", city: "Manchester" });
    await client.updateMember({ name: "Ada Lovelace" });
    await client.changePassword({
      currentPassword: "old-secret",
      newPassword: "new-secret",
    });
    await client.requestPasswordRecovery({ username: "buyer" });
    await client.resetPassword({
      username: "buyer",
      recoveryToken: "otp",
      newPassword: "new-secret",
    });

    expect(stub.calls.map((c) => c.url)).toEqual([
      "/api/ep/get-session",
      "/api/ep/ep/anonymous",
      "/api/ep/ep/refresh",
      "/api/ep/ep/account/login",
      "/api/ep/ep/account/register",
      "/api/ep/ep/account/roster",
      "/api/ep/ep/account/select",
      "/api/ep/ep/account/roll",
      "/api/ep/ep/account/logout",
      "/api/ep/ep/account/member",
      "/api/ep/ep/account/addresses",
      "/api/ep/ep/account/orders",
      "/api/ep/ep/account/orders/page",
      "/api/ep/ep/account/orders/read",
      "/api/ep/ep/account/addresses/create",
      "/api/ep/ep/account/addresses/delete",
      "/api/ep/ep/account/addresses/update",
      "/api/ep/ep/account/member/update",
      "/api/ep/ep/account/password/change",
      "/api/ep/ep/account/password/recovery/request",
      "/api/ep/ep/account/password/recovery/reset",
    ]);
  });

  it("sends the shopper's cookies, which are the only identity input", async () => {
    const stub = fetchStub(() => json(ENVELOPE));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await client.signInAnonymously();

    expect(stub.calls[0].init.credentials).toBe("include");
  });

  it("asks for the session with a GET carrying no body", async () => {
    const stub = fetchStub(() => json(ENVELOPE));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await client.getSession();

    expect(stub.calls[0].init.method).toBe("GET");
    expect(stub.calls[0].init.body).toBeUndefined();
  });

  it("sends the two password fields and nothing else", async () => {
    const stub = fetchStub(() => json({}));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await expect(
      client.changePassword({
        currentPassword: "old-secret",
        newPassword: "new-secret",
      })
    ).resolves.toEqual({});

    expect(stub.calls[0].init.method).toBe("POST");
    expect(stub.calls[0].url).toBe("/api/ep/ep/account/password/change");
    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({
      currentPassword: "old-secret",
      newPassword: "new-secret",
    });
    expect(stub.calls[0].init.credentials).toBe("include");
  });

  it("sends the username and nothing else", async () => {
    const stub = fetchStub(() => json({}));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await expect(
      client.requestPasswordRecovery({ username: "buyer" })
    ).resolves.toEqual({});

    expect(stub.calls[0].init.method).toBe("POST");
    expect(stub.calls[0].url).toBe(
      "/api/ep/ep/account/password/recovery/request"
    );
    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({
      username: "buyer",
    });
    expect(stub.calls[0].init.credentials).toBe("include");
  });

  it("sends the username, recovery token, and new password, and nothing else", async () => {
    const stub = fetchStub(() => json({}));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await expect(
      client.resetPassword({
        username: "buyer",
        recoveryToken: "otp",
        newPassword: "new-secret",
      })
    ).resolves.toEqual({});

    expect(stub.calls[0].init.method).toBe("POST");
    expect(stub.calls[0].url).toBe("/api/ep/ep/account/password/recovery/reset");
    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({
      username: "buyer",
      recoveryToken: "otp",
      newPassword: "new-secret",
    });
    expect(stub.calls[0].init.credentials).toBe("include");
  });

  it("sends the credentials it was given, and nothing else", async () => {
    const stub = fetchStub(() => json(ENVELOPE));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await client.login({ username: "buyer@example.com", password: "pw" });

    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({
      username: "buyer@example.com",
      password: "pw",
    });
  });

  it("sends the registration fields it was given, and nothing else", async () => {
    const stub = fetchStub(() => json(ENVELOPE));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await client.register({
      username: "buyer",
      password: "pw",
      name: "Buyer",
      email: "buyer@example.com",
    });

    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({
      username: "buyer",
      password: "pw",
      name: "Buyer",
      email: "buyer@example.com",
    });
    expect(stub.calls[0].url).toBe("/api/ep/ep/account/register");
  });

  it("creates a saved address with only the address fields it was given", async () => {
    const created = {
      id: "addr-1",
      line_1: "1 High Street",
      country: "GB",
    };
    const stub = fetchStub(() => json(created));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await expect(
      client.createAccountAddress({
        line_1: "1 High Street",
        country: "GB",
      })
    ).resolves.toEqual(created);

    expect(stub.calls[0].init.method).toBe("POST");
    expect(stub.calls[0].url).toBe("/api/ep/ep/account/addresses/create");
    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({
      line_1: "1 High Street",
      country: "GB",
    });
    expect(stub.calls[0].init.credentials).toBe("include");
  });

  it("deletes a saved address with only its id", async () => {
    const stub = fetchStub(() => json({ id: "addr-1" }));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await expect(
      client.deleteAccountAddress({ id: "addr-1" })
    ).resolves.toEqual({ id: "addr-1" });

    expect(stub.calls[0].init.method).toBe("POST");
    expect(stub.calls[0].url).toBe("/api/ep/ep/account/addresses/delete");
    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({
      id: "addr-1",
    });
    expect(stub.calls[0].init.credentials).toBe("include");
  });

  it("asks for account orders with an empty body", async () => {
    const stub = fetchStub(() => json({ orders: [], total: 0 }));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await expect(client.accountOrders()).resolves.toEqual({
      orders: [],
      total: 0,
    });

    expect(stub.calls[0].init.method).toBe("POST");
    expect(stub.calls[0].url).toBe("/api/ep/ep/account/orders");
    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({});
    expect(stub.calls[0].init.credentials).toBe("include");
  });

  it("asks for one order window with only limit and offset", async () => {
    const page = {
      orders: [],
      total: 0,
      page: {
        limit: 10,
        offset: 20,
        hasNextPage: false,
        hasPreviousPage: true,
      },
    };
    const stub = fetchStub(() => json(page));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await expect(
      client.accountOrderPage({ limit: 10, offset: 20 })
    ).resolves.toEqual(page);

    expect(stub.calls[0].init.method).toBe("POST");
    expect(stub.calls[0].url).toBe("/api/ep/ep/account/orders/page");
    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({
      limit: 10,
      offset: 20,
    });
    expect(stub.calls[0].init.credentials).toBe("include");
  });

  it("asks for one order with only its id", async () => {
    const orderId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const detail = { id: orderId, items: [] };
    const stub = fetchStub(() => json(detail));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await expect(client.accountOrder({ id: orderId })).resolves.toEqual(detail);

    expect(stub.calls[0].init.method).toBe("POST");
    expect(stub.calls[0].url).toBe("/api/ep/ep/account/orders/read");
    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({
      id: orderId,
    });
    expect(stub.calls[0].init.credentials).toBe("include");
  });

  it("updates a saved address with the id and only the changed fields", async () => {
    const updated = { id: "addr-1", city: "Manchester", phone_number: "" };
    const stub = fetchStub(() => json(updated));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await expect(
      client.updateAccountAddress({
        id: "addr-1",
        city: "Manchester",
        phone_number: "",
      })
    ).resolves.toEqual(updated);

    expect(stub.calls[0].init.method).toBe("POST");
    expect(stub.calls[0].url).toBe("/api/ep/ep/account/addresses/update");
    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({
      id: "addr-1",
      city: "Manchester",
      phone_number: "",
    });
    expect(stub.calls[0].init.credentials).toBe("include");
  });

  it("asks for saved addresses with an empty body", async () => {
    const stub = fetchStub(() => json({ addresses: [], total: 0 }));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await client.accountAddresses();

    expect(stub.calls[0].init.method).toBe("POST");
    expect(stub.calls[0].url).toBe("/api/ep/ep/account/addresses");
    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({});
  });

  it("asks for the first page of the roster when given no paging", async () => {
    const stub = fetchStub(() => json({ accounts: [], total: 0 }));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await client.roster();

    expect(stub.calls[0].init.method).toBe("POST");
    expect(JSON.parse(stub.calls[0].init.body as string)).toEqual({});
  });

  it("returns the roster the server reported", async () => {
    const roster = {
      accounts: [
        { id: "a1", name: "Northwind" },
        { id: "a2", name: "Acme" },
      ],
      total: 2,
    };
    const stub = fetchStub(() => json(roster));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await expect(client.roster()).resolves.toEqual(roster);
  });

  it("reports no session as an absence rather than a failure", async () => {
    const stub = fetchStub(() => json(null));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await expect(client.getSession()).resolves.toBeNull();
  });

  it("carries the server's code on a refusal, so a caller can branch on it", async () => {
    const stub = fetchStub(() =>
      json(
        {
          error: "account_lapsed",
          code: "account_lapsed",
          message: "The account credential ran out.",
        },
        401
      )
    );
    const client = createEpIdentityClient({ fetch: stub.fetch });

    const err = await client.roster().catch((e) => e);

    expect(epIdentityErrorCode(err)).toBe("account_lapsed");
    expect(err.status).toBe(401);
  });

  it("still fails loudly when a refusal carries no readable body", async () => {
    const stub = fetchStub(() => new Response("gateway down", { status: 502 }));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    const err = await client.rollAccount().catch((e) => e);

    expect(err).toBeInstanceOf(Error);
    expect(err.status).toBe(502);
  });

  it("covers every declared operation", () => {
    const client = createEpIdentityClient({ fetch: fetchStub(() => json(null)).fetch });

    for (const name of Object.keys(EP_IDENTITY_ROUTES)) {
      expect(typeof (client as any)[name]).toBe("function");
    }
  });
});

describe("createEpIdentityClient in a Studio canvas", () => {
  const originalWindow = (globalThis as any).window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = originalWindow;
    }
  });

  it("stays relative, so it resolves against whatever document serves the artboard", async () => {
    (globalThis as any).window = {};
    const stub = fetchStub(() => json(ENVELOPE));
    const client = createEpIdentityClient({ fetch: stub.fetch });

    await client.signInAnonymously();

    expect(stub.calls[0].url).toBe("/api/ep/ep/anonymous");
  });

});
