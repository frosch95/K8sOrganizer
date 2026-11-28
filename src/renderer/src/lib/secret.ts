/** Base64 helpers for Secret `data` values, UTF-8 safe. */

/** Encodes a plaintext string to base64 (UTF-8 safe). */
export function base64Encode(plain: string): string {
  return btoa(unescape(encodeURIComponent(plain)))
}

/** Decodes base64 to plaintext; returns null when the input is not valid base64. */
export function base64Decode(encoded: string): string | null {
  if (!isValidBase64(encoded)) return null
  try {
    return decodeURIComponent(escape(atob(encoded)))
  } catch {
    return null
  }
}

const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

/** True when the string is well-formed base64 (empty string counts as valid). */
export function isValidBase64(s: string): boolean {
  return BASE64_RE.test(s)
}
