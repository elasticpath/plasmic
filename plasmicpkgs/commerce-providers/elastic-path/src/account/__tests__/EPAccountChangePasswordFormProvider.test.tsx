/** @jest-environment jsdom */

const mockUsePlasmicCanvasContext = jest.fn().mockReturnValue(false);
const mockAccount = { current: undefined as unknown };

/** Records useState writes after unmount. React 18 does not warn for them. */
let mockRecordProviderState = false;
const mockProviderStatePublications: unknown[] = [];

jest.mock("react", () => {
  const actual = jest.requireActual("react");
  return {
    ...actual,
    useState: (initial: unknown) => {
      const tuple = actual.useState(initial);
      const setState = tuple[1];
      const recordSetState = (value: unknown) => {
        if (mockRecordProviderState) {
          mockProviderStatePublications.push(
            typeof value === "function" ? value(tuple[0]) : value
          );
        }
        return setState(value);
      };
      return [tuple[0], recordSetState];
    },
  };
});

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
    useSelector: (key: string) =>
      key === "account" ? mockAccount.current : undefined,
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
  EPAccountChangePasswordFormProvider,
  epAccountChangePasswordFormProviderMeta,
} = require("../EPAccountChangePasswordFormProvider");
const {
  EPAccountChangePasswordField,
  epAccountChangePasswordFieldMeta,
} = require("../EPAccountChangePasswordField");

interface PasswordActions {
  submit(): Promise<void>;
}

const CURRENT = "current-secret-value";
const NEXT = "new-secret-value";
const CHANGE_URL = "/api/ep/ep/account/password/change";

function accountData(memberId: string | null, accountId: string | null) {
  return {
    state: memberId ? "selected" : "anonymous",
    accountMember: memberId
      ? { id: memberId, name: "Ada", email: "ada@example.com" }
      : null,
    selectedAccount: accountId ? { id: accountId, name: "Org" } : null,
    accountRoster: [],
    lapsedAccount: null,
    isLoading: false,
    isSelecting: false,
  };
}

function publishedForm() {
  return JSON.parse(
    screen
      .getByTestId("data-provider-accountChangePasswordFormData")
      .getAttribute("data-value")!
  );
}

function publishedRaw() {
  return screen
    .getByTestId("data-provider-accountChangePasswordFormData")
    .getAttribute("data-value")!;
}

function input(label: string) {
  return screen.getByLabelText(label) as HTMLInputElement;
}

function fill(
  current = CURRENT,
  next = NEXT,
  confirm = NEXT
) {
  fireEvent.change(input("Current password *"), { target: { value: current } });
  fireEvent.change(input("New password *"), { target: { value: next } });
  fireEvent.change(input("Confirm password *"), { target: { value: confirm } });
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
    calls.push({ url: String(url), init });
    if (String(url) !== CHANGE_URL) {
      return Promise.resolve(jsonResponse({}));
    }
    if (options?.hang) {
      return new Promise((resolve) => {
        release = () =>
          resolve(
            jsonResponse(
              options.body ?? {},
              options.status ?? 200
            )
          );
      });
    }
    return Promise.resolve(
      jsonResponse(options?.body ?? {}, options?.status ?? 200)
    );
  });
  global.fetch = fetchImpl as unknown as typeof fetch;
  return {
    fetchImpl,
    release: () => release(),
    changeCalls: () => calls.filter((call) => call.url === CHANGE_URL),
  };
}

function Form({
  memberId = "member-1",
  accountId = "account-1",
  previewState,
  formRef,
}: {
  memberId?: string | null;
  accountId?: string | null;
  previewState?: string;
  formRef: React.RefObject<PasswordActions>;
}) {
  mockAccount.current = accountData(memberId, accountId);
  return (
    <EPAccountChangePasswordFormProvider
      ref={formRef}
      previewState={previewState}
    >
      <EPAccountChangePasswordField name="currentPassword" />
      <EPAccountChangePasswordField name="newPassword" />
      <EPAccountChangePasswordField name="confirmPassword" />
    </EPAccountChangePasswordFormProvider>
  );
}

describe("EP Account Change Password registration", () => {
  it("registers the provider under EP Account Provider with a submit action", () => {
    expect(epAccountChangePasswordFormProviderMeta).toMatchObject({
      name: "plasmic-commerce-ep-account-change-password-form-provider",
      displayName: "EP Account Change Password Form Provider",
      importName: "EPAccountChangePasswordFormProvider",
      importPath: "@elasticpath/plasmic-ep-commerce-elastic-path",
      parentComponentName: "plasmic-commerce-ep-account-provider",
      providesData: true,
    });
    expect(
      epAccountChangePasswordFormProviderMeta.refActions?.submit
    ).toMatchObject({
      displayName: "Submit",
      argTypes: [],
    });
    const slot = epAccountChangePasswordFormProviderMeta.props?.children as {
      type: string;
      defaultValue: { name: string; props: { name: string } }[];
    };
    expect(slot.type).toBe("slot");
    expect(slot.defaultValue.map((child) => child.props.name)).toEqual([
      "currentPassword",
      "newPassword",
      "confirmPassword",
    ]);
    const preview = epAccountChangePasswordFormProviderMeta.props
      ?.previewState as { options: { value: string }[] };
    expect(preview.options.map((option) => option.value)).toEqual([
      "auto",
      "idle",
      "submitting",
      "submitted",
      "error",
      "confirmMismatch",
    ]);
  });

  it("registers the field under the form with the three password names", () => {
    expect(epAccountChangePasswordFieldMeta).toMatchObject({
      name: "plasmic-commerce-ep-account-change-password-field",
      displayName: "EP Account Change Password Field",
      importName: "EPAccountChangePasswordField",
      parentComponentName:
        "plasmic-commerce-ep-account-change-password-form-provider",
    });
    const name = epAccountChangePasswordFieldMeta.props?.name as {
      options: string[];
    };
    expect(name.options).toEqual([
      "currentPassword",
      "newPassword",
      "confirmPassword",
    ]);
  });
});

describe("EP Account Change Password form", () => {
  beforeEach(() => {
    mockUsePlasmicCanvasContext.mockReturnValue(false);
    mockRecordProviderState = false;
    mockProviderStatePublications.length = 0;
  });

  it("renders password inputs with the password autocomplete values", () => {
    const formRef = React.createRef<PasswordActions>();
    installFetch();
    render(<Form formRef={formRef} />);
    expect(input("Current password *")).toMatchObject({
      type: "password",
      autocomplete: "current-password",
    });
    expect(input("New password *")).toMatchObject({
      type: "password",
      autocomplete: "new-password",
    });
    expect(input("Confirm password *")).toMatchObject({
      type: "password",
      autocomplete: "new-password",
    });
  });

  it("keeps the three fields controlled", () => {
    const formRef = React.createRef<PasswordActions>();
    installFetch();
    render(<Form formRef={formRef} />);
    fill(" current ", " next ", " next ");
    expect(input("Current password *").value).toBe(" current ");
    expect(input("New password *").value).toBe(" next ");
    expect(input("Confirm password *").value).toBe(" next ");
  });

  it("sends only the current and new passwords, including surrounding spaces", async () => {
    const { changeCalls } = installFetch();
    const setItem = jest.spyOn(Storage.prototype, "setItem");
    const formRef = React.createRef<PasswordActions>();
    render(<Form formRef={formRef} />);
    fill("  current  ", "  next  ", "  next  ");
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(changeCalls()).toHaveLength(1);
    const init = changeCalls()[0].init;
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(JSON.parse(String(init.body))).toEqual({
      currentPassword: "  current  ",
      newPassword: "  next  ",
    });
    expect(String(init.body)).not.toMatch(/confirmPassword/);
    expect(publishedForm()).toEqual({
      status: "submitted",
      isSubmitting: false,
      error: null,
    });
    expect(input("Current password *").value).toBe("");
    expect(input("New password *").value).toBe("");
    expect(input("Confirm password *").value).toBe("");
    expect(publishedRaw()).not.toMatch(/current/);
    expect(publishedRaw()).not.toMatch(/next/);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it("submits a whitespace-only password without trimming it", async () => {
    const { changeCalls } = installFetch();
    const formRef = React.createRef<PasswordActions>();
    render(<Form formRef={formRef} />);
    fill("   ", "  ", "  ");
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(changeCalls()).toHaveLength(1);
    expect(JSON.parse(String(changeCalls()[0].init.body))).toEqual({
      currentPassword: "   ",
      newPassword: "  ",
    });
  });

  it("blocks an empty form and a confirmation mismatch without calling identity", async () => {
    const { changeCalls } = installFetch();
    const formRef = React.createRef<PasswordActions>();
    render(<Form formRef={formRef} />);
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(changeCalls()).toHaveLength(0);
    expect(publishedForm()).toEqual({
      status: "error",
      isSubmitting: false,
      error: {
        code: "invalid_input",
        message: "Please complete the required fields.",
      },
    });
    expect(screen.getAllByText("This field is required")).toHaveLength(3);

    fill(CURRENT, NEXT, "different-secret");
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(changeCalls()).toHaveLength(0);
    expect(publishedForm().error).toEqual({
      code: "confirm_mismatch",
      message: "Passwords do not match.",
    });
    expect(screen.getByText("Passwords do not match.")).toBeTruthy();
    expect(input("Current password *").value).toBe(CURRENT);
    expect(input("New password *").value).toBe(NEXT);
    expect(publishedRaw()).not.toMatch(CURRENT);
    expect(publishedRaw()).not.toMatch(NEXT);
  });

  it("does not submit when the confirm field is not mounted", async () => {
    const { changeCalls } = installFetch();
    const formRef = React.createRef<PasswordActions>();
    mockAccount.current = accountData("member-1", "account-1");
    render(
      <EPAccountChangePasswordFormProvider ref={formRef}>
        <EPAccountChangePasswordField name="currentPassword" />
        <EPAccountChangePasswordField name="newPassword" />
      </EPAccountChangePasswordFormProvider>
    );
    fireEvent.change(input("Current password *"), { target: { value: CURRENT } });
    fireEvent.change(input("New password *"), { target: { value: NEXT } });
    expect(screen.queryByLabelText("Confirm password *")).toBeNull();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(changeCalls()).toHaveLength(0);
    expect(publishedForm()).toEqual({
      status: "error",
      isSubmitting: false,
      error: {
        code: "invalid_input",
        message: "Please complete the required fields.",
      },
    });
    expect(input("Current password *").value).toBe(CURRENT);
    expect(input("New password *").value).toBe(NEXT);
  });

  it("invokes submit from a button and ignores a second click while one is in flight", async () => {
    const { changeCalls, release } = installFetch({ hang: true });
    const formRef = React.createRef<PasswordActions>();
    render(
      <Form formRef={formRef} />
    );
    fill();
    let first: Promise<void> | undefined;
    const button = document.createElement("button");
    button.textContent = "Change password";
    button.onclick = () => {
      const pending = formRef.current!.submit();
      if (!first) first = pending;
    };
    document.body.appendChild(button);

    act(() => {
      button.click();
    });
    expect(publishedForm()).toEqual({
      status: "submitting",
      isSubmitting: true,
      error: null,
    });
    expect(input("New password *").readOnly).toBe(true);
    act(() => {
      button.click();
    });
    expect(changeCalls()).toHaveLength(1);

    await act(async () => {
      release();
      await first;
    });
    expect(changeCalls()).toHaveLength(1);
    expect(publishedForm().status).toBe("submitted");
    button.remove();
  });

  it("publishes the server's safe error and keeps the passwords for a retry", async () => {
    const { changeCalls } = installFetch({
      status: 401,
      body: {
        code: "current_password_invalid",
        error: "current_password_invalid",
        message: "The current password is incorrect.",
        detail: "upstream detail must not surface",
      },
    });
    const formRef = React.createRef<PasswordActions>();
    const { rerender } = render(<Form formRef={formRef} />);
    fill();
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(publishedForm()).toEqual({
      status: "error",
      isSubmitting: false,
      error: {
        code: "current_password_invalid",
        message: "The current password is incorrect.",
      },
    });
    expect(publishedRaw()).not.toMatch(/upstream detail/);
    expect(publishedRaw()).not.toMatch(CURRENT);
    expect(input("Current password *").value).toBe(CURRENT);
    expect(input("New password *").value).toBe(NEXT);

    global.fetch = jest.fn(() =>
      Promise.resolve(jsonResponse({}))
    ) as unknown as typeof fetch;
    rerender(<Form formRef={formRef} />);
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(changeCalls()).toHaveLength(1);
    expect(publishedForm().status).toBe("submitted");
    expect(input("Current password *").value).toBe("");
  });

  it("drops a late result after the member or selected account changes", async () => {
    const { release } = installFetch({ hang: true });
    const formRef = React.createRef<PasswordActions>();
    const { rerender } = render(<Form formRef={formRef} />);
    fill();
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = formRef.current!.submit();
    });
    expect(publishedForm().status).toBe("submitting");

    rerender(<Form formRef={formRef} memberId="member-2" />);
    expect(input("Current password *").value).toBe("");
    expect(input("New password *").value).toBe("");
    expect(input("Confirm password *").value).toBe("");
    expect(publishedForm()).toEqual({
      status: "idle",
      isSubmitting: false,
      error: null,
    });

    await act(async () => {
      release();
      await pending;
    });
    expect(publishedForm()).toEqual({
      status: "idle",
      isSubmitting: false,
      error: null,
    });
    expect(publishedRaw()).not.toMatch(CURRENT);

    fill("other-current", "other-next", "other-next");
    rerender(
      <Form formRef={formRef} memberId="member-2" accountId="account-2" />
    );
    expect(input("Current password *").value).toBe("");
    expect(publishedForm().status).toBe("idle");
  });

  it("drops a late result after switching away and back to the same member", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let releaseFirst: () => void = () => {};
    let changeCount = 0;
    global.fetch = jest.fn((url: string, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      if (String(url) !== CHANGE_URL) {
        return Promise.resolve(jsonResponse({}));
      }
      changeCount += 1;
      if (changeCount === 1) {
        return new Promise((resolve) => {
          releaseFirst = () => resolve(jsonResponse({}));
        });
      }
      return Promise.resolve(jsonResponse({}));
    }) as unknown as typeof fetch;

    const formRef = React.createRef<PasswordActions>();
    const { rerender } = render(<Form formRef={formRef} />);
    fill();
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = formRef.current!.submit();
    });
    expect(publishedForm().status).toBe("submitting");

    rerender(<Form formRef={formRef} memberId="member-2" />);
    rerender(
      <Form formRef={formRef} memberId="member-1" accountId="account-1" />
    );
    expect(publishedForm()).toEqual({
      status: "idle",
      isSubmitting: false,
      error: null,
    });
    expect(input("Current password *").value).toBe("");

    await act(async () => {
      releaseFirst();
      await pending;
    });
    expect(publishedForm()).toEqual({
      status: "idle",
      isSubmitting: false,
      error: null,
    });
    expect(input("Current password *").value).toBe("");
    expect(input("New password *").value).toBe("");
    expect(input("Confirm password *").value).toBe("");

    fill("other-current", "other-next", "other-next");
    await act(async () => {
      await formRef.current!.submit();
    });
    const changeCalls = calls.filter((call) => call.url === CHANGE_URL);
    expect(changeCalls).toHaveLength(2);
    expect(JSON.parse(String(changeCalls[1].init.body))).toEqual({
      currentPassword: "other-current",
      newPassword: "other-next",
    });
    expect(publishedForm().status).toBe("submitted");
    expect(input("Current password *").value).toBe("");
  });

  it("does not publish form state for a response that arrives after unmount", async () => {
    const { release } = installFetch({ hang: true });
    const formRef = React.createRef<PasswordActions>();
    const { unmount } = render(<Form formRef={formRef} />);
    fill();
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = formRef.current!.submit();
    });
    unmount();
    mockRecordProviderState = true;
    mockProviderStatePublications.length = 0;
    await act(async () => {
      release();
      await pending;
    });
    expect(mockProviderStatePublications).toEqual([]);

    mockRecordProviderState = false;
    render(<Form formRef={React.createRef()} />);
    expect(input("Current password *").value).toBe("");
    expect(input("New password *").value).toBe("");
    expect(input("Confirm password *").value).toBe("");
    expect(publishedForm()).toEqual({
      status: "idle",
      isSubmitting: false,
      error: null,
    });
  });

  it.each([undefined, "auto", "idle"])(
    "does not submit from the canvas when preview state is %s",
    async (previewState) => {
      mockUsePlasmicCanvasContext.mockReturnValue(true);
      const { changeCalls } = installFetch();
      const formRef = React.createRef<PasswordActions>();
      render(<Form formRef={formRef} previewState={previewState} />);
      await act(async () => {
        await formRef.current!.submit();
      });
      expect(changeCalls()).toHaveLength(0);
      expect(publishedForm()).toEqual({
        status: "idle",
        isSubmitting: false,
        error: null,
      });
    }
  );

  it("does not change a password from the canvas, including a forced preview", async () => {
    mockUsePlasmicCanvasContext.mockReturnValue(true);
    const { changeCalls } = installFetch();
    const formRef = React.createRef<PasswordActions>();
    const { rerender } = render(
      <Form formRef={formRef} previewState="error" />
    );
    fill();
    expect(input("Current password *").value).toBe("");
    expect(input("Current password *").readOnly).toBe(true);
    await act(async () => {
      await formRef.current!.submit();
    });
    expect(changeCalls()).toHaveLength(0);
    expect(publishedForm()).toEqual({
      status: "error",
      isSubmitting: false,
      error: {
        code: "current_password_invalid",
        message: "The current password is incorrect.",
      },
    });
    expect(publishedRaw()).not.toMatch(CURRENT);
    expect(publishedRaw()).not.toMatch(NEXT);

    rerender(<Form formRef={formRef} previewState="confirmMismatch" />);
    expect(publishedForm().error).toEqual({
      code: "confirm_mismatch",
      message: "Passwords do not match.",
    });
    rerender(<Form formRef={formRef} previewState="submitting" />);
    expect(publishedForm()).toEqual({
      status: "submitting",
      isSubmitting: true,
      error: null,
    });
    rerender(<Form formRef={formRef} previewState="submitted" />);
    expect(publishedForm()).toEqual({
      status: "submitted",
      isSubmitting: false,
      error: null,
    });

    mockUsePlasmicCanvasContext.mockReturnValue(false);
    rerender(<Form formRef={formRef} previewState="error" />);
    expect(publishedForm()).toEqual({
      status: "idle",
      isSubmitting: false,
      error: null,
    });
  });
});
