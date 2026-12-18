/** @jest-environment jsdom */

const mockUsePlasmicCanvasContext = jest.fn().mockReturnValue(false);

jest.mock("@plasmicapp/host", () => {
  const React = require("react");
  return {
    DataProvider: ({ children, name, data }: any) =>
      React.createElement(
        "div",
        {
          "data-testid": `data-provider-${name}`,
          "data-value": JSON.stringify(data),
        },
        children
      ),
    usePlasmicCanvasContext: (...args: any[]) =>
      mockUsePlasmicCanvasContext(...args),
  };
});

jest.mock("@plasmicapp/host/registerComponent", () => {
  const fn = jest.fn();
  fn.default = jest.fn();
  return fn;
});

import { readFileSync } from "fs";
import path from "path";
import React, { useEffect } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";

const {
  EPAccountPasswordResetFormProvider,
  epAccountPasswordResetFormProviderMeta,
  recoveryTokenFromHash,
  locationWithoutRecoveryToken,
  historyStateForFragmentReplace,
} = require("../EPAccountPasswordResetFormProvider");
const {
  EPAccountPasswordResetField,
  epAccountPasswordResetFieldMeta,
} = require("../EPAccountPasswordResetField");

interface ResetActions {
  submit(): Promise<void>;
}

const RESET_URL = "/api/ep/ep/account/password/recovery/reset";
const USERNAME = "shopper-42";
const PASSWORD = "new-secret-must-not-leak";
const OTP = "otp-secret-must-not-leak";

function publishedForm() {
  return JSON.parse(
    screen
      .getByTestId("data-provider-accountPasswordResetFormData")
      .getAttribute("data-value")!
  );
}

function field(label: string) {
  return screen.getByLabelText(label) as HTMLInputElement;
}

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

function installFetch(options?: {
  hang?: boolean;
  status?: number;
  body?: unknown;
}) {
  const calls: { url: string; init: RequestInit }[] = [];
  let release: (value?: unknown) => void = () => {};
  const fetchImpl = jest.fn((url: string, init: RequestInit = {}) => {
    const isReset = String(url) === RESET_URL;
    calls.push({ url: String(url), init });
    if (!isReset) return Promise.resolve(jsonResponse({}));
    const resetCount = calls.filter((call) => call.url === RESET_URL).length;
    if (options?.hang && resetCount === 1) {
      return new Promise((resolve) => {
        release = () =>
          resolve(
            jsonResponse(
              options.body ?? {
                error: "upstream_error",
                code: "upstream_error",
                message: "hidden",
              },
              options.status ?? 502
            )
          );
      });
    }
    if ((options?.status ?? 200) >= 400) {
      return Promise.resolve(
        jsonResponse(
          options?.body ?? {
            error: "invalid_recovery",
            code: "invalid_recovery",
            message: "This recovery link is invalid or has expired.",
          },
          options?.status ?? 400
        )
      );
    }
    return Promise.resolve(jsonResponse(options?.body ?? {}));
  });
  global.fetch = fetchImpl as unknown as typeof fetch;
  return {
    release: () => release(),
    resetCalls: () => calls.filter((call) => call.url === RESET_URL),
  };
}

function Form({
  previewState,
  recoveryToken,
  formRef,
  inputType,
}: {
  previewState?: string;
  recoveryToken?: string;
  inputType?: "text" | "email";
  formRef: React.RefObject<ResetActions>;
}) {
  return (
    <EPAccountPasswordResetFormProvider
      ref={formRef}
      previewState={previewState}
      recoveryToken={recoveryToken}
    >
      <EPAccountPasswordResetField name="username" inputType={inputType} />
      <EPAccountPasswordResetField name="newPassword" />
      <EPAccountPasswordResetField name="confirmPassword" />
    </EPAccountPasswordResetFormProvider>
  );
}

function installRouterHistory(otp: string, tree: { segment: string }) {
  window.history.replaceState(
    {
      __NA: true,
      _N: true,
      cart: "kept",
      __PRIVATE_NEXTJS_INTERNALS_TREE: tree,
    },
    "",
    `/reset-password?from=email#token=${encodeURIComponent(otp)}&section`
  );
  return {
    canonical:
      window.location.pathname + window.location.search + window.location.hash,
    passedMarker: [] as boolean[],
  };
}

function installNextHistoryPatch(record: {
  canonical: string;
  passedMarker: boolean[];
}) {
  const original = window.history.replaceState.bind(window.history);
  window.history.replaceState = ((
    data: { __NA?: unknown; _N?: unknown } | null,
    unused: string,
    url?: string | URL | null
  ) => {
    record.passedMarker.push(Boolean(data && (data.__NA || data._N)));
    if (data?.__NA || data?._N) {
      return original(data, unused, url);
    }
    const current = window.history.state as {
      __NA?: unknown;
      __PRIVATE_NEXTJS_INTERNALS_TREE?: unknown;
    } | null;
    const next = data != null && typeof data === "object" ? { ...data } : {};
    if (current?.__NA) next.__NA = current.__NA;
    if (current?.__PRIVATE_NEXTJS_INTERNALS_TREE) {
      next.__PRIVATE_NEXTJS_INTERNALS_TREE =
        current.__PRIVATE_NEXTJS_INTERNALS_TREE;
    }
    if (url) record.canonical = String(url);
    return original(next, unused, url);
  }) as History["replaceState"];
  return () => {
    window.history.replaceState = original;
  };
}

function refreshRouter(
  record: { canonical: string },
  tree: { segment: string }
) {
  window.history.replaceState(
    {
      ...(window.history.state ?? {}),
      __NA: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: tree,
    },
    "",
    record.canonical
  );
}

function popstateWouldReload(): boolean {
  const state = window.history.state as { __NA?: unknown } | null;
  return !state?.__NA;
}

function fill() {
  fireEvent.change(field("Username *"), { target: { value: `  ${USERNAME}  ` } });
  fireEvent.change(field("New password *"), { target: { value: PASSWORD } });
  fireEvent.change(field("Confirm password *"), { target: { value: PASSWORD } });
}

describe("recovery token fragment helpers", () => {
  it("reads a token and drops it while keeping the rest of the URL", () => {
    expect(recoveryTokenFromHash(`#token=${encodeURIComponent("a+b/c=")}&stay=1`)).toBe(
      "a+b/c="
    );
    expect(recoveryTokenFromHash("#stay=1")).toBeNull();
    expect(recoveryTokenFromHash("#token=")).toBeNull();
    expect(recoveryTokenFromHash(`#token=${encodeURIComponent("a&b=c")}&section`)).toBe(
      "a&b=c"
    );
    expect(
      locationWithoutRecoveryToken(
        "https://shop.example/reset-password?from=email#token=secret&stay=1"
      )
    ).toBe("/reset-password?from=email#stay=1");
    expect(
      locationWithoutRecoveryToken("https://shop.example/reset-password#token=secret")
    ).toBe("/reset-password");
    expect(
      locationWithoutRecoveryToken(
        "https://shop.example/reset-password#token=abc&section"
      )
    ).toBe("/reset-password#section");
    expect(
      locationWithoutRecoveryToken(
        "https://shop.example/reset-password?from=email#intro&token=abc&section"
      )
    ).toBe("/reset-password?from=email#intro&section");
  });
});

describe("EP Account Password Reset registration", () => {
  it("registers the provider and field under the account provider", () => {
    expect(epAccountPasswordResetFormProviderMeta).toMatchObject({
      name: "plasmic-commerce-ep-account-password-reset-form-provider",
      displayName: "EP Account Password Reset Form Provider",
      importName: "EPAccountPasswordResetFormProvider",
      importPath: "@elasticpath/plasmic-ep-commerce-elastic-path",
      parentComponentName: "plasmic-commerce-ep-account-provider",
      providesData: true,
    });
    expect(epAccountPasswordResetFormProviderMeta.refActions?.submit).toMatchObject({
      displayName: "Submit",
      argTypes: [],
    });
    const slot = epAccountPasswordResetFormProviderMeta.props?.children as {
      type: string;
      defaultValue: { name: string; props: { name: string } }[];
    };
    expect(slot.type).toBe("slot");
    expect(slot.defaultValue.map((child) => child.props.name)).toEqual([
      "username",
      "newPassword",
      "confirmPassword",
    ]);
    expect(epAccountPasswordResetFieldMeta).toMatchObject({
      name: "plasmic-commerce-ep-account-password-reset-field",
      displayName: "EP Account Password Reset Field",
      importName: "EPAccountPasswordResetField",
      parentComponentName: "plasmic-commerce-ep-account-password-reset-form-provider",
    });
  });
});

describe("EP Account Password Reset form", () => {
  beforeEach(() => {
    mockUsePlasmicCanvasContext.mockReturnValue(false);
    window.history.replaceState(null, "", "/reset-password");
  });

  it("reads the fragment token, removes it, and submits the trimmed username", async () => {
    window.history.replaceState(
      { cart: "kept" },
      "",
      `/reset-password?from=email#token=${encodeURIComponent(OTP)}&stay=1`
    );
    const fetchMock = installFetch();
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} />);
    expect(window.location.pathname).toBe("/reset-password");
    expect(window.location.search).toBe("?from=email");
    expect(window.location.hash).toBe("#stay=1");
    expect(window.history.state).toEqual({ cart: "kept" });
    expect(document.body.textContent).not.toContain(OTP);
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(1);
    expect(JSON.parse(fetchMock.resetCalls()[0].init.body as string)).toEqual({
      username: USERNAME,
      recoveryToken: OTP,
      newPassword: PASSWORD,
    });
    expect(publishedForm()).toEqual({
      status: "submitted",
      isSubmitting: false,
      error: null,
    });
    expect(
      screen
        .getByTestId("data-provider-accountPasswordResetFormData")
        .getAttribute("data-value")
    ).not.toContain(OTP);
    expect(field("New password *").value).toBe("");
    expect(field("Confirm password *").value).toBe("");
    expect(field("Username *").value).toBe(`  ${USERNAME}  `);
  });

  it("prefers an explicit token and still clears the fragment", async () => {
    window.history.replaceState(null, "", `/reset-password#token=${OTP}`);
    const fetchMock = installFetch();
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} recoveryToken="prop-token" />);
    expect(window.location.hash).toBe("");
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(JSON.parse(fetchMock.resetCalls()[0].init.body as string).recoveryToken).toBe(
      "prop-token"
    );
  });

  it("does not call when the passwords differ or a field is empty", async () => {
    window.history.replaceState(null, "", `/reset-password#token=${OTP}`);
    const fetchMock = installFetch();
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} />);
    fireEvent.change(field("Username *"), { target: { value: USERNAME } });
    fireEvent.change(field("New password *"), { target: { value: PASSWORD } });
    fireEvent.change(field("Confirm password *"), { target: { value: "other" } });
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(0);
    expect(publishedForm().error).toEqual({
      code: "confirm_mismatch",
      message: "Passwords do not match.",
    });
    expect(field("Confirm password *").value).toBe("other");

    fireEvent.change(field("New password *"), { target: { value: "" } });
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(publishedForm().error.code).toBe("invalid_input");
    expect(fetchMock.resetCalls()).toHaveLength(0);
  });

  it("uses the same email message as the recovery route without importing it", () => {
    const formSource = readFileSync(
      path.join(__dirname, "../EPAccountPasswordResetFormProvider.tsx"),
      "utf8"
    );
    const recoverySource = readFileSync(
      path.join(__dirname, "../../auth/ep-plugin/account-password-recovery.ts"),
      "utf8"
    );
    const formMessage = formSource.match(
      /const EMAIL_USERNAME_MESSAGE = "([^"]*)";/
    )?.[1];
    const routeMessage = recoverySource.match(
      /export const RECOVERY_EMAIL_MESSAGE = "([^"]*)";/
    )?.[1];
    expect(formMessage).toBe("Enter a valid email address.");
    expect(formMessage).toBe(routeMessage);
    expect(formSource).not.toMatch(/account-password-recovery/);
  });

  it("shows a username-format invalid_input on the username field", async () => {
    window.history.replaceState(null, "", `/reset-password#token=${OTP}`);
    const message = "Enter a valid email address.";
    const fetchMock = installFetch({
      status: 400,
      body: { error: "invalid_input", code: "invalid_input", message },
    });
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} />);
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(1);
    expect(publishedForm().error).toEqual({ code: "invalid_input", message });
    expect(document.querySelector("[data-ep-field-error]")?.textContent).toBe(
      message
    );
  });

  it("keeps a body-shape invalid_input on the form", async () => {
    window.history.replaceState(null, "", `/reset-password#token=${OTP}`);
    const message =
      "Body must include { username, recoveryToken, newPassword }.";
    const fetchMock = installFetch({
      status: 400,
      body: { error: "invalid_input", code: "invalid_input", message },
    });
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} />);
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(1);
    expect(publishedForm().error).toEqual({ code: "invalid_input", message });
    expect(document.querySelector("[data-ep-field-error]")).toBeNull();
  });

  it("reports a missing token without calling", async () => {
    const fetchMock = installFetch();
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} />);
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(0);
    expect(publishedForm().error).toEqual({
      code: "invalid_recovery",
      message: "This recovery link is invalid or has expired.",
    });
  });

  it("publishes a safe failure and ignores a second click while the first is in flight", async () => {
    window.history.replaceState(null, "", `/reset-password#token=${OTP}`);
    const fetchMock = installFetch({
      hang: true,
      status: 400,
      body: {
        error: "invalid_recovery",
        code: "invalid_recovery",
        message: "This recovery link is invalid or has expired.",
      },
    });
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} />);
    fill();
    let first: Promise<void> = Promise.resolve();
    await act(async () => {
      first = formRef.current!.submit();
      await Promise.resolve();
    });
    expect(publishedForm().status).toBe("submitting");
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(1);
    await act(async () => {
      fetchMock.release();
      await first;
    });
    expect(publishedForm().error.code).toBe("invalid_recovery");
    expect(publishedForm().status).toBe("error");
    expect(
      screen
        .getByTestId("data-provider-accountPasswordResetFormData")
        .getAttribute("data-value")
    ).not.toContain(OTP);
    expect(field("New password *").value).toBe(PASSWORD);
  });

  it("does not redeem a token on the canvas, including a forced preview", async () => {
    mockUsePlasmicCanvasContext.mockReturnValue(true);
    window.history.replaceState(null, "", `/reset-password#token=${OTP}`);
    const fetchMock = installFetch();
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} previewState="invalidRecovery" />);
    expect(window.location.hash).toBe(`#token=${OTP}`);
    expect(publishedForm()).toEqual({
      status: "error",
      isSubmitting: false,
      error: {
        code: "invalid_recovery",
        message: "This recovery link is invalid or has expired.",
      },
    });
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(0);
    await act(async () => {
      window.history.pushState(null, "", `/reset-password#token=${OTP}&section`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.hash).toBe(`#token=${OTP}&section`);
    expect(fetchMock.resetCalls()).toHaveLength(0);
    expect(field("New password *").readOnly).toBe(true);
    expect(field("Username *").type).toBe("text");
    expect(field("New password *").type).toBe("password");
    expect(field("New password *").autocomplete).toBe("new-password");
  });

  it("uses an email input only for the username field", () => {
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} inputType="email" />);
    expect(field("Username *").type).toBe("email");
    expect(field("Username *").autocomplete).toBe("email");
    expect(field("Confirm password *").type).toBe("password");
  });

  it("replaces a captured token when a new fragment arrives and does not redeem it", async () => {
    window.history.replaceState(
      { cart: "kept" },
      "",
      `/reset-password#token=${encodeURIComponent(OTP)}&section`
    );
    const fetchMock = installFetch();
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} />);
    expect(window.location.hash).toBe("#section");
    const next = "second-otp-must-not-leak";
    await act(async () => {
      window.history.pushState(
        { cart: "kept" },
        "",
        `/reset-password?from=email#token=${encodeURIComponent(next)}&section`
      );
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.pathname).toBe("/reset-password");
    expect(window.location.search).toBe("?from=email");
    expect(window.location.hash).toBe("#section");
    expect(window.history.state).toEqual({ cart: "kept" });
    expect(document.body.textContent).not.toContain(next);
    expect(fetchMock.resetCalls()).toHaveLength(0);
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(1);
    expect(JSON.parse(fetchMock.resetCalls()[0].init.body as string).recoveryToken).toBe(
      next
    );
  });

  it("does not redeem again after success until a new fragment token arrives", async () => {
    window.history.replaceState(null, "", `/reset-password#token=${OTP}`);
    const fetchMock = installFetch();
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} />);
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(publishedForm().status).toBe("submitted");
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(1);
    expect(publishedForm().status).toBe("submitted");

    const next = "second-otp-must-not-leak";
    await act(async () => {
      window.history.pushState(
        null,
        "",
        `/reset-password#token=${encodeURIComponent(next)}&section`
      );
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.hash).toBe("#section");
    expect(publishedForm().status).toBe("idle");
    expect(fetchMock.resetCalls()).toHaveLength(1);
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(2);
    expect(JSON.parse(fetchMock.resetCalls()[1].init.body as string).recoveryToken).toBe(
      next
    );
  });

  it("omits the Next.js history marker so a router refresh does not restore the fragment", async () => {
    const otp = "synthetic-fragment-token";
    const tree = { segment: "reset" };
    const record = installRouterHistory(otp, tree);
    const formRef = React.createRef<ResetActions>();
    const restore = installNextHistoryPatch(record);
    try {
      render(<Form formRef={formRef} />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(historyStateForFragmentReplace({
        __NA: true,
        _N: true,
        cart: "kept",
      })).toEqual({ cart: "kept" });
      // The patch is already installed, so the first call keeps the marker and
      // only the follow-up lets the patch record the stripped URL.
      expect(record.passedMarker[0]).toBe(true);
      expect(record.passedMarker).toContain(false);
      expect(window.location.pathname).toBe("/reset-password");
      expect(window.location.search).toBe("?from=email");
      expect(window.location.hash).toBe("#section");
      expect(record.canonical).toBe("/reset-password?from=email#section");
      expect(document.body.textContent).not.toContain(otp);
      expect(window.history.state).toMatchObject({
        __NA: true,
        cart: "kept",
        __PRIVATE_NEXTJS_INTERNALS_TREE: tree,
      });
      refreshRouter(record, tree);
      expect(window.location.hash).toBe("#section");
      expect(window.location.search).toBe("?from=email");
      expect(window.history.state).toMatchObject({
        cart: "kept",
        __NA: true,
        __PRIVATE_NEXTJS_INTERNALS_TREE: tree,
      });
      expect(popstateWouldReload()).toBe(false);
      expect(String(window.location.href)).not.toContain(otp);
    } finally {
      restore();
    }
  });

  it("syncs the stripped URL after the history patch is installed", async () => {
    const otp = "synthetic-test-token";
    const tree = { segment: "reset" };
    const record = installRouterHistory(otp, tree);
    const seenDuringParentEffect: {
      hash: string;
      marker: unknown;
      canonicalHasToken: boolean;
    } = { hash: "", marker: undefined, canonicalHasToken: false };
    let restore = () => {};
    function InstallPatchAfterChildEffect() {
      useEffect(() => {
        seenDuringParentEffect.hash = window.location.hash;
        seenDuringParentEffect.marker = window.history.state?.__NA;
        seenDuringParentEffect.canonicalHasToken = record.canonical.includes(otp);
        restore = installNextHistoryPatch(record);
      });
      return <Form />;
    }
    try {
      render(<InstallPatchAfterChildEffect />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(seenDuringParentEffect.hash).toBe("#section");
      expect(seenDuringParentEffect.marker).toBe(true);
      expect(seenDuringParentEffect.canonicalHasToken).toBe(true);
      expect(record.passedMarker).toEqual([false]);
      expect(record.canonical).toBe("/reset-password?from=email#section");
      expect(window.location.hash).toBe("#section");
      expect(window.history.state).toMatchObject({
        __NA: true,
        cart: "kept",
        __PRIVATE_NEXTJS_INTERNALS_TREE: tree,
      });
      refreshRouter(record, tree);
      expect(window.location.hash).toBe("#section");
      expect(window.location.search).toBe("?from=email");
      expect(popstateWouldReload()).toBe(false);
      expect(String(window.location.href)).not.toContain(otp);
      expect(document.body.textContent).not.toContain(otp);
    } finally {
      restore();
    }
  });

  it("does not rewrite history after unmount", async () => {
    const otp = "synthetic-test-token";
    const tree = { segment: "reset" };
    const record = installRouterHistory(otp, tree);
    const queued: Array<() => void> = [];
    const originalQueue = global.queueMicrotask;
    global.queueMicrotask = ((callback: () => void) => {
      queued.push(callback);
    }) as typeof queueMicrotask;
    const formRef = React.createRef<ResetActions>();
    try {
      const view = render(<Form formRef={formRef} />);
      expect(window.location.hash).toBe("#section");
      expect(window.history.state).toMatchObject({ __NA: true, cart: "kept" });
      view.unmount();
      const restore = installNextHistoryPatch(record);
      queued.forEach((callback) => callback());
      restore();
      expect(record.passedMarker).toEqual([]);
      expect(record.canonical).toContain(otp);
      expect(window.location.hash).toBe("#section");
      expect(window.history.state).toMatchObject({ __NA: true, cart: "kept" });
    } finally {
      global.queueMicrotask = originalQueue;
    }
  });

  it("keeps a fragment token that arrives while a reset is in flight", async () => {
    const first = "synthetic-token-a";
    const second = "synthetic-token-b";
    window.history.replaceState(
      null,
      "",
      `/reset-password#token=${encodeURIComponent(first)}&section`
    );
    const fetchMock = installFetch({ hang: true, status: 200, body: {} });
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} />);
    fill();
    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = formRef.current!.submit();
    });
    expect(publishedForm().status).toBe("submitting");
    await act(async () => {
      window.history.pushState(
        null,
        "",
        `/reset-password#token=${encodeURIComponent(second)}&section`
      );
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.hash).toBe("#section");
    expect(fetchMock.resetCalls()).toHaveLength(1);
    await act(async () => {
      fetchMock.release();
      await pending;
    });
    expect(publishedForm().status).toBe("idle");
    expect(publishedForm().error).toBeNull();
    expect(
      JSON.parse(fetchMock.resetCalls()[0].init.body as string).recoveryToken
    ).toBe(first);
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(2);
    expect(
      JSON.parse(fetchMock.resetCalls()[1].init.body as string).recoveryToken
    ).toBe(second);
    expect(document.body.textContent).not.toContain(first);
    expect(document.body.textContent).not.toContain(second);
  });

  it("does not redeem an explicit token again after success", async () => {
    const fetchMock = installFetch();
    const formRef = React.createRef<ResetActions>();
    render(<Form formRef={formRef} recoveryToken="prop-token" />);
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.resetCalls()).toHaveLength(1);
    expect(publishedForm().status).toBe("submitted");
    expect(JSON.parse(fetchMock.resetCalls()[0].init.body as string).recoveryToken).toBe(
      "prop-token"
    );
  });
});
