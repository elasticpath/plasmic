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
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const {
  EPAccountPasswordRecoveryRequestFormProvider,
  epAccountPasswordRecoveryRequestFormProviderMeta,
} = require("../EPAccountPasswordRecoveryRequestFormProvider");
const {
  EPAccountPasswordRecoveryRequestField,
  epAccountPasswordRecoveryRequestFieldMeta,
} = require("../EPAccountPasswordRecoveryRequestField");
const { EPAccountProvider } = require("../EPAccountProvider");

interface RecoveryActions {
  submit(): Promise<void>;
  sendAgain(): Promise<void>;
}

const RECOVERY_URL = "/api/ep/ep/account/password/recovery/request";
const USERNAME = "shopper-42";

function publishedAccount() {
  return JSON.parse(
    screen.getByTestId("data-provider-account").getAttribute("data-value")!
  );
}

function publishedForm() {
  return JSON.parse(
    screen
      .getByTestId("data-provider-accountPasswordRecoveryRequestFormData")
      .getAttribute("data-value")!
  );
}

function input() {
  return screen.getByLabelText("Username *") as HTMLInputElement;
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
    const isRecovery = String(url) === RECOVERY_URL;
    calls.push({ url: String(url), init });
    if (!isRecovery) {
      return Promise.resolve(jsonResponse({}));
    }
    const recoveryCount = calls.filter((call) => call.url === RECOVERY_URL).length;
    if (options?.hang && recoveryCount === 1) {
      return new Promise((resolve) => {
        release = () =>
          resolve(jsonResponse(options.body ?? {}, options.status ?? 200));
      });
    }
    return Promise.resolve(
      jsonResponse(options?.body ?? {}, options?.status ?? 200)
    );
  });
  global.fetch = fetchImpl as unknown as typeof fetch;
  return {
    release: () => release(),
    recoveryCalls: () => calls.filter((call) => call.url === RECOVERY_URL),
  };
}

function Form({
  previewState,
  inputType,
  formRef,
}: {
  previewState?: string;
  inputType?: "text" | "email";
  formRef: React.RefObject<RecoveryActions>;
}) {
  return (
    <EPAccountPasswordRecoveryRequestFormProvider
      ref={formRef}
      previewState={previewState}
    >
      <EPAccountPasswordRecoveryRequestField inputType={inputType} />
    </EPAccountPasswordRecoveryRequestFormProvider>
  );
}

describe("EP Account Password Recovery Request registration", () => {
  it("registers the provider under EP Account Provider with a submit action", () => {
    expect(epAccountPasswordRecoveryRequestFormProviderMeta).toMatchObject({
      name: "plasmic-commerce-ep-account-password-recovery-request-form-provider",
      displayName: "EP Account Password Recovery Request Form Provider",
      importName: "EPAccountPasswordRecoveryRequestFormProvider",
      importPath: "@elasticpath/plasmic-ep-commerce-elastic-path",
      parentComponentName: "plasmic-commerce-ep-account-provider",
      providesData: true,
    });
    expect(
      epAccountPasswordRecoveryRequestFormProviderMeta.refActions?.submit
    ).toMatchObject({
      displayName: "Submit",
      argTypes: [],
    });
    expect(
      epAccountPasswordRecoveryRequestFormProviderMeta.refActions?.sendAgain
    ).toMatchObject({
      displayName: "Send again",
      argTypes: [],
    });
    const slot = epAccountPasswordRecoveryRequestFormProviderMeta.props?.children as {
      type: string;
      defaultValue: { name: string }[];
    };
    expect(slot.type).toBe("slot");
    expect(slot.defaultValue.map((child) => child.name)).toEqual([
      "plasmic-commerce-ep-account-password-recovery-request-field",
    ]);
    const preview = epAccountPasswordRecoveryRequestFormProviderMeta.props
      ?.previewState as { options: { value: string }[] };
    expect(preview.options.map((option) => option.value)).toEqual([
      "auto",
      "idle",
      "submitting",
      "submitted",
      "error",
      "invalid",
    ]);
  });

  it("registers a text-or-email username field under the provider", () => {
    expect(epAccountPasswordRecoveryRequestFieldMeta).toMatchObject({
      name: "plasmic-commerce-ep-account-password-recovery-request-field",
      displayName: "EP Account Password Recovery Request Field",
      importName: "EPAccountPasswordRecoveryRequestField",
      parentComponentName:
        "plasmic-commerce-ep-account-password-recovery-request-form-provider",
    });
    const inputType = epAccountPasswordRecoveryRequestFieldMeta.props?.inputType as {
      options: string[];
      defaultValue: string;
    };
    expect(inputType.options).toEqual(["text", "email"]);
    expect(inputType.defaultValue).toBe("text");
  });
});

describe("EP Account Password Recovery Request form", () => {
  beforeEach(() => {
    mockUsePlasmicCanvasContext.mockReturnValue(false);
  });

  it("sends the trimmed username and then confirms without publishing it", async () => {
    const fetchMock = installFetch();
    const formRef = React.createRef<RecoveryActions>();
    render(<Form formRef={formRef} />);
    fireEvent.change(input(), { target: { value: `  ${USERNAME}  ` } });
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.recoveryCalls()).toHaveLength(1);
    expect(JSON.parse(fetchMock.recoveryCalls()[0].init.body as string)).toEqual(
      { username: USERNAME }
    );
    expect(publishedForm()).toEqual({
      status: "submitted",
      isSubmitting: false,
      error: null,
    });
    expect(
      screen
        .getByTestId("data-provider-accountPasswordRecoveryRequestFormData")
        .getAttribute("data-value")
    ).not.toContain(USERNAME);
  });

  it("submits from an anonymous shopper session with no account member", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    global.fetch = jest.fn((url: string, init: RequestInit = {}) => {
      const target = String(url);
      calls.push({ url: target, init });
      if (target.endsWith("/get-session")) {
        return Promise.resolve(
          jsonResponse({ session: { id: "sess-anon" } })
        );
      }
      return Promise.resolve(jsonResponse({}));
    }) as unknown as typeof fetch;
    const formRef = React.createRef<RecoveryActions>();
    render(
      <EPAccountProvider>
        <Form formRef={formRef} />
      </EPAccountProvider>
    );
    expect(input()).toBeTruthy();
    await waitFor(() => {
      expect(publishedAccount()).toMatchObject({
        state: "anonymous",
        accountMember: null,
      });
    });
    fireEvent.change(input(), { target: { value: `  ${USERNAME}  ` } });
    await act(async () => {
      await formRef.current!.submit();
    });
    const recovery = calls.filter((call) => call.url === RECOVERY_URL);
    expect(recovery).toHaveLength(1);
    expect(JSON.parse(recovery[0].init.body as string)).toEqual({
      username: USERNAME,
    });
    expect(publishedForm().status).toBe("submitted");
    expect(
      calls.some((call) => call.url.includes("/account/member"))
    ).toBe(false);
  });

  it("does not call when the username is empty", async () => {
    const fetchMock = installFetch();
    const formRef = React.createRef<RecoveryActions>();
    render(<Form formRef={formRef} />);
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.recoveryCalls()).toHaveLength(0);
    expect(publishedForm().error).toMatchObject({ code: "invalid_input" });
    expect(screen.getByText("This field is required")).toBeTruthy();
  });

  it("ignores a second submit while the first is in flight and after confirmation", async () => {
    const fetchMock = installFetch({ hang: true });
    const formRef = React.createRef<RecoveryActions>();
    render(<Form formRef={formRef} />);
    fireEvent.change(input(), { target: { value: USERNAME } });
    let first: Promise<void> = Promise.resolve();
    await act(async () => {
      first = formRef.current!.submit();
      await formRef.current!.submit();
    });
    expect(fetchMock.recoveryCalls()).toHaveLength(1);
    await act(async () => {
      fetchMock.release();
      await first;
    });
    expect(publishedForm().status).toBe("submitted");
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.recoveryCalls()).toHaveLength(1);
    fireEvent.change(input(), { target: { value: "other-name" } });
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.recoveryCalls()).toHaveLength(2);
    expect(publishedForm().status).toBe("submitted");
  });

  it("shows a username validation error on the field and clears it when the username changes", async () => {
    installFetch({
      status: 400,
      body: {
        code: "invalid_input",
        message: "Enter a valid email address.",
        detail: "raw-upstream-must-not-show",
      },
    });
    const formRef = React.createRef<RecoveryActions>();
    render(<Form formRef={formRef} />);
    fireEvent.change(input(), { target: { value: USERNAME } });
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(publishedForm().error).toEqual({
      code: "invalid_input",
      message: "Enter a valid email address.",
    });
    expect(screen.getByText("Enter a valid email address.")).toBeTruthy();
    expect(screen.queryByText("raw-upstream-must-not-show")).toBeNull();
    fireEvent.change(input(), { target: { value: "other-name" } });
    expect(screen.queryByText("Enter a valid email address.")).toBeNull();
    expect(publishedForm()).toMatchObject({ status: "idle", error: null });
  });

  it("keeps an upstream failure on the form and off the field", async () => {
    installFetch({
      status: 502,
      body: {
        code: "upstream_error",
        message: "Password recovery could not be started. Please try again.",
      },
    });
    const formRef = React.createRef<RecoveryActions>();
    render(<Form formRef={formRef} />);
    fireEvent.change(input(), { target: { value: USERNAME } });
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(publishedForm().error.code).toBe("upstream_error");
    expect(screen.queryByText(/could not be started/)).toBeNull();
  });

  it("gives each field instance its own id", () => {
    const first = React.createRef<RecoveryActions>();
    const second = React.createRef<RecoveryActions>();
    render(
      <>
        <Form formRef={first} />
        <Form formRef={second} />
      </>
    );
    const inputs = screen.getAllByLabelText("Username *") as HTMLInputElement[];
    expect(inputs).toHaveLength(2);
    expect(inputs[0].id).not.toBe(inputs[1].id);
    expect(inputs[0].id.startsWith("ep-account-password-recovery-request-")).toBe(true);
    expect(inputs[1].id.startsWith("ep-account-password-recovery-request-")).toBe(true);
    expect(inputs[0].labels?.[0]?.htmlFor).toBe(inputs[0].id);
    expect(inputs[1].labels?.[0]?.htmlFor).toBe(inputs[1].id);
  });

  it("does not repeat a confirmed username until send again", async () => {
    const fetchMock = installFetch();
    const formRef = React.createRef<RecoveryActions>();
    render(<Form formRef={formRef} />);
    fireEvent.change(input(), { target: { value: USERNAME } });
    await act(async () => {
      await formRef.current!.submit();
    });
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.recoveryCalls()).toHaveLength(1);
    await act(async () => {
      await formRef.current!.sendAgain();
    });
    expect(fetchMock.recoveryCalls()).toHaveLength(2);
    expect(JSON.parse(fetchMock.recoveryCalls()[1].init.body as string)).toEqual(
      { username: USERNAME }
    );
    expect(publishedForm().status).toBe("submitted");
  });

  it("ignores send again while the first request is in flight", async () => {
    const fetchMock = installFetch({ hang: true });
    const formRef = React.createRef<RecoveryActions>();
    render(<Form formRef={formRef} />);
    fireEvent.change(input(), { target: { value: USERNAME } });
    let first: Promise<void> = Promise.resolve();
    await act(async () => {
      first = formRef.current!.submit();
      await formRef.current!.sendAgain();
    });
    expect(fetchMock.recoveryCalls()).toHaveLength(1);
    await act(async () => {
      fetchMock.release();
      await first;
    });
    expect(publishedForm().status).toBe("submitted");
  });

  it("publishes a safe error and does not confirm", async () => {
    installFetch({
      status: 502,
      body: {
        code: "upstream_error",
        message: "Password recovery could not be started. Please try again.",
        token: "secret-token",
      },
    });
    const formRef = React.createRef<RecoveryActions>();
    render(<Form formRef={formRef} />);
    fireEvent.change(input(), { target: { value: USERNAME } });
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(publishedForm()).toMatchObject({
      status: "error",
      isSubmitting: false,
      error: {
        code: "upstream_error",
        message: "Password recovery could not be started. Please try again.",
      },
    });
    expect(JSON.stringify(publishedForm())).not.toContain("secret-token");
  });

  it("uses a text input by default and an email input when asked", () => {
    const formRef = React.createRef<RecoveryActions>();
    const { unmount } = render(<Form formRef={formRef} />);
    expect(input().type).toBe("text");
    expect(input().autocomplete).toBe("username");
    unmount();
    render(<Form formRef={formRef} inputType="email" />);
    expect(input().type).toBe("email");
    expect(input().autocomplete).toBe("email");
  });

  it("does not request recovery from the canvas", async () => {
    mockUsePlasmicCanvasContext.mockReturnValue({});
    const fetchMock = installFetch();
    const formRef = React.createRef<RecoveryActions>();
    render(<Form formRef={formRef} previewState="error" />);
    fireEvent.change(input(), { target: { value: USERNAME } });
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(fetchMock.recoveryCalls()).toHaveLength(0);
    expect(input().readOnly).toBe(true);
    expect(publishedForm()).toMatchObject({
      status: "error",
      error: {
        code: "upstream_error",
        message: "Password recovery could not be started. Please try again.",
      },
    });
    expect(JSON.stringify(publishedForm())).not.toContain(USERNAME);
  });

  it.each([
    ["submitting", "submitting", true],
    ["submitted", "submitted", false],
    ["invalid", "error", false],
  ] as const)(
    "previews %s without a request",
    async (preview, status, submitting) => {
      mockUsePlasmicCanvasContext.mockReturnValue({});
      const fetchMock = installFetch();
      const formRef = React.createRef<RecoveryActions>();
      render(<Form formRef={formRef} previewState={preview} />);
      expect(fetchMock.recoveryCalls()).toHaveLength(0);
      expect(publishedForm().status).toBe(status);
      expect(publishedForm().isSubmitting).toBe(submitting);
      if (preview === "invalid") {
        expect(publishedForm().error).toEqual({
          code: "invalid_input",
          message: "Please complete the required fields.",
        });
        expect(screen.getByText("This field is required")).toBeTruthy();
        expect(screen.queryByText(/email/i)).toBeNull();
      }
    }
  );
});
