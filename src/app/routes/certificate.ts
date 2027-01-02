// The /api/certificate route (story rt-71b, PANT-4865): a certificate typed by the owner.
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

import { z } from "zod";

import { detailsShown } from "../../certificate-shown.ts";
import { nameWithVersion, sameCertificate, type CertificateIdentity } from "../../certificates.ts";
import { evidenceHolds, evidenceSetAside } from "../../evidence-held.ts";
import { readWrittenDate } from "../../graph/dates.ts";
import { twinDbPath } from "../../home.ts";
import { addOwnFact, type Change, typedCertificateUndone } from "../../record.ts";
import { statesFor } from "../../state.ts";
import { certificateIdentity } from "../../suggestion-identity.ts";
import { AppError, decisionError, fail, json, readJson } from "../http.ts";

const noControlChars = (value: string): boolean => !/\p{Cc}/u.test(value);

const textField = (max: number) =>
  z
    .string()
    .refine(noControlChars)
    .transform((value) => value.trim())
    .pipe(z.string().min(1).max(max));

const isoDate = z
  .string()
  .refine(noControlChars)
  .transform((value) => value.trim())
  .refine((value) => {
    if (!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value)) return false;
    const read = readWrittenDate(value);
    return !!read && "at" in read && read.at === value;
  });

const CertificateBody = z
  .object({
    name: textField(300),
    issuer: textField(300).optional(),
    version: textField(100).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    credentialId: textField(300).optional(),
    another: z.boolean().optional(),
  })
  .strict();

const Undone = z.object({ suggestion: z.number().int().positive(), link: z.string().regex(/^sosia:fact\/[1-9]\d{0,14}$/) }).strict();

class CertificateExistsError extends Error {
  readonly link: string;
  constructor(link: string) {
    super("That certificate is already on file.");
    this.link = link;
  }
}

/**
 * - POST /api/certificate: writes a typed certificate as the owner's own word through `addOwnFact`.
 *   Refuses with 409 `exists` and `{ link }` when the same certificate is already on file unless `another: true`.
 *   Answers `{ link, suggestion }`, which is what Undo takes.
 * - POST /api/certificate/undo {link, suggestion}: takes a typed certificate back, all of it, or refuses with 409.
 */
export async function certificateRoute(
  req: IncomingMessage,
  res: ServerResponse,
  opts: { home: string },
  pathname: string,
): Promise<void> {
  const undoing = pathname === "/api/certificate/undo";
  if ((pathname !== "/api/certificate" && !undoing) || req.method !== "POST") {
    return fail(res, 404, "not_found", "Nothing is here.");
  }
  if (!fs.existsSync(twinDbPath(opts.home))) {
    throw new AppError(409, "no_twin", "There is no twin yet.");
  }
  if (undoing) {
    const undone = Undone.safeParse(await readJson(req, 4096, "a certificate"));
    if (!undone.success) return fail(res, 400, "bad_request", "That is not a certificate.");
    try {
      typedCertificateUndone(opts.home, undone.data.suggestion, Number(undone.data.link.slice("sosia:fact/".length)));
    } catch (error) {
      throw decisionError(error);
    }
    return json(res, 200, {});
  }
  const parsed = CertificateBody.safeParse(await readJson(req, 4096, "a certificate"));
  if (!parsed.success) {
    return fail(res, 400, "bad_request", "That is not a certificate.");
  }
  const { name, issuer, version, from, to, credentialId, another } = parsed.data;
  if (from && to) {
    const shared = Math.min(from.length, to.length);
    if (from.slice(0, shared) > to.slice(0, shared)) {
      return fail(res, 400, "bad_request", "Start must not be after end. Nothing was changed.");
    }
  }
  const fullName = nameWithVersion(name, version);
  const incoming: CertificateIdentity = {
    name: fullName,
    ...(issuer ? { issuer } : {}),
    ...(credentialId ? { credentialId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
  const change: Extract<Change, { do: "fact" }> = {
    do: "fact",
    kind: "certification",
    ...incoming,
  };
  try {
    const saved = addOwnFact(opts.home, change, {
      ...(another ? { another: true } : {}),
      check: (db) => {
        if (another) return "new";
        const states = statesFor(db), read = { evHolds: evidenceHolds(db), aside: evidenceSetAside(db) };
        const rows = db
          .prepare(
            "SELECT id, name, attributes, valid_from, valid_to FROM career_nodes WHERE kind = 'certification' AND invalidated_at IS NULL ORDER BY id",
          )
          .all() as Array<{
          id: number;
          name: string;
          attributes: string;
          valid_from: string | null;
          valid_to: string | null;
        }>;
        for (const row of rows) {
          // Only what may be shown of it is compared: else the answer would tell whether a guess is what a held paper says.
          const { name: onFile, ...all } = certificateIdentity(row);
          const shown = detailsShown(db, { id: Number(row.id), name: onFile, issuer: all.issuer ?? null, credentialId: all.credentialId ?? null, from: all.from ?? null, to: all.to ?? null }, read);
          const known: CertificateIdentity = { name: onFile };
          for (const field of ["issuer", "credentialId", "from", "to"] as const) if (shown[field]) known[field] = shown[field];
          if (!sameCertificate(known, incoming)) continue;
          const st = states({ nodeId: Number(row.id) }).state;
          if (st === "denied" || st === "held") continue;
          throw new CertificateExistsError(`sosia:fact/${Number(row.id)}`);
        }
        return "new";
      },
    });
    return json(res, 200, { link: saved.link, suggestion: saved.id });
  } catch (error) {
    if (error instanceof CertificateExistsError) {
      return json(res, 409, { error: { code: "exists", message: error.message }, link: error.link });
    }
    throw error instanceof AppError ? error : decisionError(error);
  }
}
