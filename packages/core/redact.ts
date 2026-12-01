// Common credential-bearing fields and URI userinfo. This is a reporting
// filter, not a way to make running trusted host programs a sandbox.
export function redact(text: string) {
  return text.replace(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?-----END [^\n]*PRIVATE KEY-----/g, "[redacted private key]")
    .replace(/(https?:\/\/)[^\s/@]+@/gi, "$1[redacted]@")
    .replace(/(\b(?:Bearer|Basic)\s+)[\w+/=.-]+/gi, "$1[redacted]")
    .replace(/((?:["']?(?:_authToken|_auth|api[_-]?key|access[_-]?token|password|client[_-]?secret)["']?)\s*[:=]\s*["']?)[^\s"',;}]+/gi, "$1[redacted]");
}

export function reportJson(value: unknown) {
  return JSON.stringify(value, (key, v) =>
    /^(?:_authToken|_auth|api[_-]?key|access[_-]?token|password|client[_-]?secret)$/i.test(key) ? "[redacted]" :
      typeof v === "string" ? redact(v) : v);
}
