// Types and client helper for POST /api/certificate (story rt-71b, PANT-4865).
import { send } from "../api.ts";

/** Body for POST /api/certificate: a certificate typed by the owner. */
export interface TypedCertificateInput {
  name: string;
  issuer?: string;
  version?: string;
  from?: string;
  to?: string;
  credentialId?: string;
  another?: boolean;
}

/** Answer from POST /api/certificate. */
export interface TypedCertificateReply {
  link: string;
  /** What Undo takes, with the link. */
  suggestion: number;
}

/** 409 exists body returned when the same certificate is already on file. */
export interface TypedCertificateExistsBody {
  error: { code: "exists"; message: string };
  link: string;
}

/** POST /api/certificate: saves a typed certificate as the owner's own word. */
export function addCertificate(input: TypedCertificateInput): Promise<TypedCertificateReply> {
  return send<TypedCertificateReply>("POST", "/api/certificate", input);
}

/** POST /api/certificate/undo: takes a typed certificate back. */
export function undoCertificate({ link, suggestion }: TypedCertificateReply): Promise<object> {
  return send<object>("POST", "/api/certificate/undo", { link, suggestion });
}
