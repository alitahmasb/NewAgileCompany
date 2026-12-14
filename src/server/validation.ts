/**
 * Strict input validation helpers for browser-assisted local folder registration (FOLD-360-01).
 * Rejects path traversal segments (`..`), NUL bytes, control/newline injection, and oversized paths.
 */
export function validateLocalPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 500) return null;
  if (cleaned.includes('\0') || /[\r\n]/.test(cleaned)) return null;
  if (/(^|[\\/])\.\.([\\/]|$)/.test(cleaned)) return null;
  return cleaned;
}

/**
 * Verifies per-user ownership isolation for registered folder roots and folder mappings (QA-360-01).
 * Always fails closed if actor or owner UID is missing.
 */
export function canAccessUserFolderResource(
  actorUid: string | undefined,
  resourceOwnerUid: string | undefined
): boolean {
  if (!actorUid || !resourceOwnerUid) return false;
  return actorUid === resourceOwnerUid;
}
