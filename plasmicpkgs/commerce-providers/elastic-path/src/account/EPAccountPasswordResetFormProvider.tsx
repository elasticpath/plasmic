/**
 * EPAccountPasswordResetFormProvider — redeems a recovery code and sets a new password.
 *
 * Owns the username and the two password fields. The recovery code comes from
 * the URL fragment `#token=`, or from the `recoveryToken` prop when that prop
 * is a non-empty string. The fragment is removed with `history.replaceState`
 * after the value is kept for this form. That first call keeps the current
 * history entry, including App Router markers, so the token leaves the address
 * bar without breaking back navigation. When those markers are present, a
 * later call runs only after the router's own history patch is installed and
 * leaves the markers off, so the router records the stripped URL. Confirmation
 * is checked here and is not sent. The shopper session is left as it was.
 */

import { DataProvider, usePlasmicCanvasContext } from "@plasmicapp/host";
import registerComponent, {
  CodeComponentMeta,
} from "@plasmicapp/host/registerComponent";
import React, {
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { epIdentityErrorCode } from "../identity/client";
import { useEpIdentity } from "../identity/useEpIdentity";
import { Registerable } from "../registerable";
import { useCanvasPreviewState } from "../utils/canvas-preview-state";

type PasswordResetFieldName = "username" | "newPassword" | "confirmPassword";

export type AccountPasswordResetFormStatus =
  | "idle"
  | "submitting"
  | "submitted"
  | "error";

export type AccountPasswordResetPreviewState =
  | "auto"
  | "idle"
  | "submitting"
  | "submitted"
  | "error"
  | "invalid"
  | "confirmMismatch"
  | "invalidRecovery";

export interface AccountPasswordResetFormError {
  code: string;
  message: string;
}

export interface AccountPasswordResetFormData {
  status: AccountPasswordResetFormStatus;
  isSubmitting: boolean;
  error: AccountPasswordResetFormError | null;
}

export interface AccountPasswordResetFormContextValue {
  values: Record<PasswordResetFieldName, string>;
  errors: Record<PasswordResetFieldName, string | null>;
  status: AccountPasswordResetFormStatus;
  error: AccountPasswordResetFormError | null;
  setField(name: PasswordResetFieldName, value: string): void;
  submit(): Promise<void>;
}

const EMPTY_VALUES: Record<PasswordResetFieldName, string> = {
  username: "",
  newPassword: "",
  confirmPassword: "",
};

const EMPTY_ERRORS: Record<PasswordResetFieldName, string | null> = {
  username: null,
  newPassword: null,
  confirmPassword: null,
};

const NOOP_FORM: AccountPasswordResetFormContextValue = {
  values: EMPTY_VALUES,
  errors: EMPTY_ERRORS,
  status: "idle",
  error: null,
  setField: () => {},
  submit: async () => {},
};

export const AccountPasswordResetFormContext =
  React.createContext<AccountPasswordResetFormContextValue>(NOOP_FORM);

export function useAccountPasswordResetForm(): AccountPasswordResetFormContextValue {
  return useContext(AccountPasswordResetFormContext);
}

interface EPAccountPasswordResetFormProviderProps {
  children?: React.ReactNode;
  className?: string;
  recoveryToken?: string;
  previewState?: AccountPasswordResetPreviewState;
}

interface EPAccountPasswordResetFormProviderActions {
  submit(): Promise<void>;
}

const REQUIRED = "This field is required";
const REQUIRED_FORM = "Please complete the required fields.";
const PASSWORDS_MISMATCH = "Passwords do not match.";
const INVALID_RECOVERY = "This recovery link is invalid or has expired.";
const RESET_FAILED =
  "The password could not be reset. Request a new recovery link and try again.";
const PREVIEW_ERROR: AccountPasswordResetFormError = {
  code: "upstream_error",
  message: RESET_FAILED,
};
const PREVIEW_INVALID: AccountPasswordResetFormError = {
  code: "invalid_input",
  message: REQUIRED_FORM,
};
const PREVIEW_MISMATCH: AccountPasswordResetFormError = {
  code: "confirm_mismatch",
  message: PASSWORDS_MISMATCH,
};
const PREVIEW_RECOVERY: AccountPasswordResetFormError = {
  code: "invalid_recovery",
  message: INVALID_RECOVERY,
};

function failure(err: unknown): AccountPasswordResetFormError {
  return {
    code: epIdentityErrorCode(err) ?? "upstream_error",
    message: err instanceof Error && err.message ? err.message : RESET_FAILED,
  };
}

function hashBody(hash: string): string {
  return hash.startsWith("#") ? hash.slice(1) : hash;
}

function decodeHashComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isTokenComponent(part: string): boolean {
  const eq = part.indexOf("=");
  if (eq < 0) return false;
  return decodeHashComponent(part.slice(0, eq)) === "token";
}

/**
 * The first `token` component, decoded. Other components are ignored.
 * `encodeURIComponent` is the link contract. `+` stays `+`.
 */
export function recoveryTokenFromHash(hash: string): string | null {
  const raw = hashBody(hash);
  if (!raw) return null;
  for (const part of raw.split("&")) {
    if (!isTokenComponent(part)) continue;
    const value = decodeHashComponent(part.slice(part.indexOf("=") + 1));
    if (value.length > 0) return value;
  }
  return null;
}

const ROUTER_HISTORY_MARKERS = ["__NA", "_N"] as const;

export function historyStateForFragmentReplace(state: unknown): unknown {
  if (state == null || typeof state !== "object" || Array.isArray(state)) {
    return state ?? null;
  }
  const next: Record<string, unknown> = { ...(state as Record<string, unknown>) };
  for (const marker of ROUTER_HISTORY_MARKERS) {
    delete next[marker];
  }
  return next;
}

function stateHasRouterMarker(state: unknown): boolean {
  if (state == null || typeof state !== "object" || Array.isArray(state)) {
    return false;
  }
  return ROUTER_HISTORY_MARKERS.some((marker) =>
    Object.prototype.hasOwnProperty.call(state, marker)
  );
}

/** Next assigns its own replaceState onto the history instance. */
function historyApiIsPatched(): boolean {
  return window.history.replaceState !== History.prototype.replaceState;
}

function visibleLocation(): string {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

/**
 * Drops every `token` component and leaves the other fragment text in order.
 */
export function locationWithoutRecoveryToken(href: string): string {
  const url = new URL(href);
  const raw = hashBody(url.hash);
  if (!raw || !raw.split("&").some(isTokenComponent)) {
    return `${url.pathname}${url.search}${url.hash}`;
  }
  const kept = raw.split("&").filter((part) => !isTokenComponent(part));
  const next = kept.join("&");
  return `${url.pathname}${url.search}${next ? `#${next}` : ""}`;
}

export const EPAccountPasswordResetFormProvider = React.forwardRef<
  EPAccountPasswordResetFormProviderActions,
  EPAccountPasswordResetFormProviderProps
>(function EPAccountPasswordResetFormProvider(props, ref) {
  const { children, className, recoveryToken, previewState } = props;
  const inEditor = !!usePlasmicCanvasContext();
  const preview = useCanvasPreviewState(previewState);
  const identity = useEpIdentity();
  const [values, setValues] = useState(EMPTY_VALUES);
  const [errors, setErrors] = useState(EMPTY_ERRORS);
  const [status, setStatus] = useState<AccountPasswordResetFormStatus>("idle");
  const [error, setError] = useState<AccountPasswordResetFormError | null>(null);
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const fragmentTokenRef = useRef<string | null>(null);
  const succeededTokenRef = useRef<string | null>(null);
  const pendingRouterSyncRef = useRef<string | null>(null);
  const routerSyncGenerationRef = useRef(0);
  const statusRef = useRef(status);
  const errorRef = useRef(error);
  statusRef.current = status;
  errorRef.current = error;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyFragment = useCallback(() => {
    const captured = recoveryTokenFromHash(window.location.hash);
    if (!captured) return;
    const previous = fragmentTokenRef.current;
    fragmentTokenRef.current = captured;
    const next = locationWithoutRecoveryToken(window.location.href);
    const state = window.history.state;
    // Keep the current entry. Passing a router marker through makes Next's
    // patched replaceState write the URL and skip its canonical-URL update.
    // Omitting the marker before that patch exists drops the marker on the
    // native call. The follow-up below syncs the canonical URL once the patch
    // is installed.
    window.history.replaceState(state, "", next);
    pendingRouterSyncRef.current = stateHasRouterMarker(state) ? next : null;
    if (captured === previous || submittingRef.current) return;
    const explicit =
      typeof recoveryToken === "string" && recoveryToken.length > 0
        ? recoveryToken
        : null;
    const active = explicit ?? captured;
    if (succeededTokenRef.current && active === succeededTokenRef.current) {
      return;
    }
    if (statusRef.current !== "idle" || errorRef.current) {
      statusRef.current = "idle";
      errorRef.current = null;
      setStatus("idle");
      setError(null);
    }
  }, [recoveryToken]);

  const syncStrippedUrl = useCallback(() => {
    const next = pendingRouterSyncRef.current;
    if (!next || !mountedRef.current || !historyApiIsPatched()) return;
    if (visibleLocation() !== next) {
      pendingRouterSyncRef.current = null;
      return;
    }
    pendingRouterSyncRef.current = null;
    window.history.replaceState(
      historyStateForFragmentReplace(window.history.state),
      "",
      next
    );
  }, []);

  const scheduleRouterSync = useCallback(() => {
    const generation = ++routerSyncGenerationRef.current;
    queueMicrotask(() => {
      if (routerSyncGenerationRef.current !== generation) return;
      syncStrippedUrl();
    });
  }, [syncStrippedUrl]);

  // HistoryUpdater writes the canonical URL (still including the token) in an
  // insertion effect, before this layout effect and before paint. Strip the
  // visible token here. The router's replaceState patch is installed in a
  // parent effect, which has not run yet.
  useLayoutEffect(() => {
    if (inEditor || typeof window === "undefined") return;
    applyFragment();
  }, [inEditor, applyFragment]);

  useEffect(() => {
    if (inEditor || typeof window === "undefined") return;
    applyFragment();
    // Queued from this child effect, so the callback runs after the parent
    // effect that installs the history patch.
    scheduleRouterSync();
    const onHashChange = () => {
      applyFragment();
      scheduleRouterSync();
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      routerSyncGenerationRef.current += 1;
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [inEditor, applyFragment, scheduleRouterSync]);

  const setField = useCallback((name: PasswordResetFieldName, value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => (prev[name] ? { ...prev, [name]: null } : prev));
  }, []);

  const activeRecoveryToken = useCallback(() => {
    const explicit =
      typeof recoveryToken === "string" && recoveryToken.length > 0
        ? recoveryToken
        : null;
    return explicit ?? fragmentTokenRef.current;
  }, [recoveryToken]);

  const fragmentWasReplaced = useCallback(
    (requestToken: string) => {
      if (fragmentTokenRef.current === requestToken) return false;
      const nextToken = activeRecoveryToken();
      return nextToken != null && nextToken !== requestToken;
    },
    [activeRecoveryToken]
  );

  const submit = useCallback(async () => {
    if (inEditor) return;
    if (submittingRef.current) return;

    const explicit =
      typeof recoveryToken === "string" && recoveryToken.length > 0
        ? recoveryToken
        : null;
    const token = explicit ?? fragmentTokenRef.current;
    if (
      statusRef.current === "submitted" &&
      (!token || token === succeededTokenRef.current)
    ) {
      return;
    }

    const nextErrors = { ...EMPTY_ERRORS };
    let missing = false;
    const username = values.username.trim();
    if (username.length === 0) {
      missing = true;
      nextErrors.username = REQUIRED;
    }
    if (values.newPassword.length === 0) {
      missing = true;
      nextErrors.newPassword = REQUIRED;
    }
    if (values.confirmPassword.length === 0) {
      missing = true;
      nextErrors.confirmPassword = REQUIRED;
    }
    if (missing) {
      setErrors(nextErrors);
      statusRef.current = "error";
      setStatus("error");
      setError({ code: "invalid_input", message: REQUIRED_FORM });
      return;
    }
    if (values.confirmPassword !== values.newPassword) {
      setErrors({ ...EMPTY_ERRORS, confirmPassword: PASSWORDS_MISMATCH });
      statusRef.current = "error";
      setStatus("error");
      setError({ code: "confirm_mismatch", message: PASSWORDS_MISMATCH });
      return;
    }

    if (!token) {
      setErrors(EMPTY_ERRORS);
      statusRef.current = "error";
      setStatus("error");
      setError({ code: "invalid_recovery", message: INVALID_RECOVERY });
      return;
    }

    const newPassword = values.newPassword;
    submittingRef.current = true;
    statusRef.current = "submitting";
    setStatus("submitting");
    setError(null);
    setErrors(EMPTY_ERRORS);
    try {
      await identity.resetPassword({
        username,
        recoveryToken: token,
        newPassword,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      if (fragmentWasReplaced(token)) {
        statusRef.current = "idle";
        errorRef.current = null;
        setStatus("idle");
        setError(null);
        submittingRef.current = false;
        return;
      }
      const next = failure(err);
      statusRef.current = "error";
      errorRef.current = next;
      setStatus("error");
      setError(next);
      if (next.code === "invalid_input") {
        setErrors({ ...EMPTY_ERRORS, username: next.message });
      }
      submittingRef.current = false;
      return;
    }
    if (!mountedRef.current) return;
    succeededTokenRef.current = token;
    const replaced = fragmentWasReplaced(token);
    if (fragmentTokenRef.current === token) {
      fragmentTokenRef.current = null;
    }
    setValues((prev) => ({
      ...prev,
      newPassword: "",
      confirmPassword: "",
    }));
    setErrors(EMPTY_ERRORS);
    if (replaced) {
      statusRef.current = "idle";
      errorRef.current = null;
      setStatus("idle");
      setError(null);
    } else {
      statusRef.current = "submitted";
      errorRef.current = null;
      setStatus("submitted");
      setError(null);
    }
    submittingRef.current = false;
  }, [inEditor, values, identity, recoveryToken, fragmentWasReplaced]);

  useImperativeHandle(ref, () => ({ submit }), [submit]);

  const canvasPreview = inEditor && preview !== "auto" && preview !== "idle";
  const publishedStatus: AccountPasswordResetFormStatus = canvasPreview
    ? preview === "submitting"
      ? "submitting"
      : preview === "submitted"
        ? "submitted"
        : "error"
    : status;
  const publishedError = canvasPreview
    ? preview === "error"
      ? PREVIEW_ERROR
      : preview === "invalid"
        ? PREVIEW_INVALID
        : preview === "confirmMismatch"
          ? PREVIEW_MISMATCH
          : preview === "invalidRecovery"
            ? PREVIEW_RECOVERY
            : null
    : error;
  const publishedErrors: Record<PasswordResetFieldName, string | null> =
    canvasPreview
      ? preview === "invalid"
        ? {
            username: REQUIRED,
            newPassword: REQUIRED,
            confirmPassword: REQUIRED,
          }
        : preview === "confirmMismatch"
          ? { ...EMPTY_ERRORS, confirmPassword: PASSWORDS_MISMATCH }
          : EMPTY_ERRORS
      : errors;

  const form = React.useMemo<AccountPasswordResetFormContextValue>(
    () => ({
      values,
      errors: publishedErrors,
      status: publishedStatus,
      error: publishedError,
      setField,
      submit,
    }),
    [values, publishedErrors, publishedStatus, publishedError, setField, submit]
  );

  const accountPasswordResetFormData =
    React.useMemo<AccountPasswordResetFormData>(
      () => ({
        status: publishedStatus,
        isSubmitting: publishedStatus === "submitting",
        error: publishedError,
      }),
      [publishedStatus, publishedError]
    );

  return (
    <AccountPasswordResetFormContext.Provider value={form}>
      <DataProvider
        name="accountPasswordResetFormData"
        data={accountPasswordResetFormData}
      >
        <div className={className} data-ep-account-password-reset-form="">
          {children}
        </div>
      </DataProvider>
    </AccountPasswordResetFormContext.Provider>
  );
});

export const epAccountPasswordResetFormProviderMeta: CodeComponentMeta<EPAccountPasswordResetFormProviderProps> =
  {
    name: "plasmic-commerce-ep-account-password-reset-form-provider",
    displayName: "EP Account Password Reset Form Provider",
    description:
      "Redeems a recovery code and sets a new password. The shopper types their username. The code is read from the #token= fragment and then removed from the address bar, unless Recovery Token is a non-empty string, which is sent instead. Wire a button to the Submit action. Confirmation is checked here and is not sent. Does not sign the shopper in, and does not publish the username, passwords, or recovery code. Studio Canvas does not redeem a code. Studio Live Preview can.",
    props: {
      children: {
        type: "slot",
        defaultValue: [
          {
            type: "component",
            name: "plasmic-commerce-ep-account-password-reset-field",
            props: { name: "username" },
          },
          {
            type: "component",
            name: "plasmic-commerce-ep-account-password-reset-field",
            props: { name: "newPassword" },
          },
          {
            type: "component",
            name: "plasmic-commerce-ep-account-password-reset-field",
            props: { name: "confirmPassword" },
          },
        ],
      },
      recoveryToken: {
        type: "string",
        displayName: "Recovery Token",
        advanced: true,
        description:
          "Optional. A non-empty value is sent instead of the URL fragment. The fragment is still removed when it contains token. Do not bind this to a query parameter.",
      },
      previewState: {
        type: "choice",
        options: [
          { label: "Auto", value: "auto" },
          { label: "Idle", value: "idle" },
          { label: "Submitting", value: "submitting" },
          { label: "Submitted", value: "submitted" },
          { label: "Error", value: "error" },
          { label: "Invalid fields", value: "invalid" },
          { label: "Confirmation mismatch", value: "confirmMismatch" },
          { label: "Invalid recovery link", value: "invalidRecovery" },
        ],
        defaultValue: "auto",
        displayName: "Preview State",
        advanced: true,
        description:
          "Studio only. Auto and idle follow the form. The other values force that status on the canvas. The canvas does not redeem a recovery code or change a password. Published pages ignore this.",
      },
    },
    providesData: true,
    importPath: "@elasticpath/plasmic-ep-commerce-elastic-path",
    importName: "EPAccountPasswordResetFormProvider",
    parentComponentName: "plasmic-commerce-ep-account-provider",
    refActions: {
      submit: {
        displayName: "Submit",
        description:
          "Redeem the recovery code and set the new password. No-op in the Studio canvas, while a reset is already in progress, and again after success until a new recovery code is available.",
        argTypes: [],
      },
    },
  };

export function registerEPAccountPasswordResetFormProvider(
  loader?: Registerable,
  customMeta?: CodeComponentMeta<EPAccountPasswordResetFormProviderProps>
) {
  const doRegisterComponent: typeof registerComponent = (...args) =>
    loader ? loader.registerComponent(...args) : registerComponent(...args);
  doRegisterComponent(
    EPAccountPasswordResetFormProvider,
    customMeta ?? epAccountPasswordResetFormProviderMeta
  );
}
