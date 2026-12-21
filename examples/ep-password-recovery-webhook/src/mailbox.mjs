const LOCAL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const FORBIDDEN = /[\s\r\n,;<>"()[\]:\\]/;

export function isMailbox(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 254) {
    return false;
  }
  if (FORBIDDEN.test(value)) return false;
  const at = value.indexOf("@");
  if (at <= 0 || at !== value.lastIndexOf("@") || at === value.length - 1) {
    return false;
  }
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (local.length > 64 || !LOCAL.test(local)) return false;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return false;
  }
  const labels = domain.split(".");
  if (labels.length === 0 || labels.some((label) => !DOMAIN_LABEL.test(label))) {
    return false;
  }
  return true;
}

export function assertMailbox(value) {
  if (!isMailbox(value)) {
    const error = new Error("mailbox");
    error.code = "mailbox";
    throw error;
  }
  return value;
}
