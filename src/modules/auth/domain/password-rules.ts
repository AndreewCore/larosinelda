/**
 * Password rules (D-043): length only, 10 to 128 characters, no composition
 * rules (NIST SP 800-63B: length helps, forced symbol mixes do not). Counted
 * in Unicode code points so an accented letter or an emoji counts as one.
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Length of `password` as a person counts it (code points, not UTF-16 units). */
export function passwordLength(password: string): number {
  return [...password].length;
}

/** Spanish message for a password outside the allowed length, or null if it is acceptable. */
export function passwordLengthProblem(password: string): string | null {
  const length = passwordLength(password);
  if (length < PASSWORD_MIN_LENGTH) return `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  if (length > PASSWORD_MAX_LENGTH) return `La contraseña puede tener como máximo ${PASSWORD_MAX_LENGTH} caracteres.`;
  return null;
}
