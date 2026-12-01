/**
 * EPAccountChangePasswordField — one password input for the change-password form.
 * Reads and writes the surrounding EP Account Change Password Form Provider.
 */

import { usePlasmicCanvasContext } from "@plasmicapp/host";
import registerComponent, {
  CodeComponentMeta,
} from "@plasmicapp/host/registerComponent";
import React, { useEffect } from "react";
import { Registerable } from "../registerable";
import { useAccountChangePasswordForm } from "./EPAccountChangePasswordFormProvider";

type PasswordFieldName = "currentPassword" | "newPassword" | "confirmPassword";

interface EPAccountChangePasswordFieldProps {
  className?: string;
  name?: PasswordFieldName;
  label?: string;
}

const DEFAULT_LABEL: Record<PasswordFieldName, string> = {
  currentPassword: "Current password",
  newPassword: "New password",
  confirmPassword: "Confirm password",
};

const AUTOCOMPLETE: Record<PasswordFieldName, string> = {
  currentPassword: "current-password",
  newPassword: "new-password",
  confirmPassword: "new-password",
};

function isPasswordFieldName(name: string): name is PasswordFieldName {
  return (
    name === "currentPassword" ||
    name === "newPassword" ||
    name === "confirmPassword"
  );
}

export function EPAccountChangePasswordField(
  props: EPAccountChangePasswordFieldProps
) {
  const { className, name = "currentPassword", label: labelProp } = props;
  const label =
    labelProp ?? (isPasswordFieldName(name) ? DEFAULT_LABEL[name] : "");
  const inEditor = !!usePlasmicCanvasContext();
  const form = useAccountChangePasswordForm();
  const id = `ep-account-change-password-${name}`;

  useEffect(() => {
    if (!isPasswordFieldName(name)) return;
    form.registerField(name);
    return () => form.unregisterField(name);
    // register/unregister are stable; re-run only when the field identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  if (!isPasswordFieldName(name)) return null;

  const value = form.values[name] ?? "";
  const error = form.errors[name] ?? null;
  const locked = inEditor || form.status === "submitting";

  return (
    <div
      className={className}
      data-ep-form-field=""
      data-ep-field-state={error ? "invalid" : undefined}
    >
      <input
        id={id}
        data-ep-field-input=""
        type="password"
        placeholder=" "
        value={value}
        required
        autoComplete={AUTOCOMPLETE[name]}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          if (locked) return;
          form.setField(name, e.target.value);
        }}
        readOnly={locked}
      />
      <label data-ep-field-label="" htmlFor={id}>
        {label} *
      </label>
      {error ? <span data-ep-field-error="">{error}</span> : null}
    </div>
  );
}

export const epAccountChangePasswordFieldMeta: CodeComponentMeta<EPAccountChangePasswordFieldProps> =
  {
    name: "plasmic-commerce-ep-account-change-password-field",
    displayName: "EP Account Change Password Field",
    description:
      "Current, new, or confirm-password input for the EP Account Change Password Form Provider. Registers with that form and renders its validation error. Read-only in the Studio canvas and while the password change is submitting. Does not publish the value.",
    props: {
      name: {
        type: "choice",
        options: ["currentPassword", "newPassword", "confirmPassword"],
        defaultValue: "currentPassword",
        displayName: "Name",
      },
      label: { type: "string" },
    },
    importPath: "@elasticpath/plasmic-ep-commerce-elastic-path",
    importName: "EPAccountChangePasswordField",
    parentComponentName:
      "plasmic-commerce-ep-account-change-password-form-provider",
  };

export function registerEPAccountChangePasswordField(
  loader?: Registerable,
  customMeta?: CodeComponentMeta<EPAccountChangePasswordFieldProps>
) {
  const doRegisterComponent: typeof registerComponent = (...args) =>
    loader ? loader.registerComponent(...args) : registerComponent(...args);
  doRegisterComponent(
    EPAccountChangePasswordField,
    customMeta ?? epAccountChangePasswordFieldMeta
  );
}
