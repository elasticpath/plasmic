/**
 * EPAccountPasswordRecoveryRequestFormProvider — asks Elastic Path to start password recovery.
 *
 * Owns the username and calls `useEpIdentity().requestPasswordRecovery`.
 * Leading and trailing whitespace is removed before that call. The identity
 * operation and the recovery route keep the username they are given.
 * It does not redeem a code or set a new password.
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
  useRef,
  useState,
} from "react";
import { epIdentityErrorCode } from "../identity/client";
import { useEpIdentity } from "../identity/useEpIdentity";
import { Registerable } from "../registerable";
import { useCanvasPreviewState } from "../utils/canvas-preview-state";

export type AccountPasswordRecoveryRequestFormStatus =
  | "idle"
  | "submitting"
  | "submitted"
  | "error";

export type AccountPasswordRecoveryRequestPreviewState =
  | "auto"
  | "idle"
  | "submitting"
  | "submitted"
  | "error"
  | "invalid";

export interface AccountPasswordRecoveryRequestFormError {
  code: string;
  message: string;
}

export interface AccountPasswordRecoveryRequestFormData {
  status: AccountPasswordRecoveryRequestFormStatus;
  isSubmitting: boolean;
  error: AccountPasswordRecoveryRequestFormError | null;
}

export interface AccountPasswordRecoveryRequestFormContextValue {
  username: string;
  fieldError: string | null;
  status: AccountPasswordRecoveryRequestFormStatus;
  error: AccountPasswordRecoveryRequestFormError | null;
  setUsername(value: string): void;
  submit(): Promise<void>;
}

const NOOP_FORM: AccountPasswordRecoveryRequestFormContextValue = {
  username: "",
  fieldError: null,
  status: "idle",
  error: null,
  setUsername: () => {},
  submit: async () => {},
};

export const AccountPasswordRecoveryRequestFormContext =
  React.createContext<AccountPasswordRecoveryRequestFormContextValue>(NOOP_FORM);

export function useAccountPasswordRecoveryRequestForm(): AccountPasswordRecoveryRequestFormContextValue {
  return useContext(AccountPasswordRecoveryRequestFormContext);
}

interface EPAccountPasswordRecoveryRequestFormProviderProps {
  children?: React.ReactNode;
  className?: string;
  previewState?: AccountPasswordRecoveryRequestPreviewState;
}

interface EPAccountPasswordRecoveryRequestFormProviderActions {
  submit(): Promise<void>;
  sendAgain(): Promise<void>;
}

const REQUIRED = "This field is required";
const REQUIRED_FORM = "Please complete the required fields.";
const RECOVERY_FAILED =
  "Password recovery could not be started. Please try again.";
const PREVIEW_ERROR: AccountPasswordRecoveryRequestFormError = {
  code: "upstream_error",
  message: RECOVERY_FAILED,
};
const PREVIEW_INVALID: AccountPasswordRecoveryRequestFormError = {
  code: "invalid_input",
  message: REQUIRED_FORM,
};

function failure(err: unknown): AccountPasswordRecoveryRequestFormError {
  return {
    code: epIdentityErrorCode(err) ?? "upstream_error",
    message: err instanceof Error && err.message ? err.message : RECOVERY_FAILED,
  };
}

export const EPAccountPasswordRecoveryRequestFormProvider = React.forwardRef<
  EPAccountPasswordRecoveryRequestFormProviderActions,
  EPAccountPasswordRecoveryRequestFormProviderProps
>(function EPAccountPasswordRecoveryRequestFormProvider(props, ref) {
  const { children, className, previewState } = props;
  const inEditor = !!usePlasmicCanvasContext();
  const preview = useCanvasPreviewState(previewState);
  const identity = useEpIdentity();
  const [username, setUsernameState] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [status, setStatus] = useState<AccountPasswordRecoveryRequestFormStatus>("idle");
  const [error, setError] = useState<AccountPasswordRecoveryRequestFormError | null>(
    null
  );
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const confirmedUsernameRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const setUsername = useCallback(
    (value: string) => {
      setUsernameState(value);
      setFieldError(null);
      if (
        confirmedUsernameRef.current !== null &&
        value.trim() !== confirmedUsernameRef.current
      ) {
        confirmedUsernameRef.current = null;
        setStatus("idle");
        setError(null);
        return;
      }
      if (error?.code === "invalid_input") {
        setError(null);
        setStatus("idle");
      }
    },
    [error]
  );

  const requestRecovery = useCallback(
    async (allowConfirmedRepeat: boolean) => {
      if (inEditor) return;
      if (submittingRef.current) return;
      const trimmed = username.trim();
      if (trimmed.length === 0) {
        setFieldError(REQUIRED);
        setStatus("error");
        setError({ code: "invalid_input", message: REQUIRED_FORM });
        return;
      }
      if (!allowConfirmedRepeat && confirmedUsernameRef.current === trimmed) {
        return;
      }

      submittingRef.current = true;
      setStatus("submitting");
      setError(null);
      setFieldError(null);
      try {
        await identity.requestPasswordRecovery({ username: trimmed });
      } catch (err) {
        if (!mountedRef.current) return;
        const next = failure(err);
        setStatus("error");
        setError(next);
        if (next.code === "invalid_input") setFieldError(next.message);
        submittingRef.current = false;
        return;
      }
      if (!mountedRef.current) return;
      confirmedUsernameRef.current = trimmed;
      setStatus("submitted");
      setError(null);
      submittingRef.current = false;
    },
    [inEditor, username, identity]
  );

  const submit = useCallback(
    () => requestRecovery(false),
    [requestRecovery]
  );
  const sendAgain = useCallback(
    () => requestRecovery(true),
    [requestRecovery]
  );

  useImperativeHandle(ref, () => ({ submit, sendAgain }), [submit, sendAgain]);

  const canvasPreview = inEditor && preview !== "auto" && preview !== "idle";
  const publishedStatus: AccountPasswordRecoveryRequestFormStatus = canvasPreview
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
        : null
    : error;
  const publishedFieldError =
    canvasPreview && preview === "invalid" ? REQUIRED : fieldError;

  const form = React.useMemo<AccountPasswordRecoveryRequestFormContextValue>(
    () => ({
      username,
      fieldError: publishedFieldError,
      status: publishedStatus,
      error: publishedError,
      setUsername,
      submit,
    }),
    [
      username,
      publishedFieldError,
      publishedStatus,
      publishedError,
      setUsername,
      submit,
    ]
  );

  const accountPasswordRecoveryRequestFormData =
    React.useMemo<AccountPasswordRecoveryRequestFormData>(
      () => ({
        status: publishedStatus,
        isSubmitting: publishedStatus === "submitting",
        error: publishedError,
      }),
      [publishedStatus, publishedError]
    );

  return (
    <AccountPasswordRecoveryRequestFormContext.Provider value={form}>
      <DataProvider
        name="accountPasswordRecoveryRequestFormData"
        data={accountPasswordRecoveryRequestFormData}
      >
        <div className={className} data-ep-account-password-recovery-request-form="">
          {children}
        </div>
      </DataProvider>
    </AccountPasswordRecoveryRequestFormContext.Provider>
  );
});

export const epAccountPasswordRecoveryRequestFormProviderMeta: CodeComponentMeta<EPAccountPasswordRecoveryRequestFormProviderProps> =
  {
    name: "plasmic-commerce-ep-account-password-recovery-request-form-provider",
    displayName: "EP Account Password Recovery Request Form Provider",
    description:
      "Starts password recovery for a username. Upstream HTTP 201, 202, and 404 become a confirmation. Upstream HTTP 400 and 422 become a fixed error, not that confirmation. The integration store verified for this feature returned 202 for both a known and a nonexistent username. Other stores are not guaranteed to do the same. Wire a button to the Submit action. Does not set a new password, and does not publish the username. Recovery email delivery is owned by the host.",
    props: {
      children: {
        type: "slot",
        defaultValue: [
          {
            type: "component",
            name: "plasmic-commerce-ep-account-password-recovery-request-field",
          },
        ],
      },
      previewState: {
        type: "choice",
        options: [
          { label: "Auto", value: "auto" },
          { label: "Idle", value: "idle" },
          { label: "Submitting", value: "submitting" },
          { label: "Submitted", value: "submitted" },
          { label: "Error", value: "error" },
          { label: "Invalid username", value: "invalid" },
        ],
        defaultValue: "auto",
        displayName: "Preview State",
        advanced: true,
        description:
          "Studio only. Auto and idle follow the form. The other values force that status on the canvas. Error uses the fixed recovery failure. Invalid uses the empty-username messages, not a profile-specific format rule. The canvas does not request password recovery. Published pages ignore this.",
      },
    },
    providesData: true,
    importPath: "@elasticpath/plasmic-ep-commerce-elastic-path",
    importName: "EPAccountPasswordRecoveryRequestFormProvider",
    parentComponentName: "plasmic-commerce-ep-account-provider",
    refActions: {
      submit: {
        displayName: "Submit",
        description:
          "Request password recovery for the username. No-op in the Studio canvas, while a request is already in progress, and again for a username that was just confirmed.",
        argTypes: [],
      },
      sendAgain: {
        displayName: "Send again",
        description:
          "Request recovery again for the current username, including one that was just confirmed. No-op in the Studio canvas and while a request is already in progress.",
        argTypes: [],
      },
    },
  };

export function registerEPAccountPasswordRecoveryRequestFormProvider(
  loader?: Registerable,
  customMeta?: CodeComponentMeta<EPAccountPasswordRecoveryRequestFormProviderProps>
) {
  const doRegisterComponent: typeof registerComponent = (...args) =>
    loader ? loader.registerComponent(...args) : registerComponent(...args);
  doRegisterComponent(
    EPAccountPasswordRecoveryRequestFormProvider,
    customMeta ?? epAccountPasswordRecoveryRequestFormProviderMeta
  );
}
