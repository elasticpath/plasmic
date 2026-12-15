/**
 * EPAccountPasswordResetField — one input for the password reset form.
 * Reads and writes the surrounding EP Account Password Reset Form Provider.
 */

import { usePlasmicCanvasContext } from "@plasmicapp/host";
import registerComponent, {
  CodeComponentMeta,
} from "@plasmicapp/host/registerComponent";
import React from "react";
import { Registerable } from "../registerable";
import { useAccountPasswordResetForm } from "./EPAccountPasswordResetFormProvider";

type PasswordResetFieldName = "username" | "newPassword" | "confirmPassword";
type UsernameInputType = "text" | "email";

interface EPAccountPasswordResetFieldProps {
  className?: string;
  name?: PasswordResetFieldName;
  label?: string;
  inputType?: UsernameInputType;
}

const DEFAULT_LABEL: Record<PasswordResetFieldName, string> = {
  username: "Username",
  newPassword: "New password",
  confirmPassword: "Confirm password",
};

function isFieldName(name: string): name is PasswordResetFieldName {
  return (
    name === "username" || name === "newPassword" || name === "confirmPassword"
  );
}

export function EPAccountPasswordResetField(
  props: EPAccountPasswordResetFieldProps
) {
  const { className, name = "username", label: labelProp, inputType = "text" } =
    props;
  const label = labelProp ?? (isFieldName(name) ? DEFAULT_LABEL[name] : "");
  const inEditor = !!usePlasmicCanvasContext();
  const form = useAccountPasswordResetForm();
  const id = `ep-account-password-reset-${name}-${React.useId()}`;

  if (!isFieldName(name)) return null;

  const value = form.values[name] ?? "";
  const error = form.errors[name] ?? null;
  const locked = inEditor || form.status === "submitting";
  const isPassword = name !== "username";
  const type = isPassword ? "password" : inputType;
  const autoComplete = isPassword
    ? "new-password"
    : inputType === "email"
      ? "email"
      : "username";

  return (
    <div
      className={className}
      data-ep-form-field=""
      data-ep-field-state={error ? "invalid" : undefined}
    >
      <input
        id={id}
        data-ep-field-input=""
        type={type}
        placeholder=" "
        value={value}
        required
        autoComplete={autoComplete}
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

export const epAccountPasswordResetFieldMeta: CodeComponentMeta<EPAccountPasswordResetFieldProps> =
  {
    name: "plasmic-commerce-ep-account-password-reset-field",
    displayName: "EP Account Password Reset Field",
    description:
      "Username, new-password, or confirm-password input for the EP Account Password Reset Form Provider. Password fields are password inputs with autocomplete new-password. Username is text unless Input Type is email, which changes the input and autocomplete only. Renders its validation error. Read-only in the Studio canvas and while the reset is submitting. Does not publish the value.",
    props: {
      name: {
        type: "choice",
        options: ["username", "newPassword", "confirmPassword"],
        defaultValue: "username",
        displayName: "Name",
      },
      label: { type: "string" },
      inputType: {
        type: "choice",
        options: ["text", "email"],
        defaultValue: "text",
        displayName: "Input Type",
        description:
          "Applies to the username field only. Password fields stay password inputs.",
      },
    },
    importPath: "@elasticpath/plasmic-ep-commerce-elastic-path",
    importName: "EPAccountPasswordResetField",
    parentComponentName: "plasmic-commerce-ep-account-password-reset-form-provider",
  };

export function registerEPAccountPasswordResetField(
  loader?: Registerable,
  customMeta?: CodeComponentMeta<EPAccountPasswordResetFieldProps>
) {
  const doRegisterComponent: typeof registerComponent = (...args) =>
    loader ? loader.registerComponent(...args) : registerComponent(...args);
  doRegisterComponent(
    EPAccountPasswordResetField,
    customMeta ?? epAccountPasswordResetFieldMeta
  );
}
