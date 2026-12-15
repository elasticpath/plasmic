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

import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";

const {
  EPAccountPasswordResetFormProvider,
  epAccountPasswordResetFormProviderMeta,
  recoveryTokenFromHash,
  locationWithoutRecoveryToken,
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
