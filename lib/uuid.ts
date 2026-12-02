const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Sunucu kimliği mi (yerel "c-…"/"m-…" geçici kimlikler değil)? */
export function isUuid(id: string | undefined | null): id is string {
  return typeof id === "string" && UUID_RE.test(id);
}
