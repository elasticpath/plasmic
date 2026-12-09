/**
 * EPAccountForgotPasswordField — username input for the forgot-password form.
 * Reads and writes the surrounding EP Account Forgot Password Form Provider.
 */

import { usePlasmicCanvasContext } from "@plasmicapp/host";
import registerComponent, {
  CodeComponentMeta,
} from "@plasmicapp/host/registerComponent";
import React from "react";
import { Registerable } from "../registerable";
import { useAccountForgotPasswordForm } from "./EPAccountForgotPasswordFormProvider";

type ForgotPasswordInputType = "text" | "email";

interface EPAccountForgotPasswordFieldProps {
  className?: string;
  label?: string;
  inputType?: ForgotPasswordInputType;
}

export function EPAccountForgotPasswordField(
  props: EPAccountForgotPasswordFieldProps
) {
  const { className, label = "Username", inputType = "text" } = props;
  const inEditor = !!usePlasmicCanvasContext();
  const form = useAccountForgotPasswordForm();
  const id = `ep-account-forgot-password-${React.useId()}`;
  const error = form.fieldError;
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
        type={inputType}
        placeholder=" "
        value={form.username}
        required
        autoComplete={inputType === "email" ? "email" : "username"}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          if (locked) return;
          form.setUsername(e.target.value);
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

export const epAccountForgotPasswordFieldMeta: CodeComponentMeta<EPAccountForgotPasswordFieldProps> =
  {
    name: "plasmic-commerce-ep-account-forgot-password-field",
    displayName: "EP Account Forgot Password Field",
    description:
      "Username input for the EP Account Forgot Password Form Provider. Renders its validation error. Text is the default. Email changes the input only, and does not require the username to be an email address. Read-only in the Studio canvas and while recovery is submitting. Does not publish the value.",
    props: {
      label: { type: "string", defaultValue: "Username" },
      inputType: {
        type: "choice",
        options: ["text", "email"],
        defaultValue: "text",
        displayName: "Input Type",
      },
    },
    importPath: "@elasticpath/plasmic-ep-commerce-elastic-path",
    importName: "EPAccountForgotPasswordField",
    parentComponentName:
      "plasmic-commerce-ep-account-forgot-password-form-provider",
  };

export function registerEPAccountForgotPasswordField(
  loader?: Registerable,
  customMeta?: CodeComponentMeta<EPAccountForgotPasswordFieldProps>
) {
  const doRegisterComponent: typeof registerComponent = (...args) =>
    loader ? loader.registerComponent(...args) : registerComponent(...args);
  doRegisterComponent(
    EPAccountForgotPasswordField,
    customMeta ?? epAccountForgotPasswordFieldMeta
  );
}
