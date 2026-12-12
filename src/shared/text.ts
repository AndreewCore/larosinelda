/** Text normalisation shared by DTOs, the seed and scripts. Pure. */

/** Lower-case ASCII slug: accents dropped, runs of other characters become one hyphen. */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Display name as stored: NFC, trimmed, inner whitespace collapsed (case kept). */
export function normalizeName(text: string): string {
  return text.normalize("NFC").trim().replace(/\s+/g, " ");
}
