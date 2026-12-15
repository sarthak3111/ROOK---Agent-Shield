import type { NextFunction, Request, Response } from "express";

const FORBIDDEN_KEY_PATTERN = /^(owner)?(secret|secretKey|privateKey|mnemonic|seed|seedPhrase|recoveryPhrase)$/i;

function findForbiddenKey(value: unknown, path = "body"): string | null {
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findForbiddenKey(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEY_PATTERN.test(k)) {
      return `${path}.${k}`;
    }
    const nested = findForbiddenKey(v, `${path}.${k}`);
    if (nested) return nested;
  }
  return null;
}

/**
 * Defense-in-depth middleware: rejects any request attempting to transmit
 * secret keys, private keys, or recovery phrases to the backend.
 */
export function rejectSensitiveKeysMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const hit = findForbiddenKey(req.body);
  if (hit) {
    res.status(400).json({
      error: "Secret keys and recovery phrases must never be sent to ROOK server.",
      field: hit,
      verificationStage: "LOCAL_VALIDATION_REJECTION",
    });
    return;
  }
  next();
}
