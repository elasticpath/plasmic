export class RecoveryLinkError extends Error {
  constructor(code) {
    super(code);
    this.name = "RecoveryLinkError";
    this.code = code;
  }
}

const LOCAL_HTTP_HOSTS = new Set(["localhost", "127.0.0.1"]);

export function assertResetPasswordUrl(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) {
    throw new RecoveryLinkError("reset_url");
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new RecoveryLinkError("reset_url");
  }
  const https = url.protocol === "https:";
  const httpLocal =
    url.protocol === "http:" && LOCAL_HTTP_HOSTS.has(url.hostname);
  if (!https && !httpLocal) throw new RecoveryLinkError("reset_url");
  if (url.username || url.password) throw new RecoveryLinkError("reset_url");
  if (url.search || url.hash) throw new RecoveryLinkError("reset_url");
  return url;
}

export function buildRecoveryLink(resetPasswordUrl, otp) {
  const url = assertResetPasswordUrl(resetPasswordUrl);
  if (typeof otp !== "string" || otp.length === 0 || otp.length > 2048) {
    throw new RecoveryLinkError("otp");
  }
  return `${url.origin}${url.pathname}#token=${encodeURIComponent(otp)}`;
}
