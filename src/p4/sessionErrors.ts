export function needsRelogin(text: string): boolean {
  return /session has expired|please login|password invalid|ticket.*expired/i.test(text);
}

export function needsTrust(text: string): boolean {
  return /authenticity of .* can't be established|P4TRUST|fingerprint/i.test(text);
}
