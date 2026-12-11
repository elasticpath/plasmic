/**
 * EPAccountPasswordRecoveryRequestField — username input for the password recovery request form.
 * Reads and writes the surrounding EP Account Password Recovery Request Form Provider.
 */

import { usePlasmicCanvasContext } from "@plasmicapp/host";
import registerComponent, {
  CodeComponentMeta,
} from "@plasmicapp/host/registerComponent";
import React from "react";
import { Registerable } from "../registerable";
import { useAccountPasswordRecoveryRequestForm } from "./EPAccountPasswordRecoveryRequestFormProvider";

type PasswordRecoveryRequestInputType = "text" | "email";

interface EPAccountPasswordRecoveryRequestFieldProps {
  className?: string;
  label?: string;
  inputType?: PasswordRecoveryRequestInputType;
}

export function EPAccountPasswordRecoveryRequestField(
  props: EPAccountPasswordRecoveryRequestFieldProps
) {
  const { className, label = "Username", inputType = "text" } = props;
  const inEditor = !!usePlasmicCanvasContext();
  const form = useAccountPasswordRecoveryRequestForm();
  const id = `ep-account-password-recovery-request-${React.useId()}`;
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

export const epAccountPasswordRecoveryRequestFieldMeta: CodeComponentMeta<EPAccountPasswordRecoveryRequestFieldProps> =
  {
    name: "plasmic-commerce-ep-account-password-recovery-request-field",
    displayName: "EP Account Password Recovery Request Field",
    description:
      "Username input for the EP Account Password Recovery Request Form Provider. Renders its validation error. Text is the default. Email changes the input only, and does not require the username to be an email address. Read-only in the Studio canvas and while recovery is submitting. Does not publish the value.",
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
    importName: "EPAccountPasswordRecoveryRequestField",
    parentComponentName:
      "plasmic-commerce-ep-account-password-recovery-request-form-provider",
  };

export function registerEPAccountPasswordRecoveryRequestField(
  loader?: Registerable,
  customMeta?: CodeComponentMeta<EPAccountPasswordRecoveryRequestFieldProps>
) {
  const doRegisterComponent: typeof registerComponent = (...args) =>
    loader ? loader.registerComponent(...args) : registerComponent(...args);
  doRegisterComponent(
    EPAccountPasswordRecoveryRequestField,
    customMeta ?? epAccountPasswordRecoveryRequestFieldMeta
  );
}
