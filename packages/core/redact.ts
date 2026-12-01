// Common credential-bearing fields and URI userinfo. This is a reporting
// filter, not a way to make running trusted host programs a sandbox.
export function redact(text: string) {
  return text.replace(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?-----END [^\n]*PRIVATE KEY-----/g,
    block => "[redacted private key]" + "\n".repeat(block.split("\n").length - 1))
    .replace(/(https?:\/\/)[^\s/@]+@/gi, "$1[redacted]@")
    .replace(/(\b(?:Bearer|Basic)\s+)[\w+/=.-]+/gi, "$1[redacted]")
    .replace(/((?:["']?(?:_authToken|_auth|api[_-]?key|access[_-]?token|password|client[_-]?secret)["']?)[ \t]*[:=][ \t]*)(?:"(?:\\.|[^"\n])*"|'(?:\\.|[^'\n])*'|[^\s"',;}]+)/gi,
      "$1[redacted]");
}

export function reportableSource(path: string) {
  return !/(^|\/)(?:\.env(?:\..*)?|\.npmrc|\.git-credentials|auth\.json|id_(?:rsa|ed25519)|[^/]+\.(?:pem|p12|pfx|key))$/i.test(path);
}

export function reportJson(value: unknown) {
  return JSON.stringify(value, (key, v) =>
    /^(?:_authToken|_auth|api[_-]?key|access[_-]?token|password|client[_-]?secret)$/i.test(key) ? "[redacted]" :
      typeof v === "string" ? redact(v) : v);
}
