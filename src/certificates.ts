// Certificate identity is deliberately conservative: missing identity fields do
// not match known ones, and a renewal or another giver stays a separate fact.
export interface CertificateIdentity {
  name: string;
  issuer?: string;
  credentialId?: string;
  from?: string;
}
const words = (value: string): string => value.normalize("NFKC").toLowerCase().replace(/\bcertificate\b/g, "certification").match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
export function certificateKey(c: CertificateIdentity): string {
  return `certificate:${JSON.stringify([words(c.name), words(c.issuer ?? ""), c.credentialId?.trim().toLowerCase() ?? "", c.from ?? ""])}`;
}
