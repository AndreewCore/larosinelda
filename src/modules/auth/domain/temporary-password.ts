/**
 * Temporary passwords (D-043): shown once to the administrator, who reads or
 * copies them to the new user. Characters that are easy to confuse when read
 * aloud or copied by hand (0/O/o, 1/l/I/i) are left out.
 */
export const TEMPORARY_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

/** 14 characters of a 55-symbol alphabet: about 81 bits, far above what an online guess can reach. */
export const TEMPORARY_PASSWORD_LENGTH = 14;

/**
 * Builds a temporary password. `randomIndex(n)` must return a uniform integer
 * in [0, n) from a CSPRNG (crypto.randomInt in production); tests inject a
 * deterministic one.
 */
export function generateTemporaryPassword(randomIndex: (max: number) => number, length = TEMPORARY_PASSWORD_LENGTH): string {
  let password = "";
  for (let i = 0; i < length; i++) password += TEMPORARY_PASSWORD_ALPHABET[randomIndex(TEMPORARY_PASSWORD_ALPHABET.length)];
  return password;
}
