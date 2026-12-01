/**
 * EPAccountChangePasswordFormProvider — changes the signed-in member's password.
 *
 * Owns the three password fields and calls `useEpIdentity().changePassword`
 * with the current and new passwords.
 */

import {
  DataProvider,
  usePlasmicCanvasContext,
  useSelector,
} from "@plasmicapp/host";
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
import type { AccountContext } from "./types";

type PasswordField = "currentPassword" | "newPassword" | "confirmPassword";
export type AccountChangePasswordFormStatus =
  | "idle"
  | "submitting"
  | "submitted"
  | "error";

export type AccountChangePasswordPreviewState =
  | "auto"
  | "idle"
  | "submitting"
  | "submitted"
  | "error"
  | "confirmMismatch";

export interface AccountChangePasswordFormError {
  code: string;
  message: string;
}

export interface AccountChangePasswordFormData {
  status: AccountChangePasswordFormStatus;
  isSubmitting: boolean;
  error: AccountChangePasswordFormError | null;
}

export interface AccountChangePasswordFormContextValue {
  values: Record<PasswordField, string>;
  errors: Record<PasswordField, string | null>;
  status: AccountChangePasswordFormStatus;
  error: AccountChangePasswordFormError | null;
  setField(name: PasswordField, value: string): void;
  registerField(name: PasswordField): void;
  unregisterField(name: PasswordField): void;
  submit(): Promise<void>;
}

const EMPTY_VALUES: Record<PasswordField, string> = {
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
};

const EMPTY_ERRORS: Record<PasswordField, string | null> = {
  currentPassword: null,
  newPassword: null,
  confirmPassword: null,
};

const NOOP_FORM: AccountChangePasswordFormContextValue = {
  values: EMPTY_VALUES,
  errors: EMPTY_ERRORS,
  status: "idle",
  error: null,
  setField: () => {},
  registerField: () => {},
  unregisterField: () => {},
  submit: async () => {},
};

export const AccountChangePasswordFormContext =
  React.createContext<AccountChangePasswordFormContextValue>(NOOP_FORM);

export function useAccountChangePasswordForm(): AccountChangePasswordFormContextValue {
  return useContext(AccountChangePasswordFormContext);
}

interface EPAccountChangePasswordFormProviderProps {
  children?: React.ReactNode;
  className?: string;
  previewState?: AccountChangePasswordPreviewState;
}

interface EPAccountChangePasswordFormProviderActions {
  submit(): Promise<void>;
}

const REQUIRED = "This field is required";
const REQUIRED_FORM = "Please complete the required fields.";
const PASSWORDS_MISMATCH = "Passwords do not match.";
const CHANGE_FAILED = "The password could not be changed. Please try again.";
const PREVIEW_ERROR: AccountChangePasswordFormError = {
  code: "current_password_invalid",
  message: "The current password is incorrect.",
};
const PREVIEW_MISMATCH: AccountChangePasswordFormError = {
  code: "confirm_mismatch",
  message: PASSWORDS_MISMATCH,
};

function failure(err: unknown): AccountChangePasswordFormError {
  return {
    code: epIdentityErrorCode(err) ?? "upstream_error",
    message: err instanceof Error && err.message ? err.message : CHANGE_FAILED,
  };
}

function scopeOf(account: AccountContext | undefined): string {
  return `${account?.accountMember?.id ?? ""}:${account?.selectedAccount?.id ?? ""}`;
}

export const EPAccountChangePasswordFormProvider = React.forwardRef<
  EPAccountChangePasswordFormProviderActions,
  EPAccountChangePasswordFormProviderProps
>(function EPAccountChangePasswordFormProvider(props, ref) {
  const { children, className, previewState } = props;
  const inEditor = !!usePlasmicCanvasContext();
  const preview = useCanvasPreviewState(previewState);
  const account = useSelector("account") as AccountContext | undefined;
  const scopeKey = scopeOf(account);
  const identity = useEpIdentity();
  const [values, setValues] = useState(EMPTY_VALUES);
  const [errors, setErrors] = useState(EMPTY_ERRORS);
  const [status, setStatus] = useState<AccountChangePasswordFormStatus>("idle");
  const [error, setError] = useState<AccountChangePasswordFormError | null>(
    null
  );
  const [seenScope, setSeenScope] = useState(scopeKey);
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const scopeRef = useRef<string | null>(null);
  const generationRef = useRef(0);
  const registry = useRef<Set<PasswordField>>(new Set());

  if (scopeRef.current !== scopeKey) {
    scopeRef.current = scopeKey;
    generationRef.current += 1;
    submittingRef.current = false;
  }
  if (seenScope !== scopeKey) {
    setSeenScope(scopeKey);
    setValues(EMPTY_VALUES);
    setErrors(EMPTY_ERRORS);
    setStatus("idle");
    setError(null);
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const registerField = useCallback((name: PasswordField) => {
    registry.current.add(name);
  }, []);

  const unregisterField = useCallback((name: PasswordField) => {
    registry.current.delete(name);
  }, []);

  const setField = useCallback((name: PasswordField, value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => (prev[name] ? { ...prev, [name]: null } : prev));
  }, []);

  const submit = useCallback(async () => {
    if (inEditor) return;
    if (submittingRef.current) return;

    const nextErrors = { ...EMPTY_ERRORS };
    let missing = false;
    if (values.currentPassword.length === 0) {
      missing = true;
      nextErrors.currentPassword = REQUIRED;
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
      setStatus("error");
      setError({ code: "invalid_input", message: REQUIRED_FORM });
      return;
    }
    if (values.confirmPassword !== values.newPassword) {
      setErrors({ ...EMPTY_ERRORS, confirmPassword: PASSWORDS_MISMATCH });
      setStatus("error");
      setError({ code: "confirm_mismatch", message: PASSWORDS_MISMATCH });
      return;
    }

    const capturedScope = scopeRef.current;
    const capturedGeneration = generationRef.current;
    const currentPassword = values.currentPassword;
    const newPassword = values.newPassword;
    submittingRef.current = true;
    setStatus("submitting");
    setError(null);
    setErrors(EMPTY_ERRORS);
    const still = () =>
      mountedRef.current &&
      scopeRef.current === capturedScope &&
      generationRef.current === capturedGeneration;
    try {
      await identity.changePassword({ currentPassword, newPassword });
    } catch (err) {
      if (!still()) return;
      setStatus("error");
      setError(failure(err));
      submittingRef.current = false;
      return;
    }
    if (!still()) return;
    setValues(EMPTY_VALUES);
    setErrors(EMPTY_ERRORS);
    setStatus("submitted");
    setError(null);
    submittingRef.current = false;
  }, [inEditor, values, identity]);

  useImperativeHandle(ref, () => ({ submit }), [submit]);

  const form = React.useMemo<AccountChangePasswordFormContextValue>(
    () => ({
      values,
      errors,
      status,
      error,
      setField,
      registerField,
      unregisterField,
      submit,
    }),
    [values, errors, status, error, setField, registerField, unregisterField, submit]
  );

  const canvasPreview = inEditor && preview !== "auto" && preview !== "idle";
  const publishedStatus: AccountChangePasswordFormStatus = canvasPreview
    ? preview === "submitting"
      ? "submitting"
      : preview === "submitted"
        ? "submitted"
        : "error"
    : status;
  const publishedError = canvasPreview
    ? preview === "error"
      ? PREVIEW_ERROR
      : preview === "confirmMismatch"
        ? PREVIEW_MISMATCH
        : null
    : error;
  const accountChangePasswordFormData =
    React.useMemo<AccountChangePasswordFormData>(
      () => ({
        status: publishedStatus,
        isSubmitting: publishedStatus === "submitting",
        error: publishedError,
      }),
      [publishedStatus, publishedError]
    );

  return (
    <AccountChangePasswordFormContext.Provider value={form}>
      <DataProvider
        name="accountChangePasswordFormData"
        data={accountChangePasswordFormData}
      >
        <div className={className} data-ep-account-change-password-form="">
          {children}
        </div>
      </DataProvider>
    </AccountChangePasswordFormContext.Provider>
  );
});

export const epAccountChangePasswordFormProviderMeta: CodeComponentMeta<EPAccountChangePasswordFormProviderProps> =
  {
    name: "plasmic-commerce-ep-account-change-password-form-provider",
    displayName: "EP Account Change Password Form Provider",
    description:
      "Changes the signed-in account member's password, then leaves the shopper session as it was. Wire a button to the Submit action. Confirmation is always required, checked here, and is not sent, including when the confirm field is left out of the slot. Does not publish the passwords.",
    props: {
      children: {
        type: "slot",
        defaultValue: [
          {
            type: "component",
            name: "plasmic-commerce-ep-account-change-password-field",
            props: { name: "currentPassword" },
          },
          {
            type: "component",
            name: "plasmic-commerce-ep-account-change-password-field",
            props: { name: "newPassword" },
          },
          {
            type: "component",
            name: "plasmic-commerce-ep-account-change-password-field",
            props: { name: "confirmPassword" },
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
          { label: "Confirmation mismatch", value: "confirmMismatch" },
        ],
        defaultValue: "auto",
        displayName: "Preview State",
        advanced: true,
        description:
          "Studio only. Auto and idle follow the form. The other values force that status on the canvas, with a fixed safe message for Error and Confirmation mismatch. The canvas does not change a password. Published pages ignore this.",
      },
    },
    providesData: true,
    importPath: "@elasticpath/plasmic-ep-commerce-elastic-path",
    importName: "EPAccountChangePasswordFormProvider",
    parentComponentName: "plasmic-commerce-ep-account-provider",
    refActions: {
      submit: {
        displayName: "Submit",
        description:
          "Change the password when the current password, new password, and confirmation are filled and the confirmation matches. Confirmation is required even when that field is not in the slot. No-op in the Studio canvas and while a change is already in progress.",
        argTypes: [],
      },
    },
  };

export function registerEPAccountChangePasswordFormProvider(
  loader?: Registerable,
  customMeta?: CodeComponentMeta<EPAccountChangePasswordFormProviderProps>
) {
  const doRegisterComponent: typeof registerComponent = (...args) =>
    loader ? loader.registerComponent(...args) : registerComponent(...args);
  doRegisterComponent(
    EPAccountChangePasswordFormProvider,
    customMeta ?? epAccountChangePasswordFormProviderMeta
  );
}
