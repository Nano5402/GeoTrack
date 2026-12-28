/**
 * Usuarios cortos con soporte real para español.
 *
 * El nombre de usuario se conserva tal cual lo escribe la persona (por ejemplo
 * `javier.niño`) para mostrarlo e iniciar sesión, con ñ y tildes. Supabase Auth
 * exige un correo válido y rechaza caracteres no ASCII, así que el correo
 * interno de la cuenta se deriva sin tildes ni ñ (`javier.nino@ronda.local`).
 * Por eso dos usuarios que solo cambien en la tilde comparten el mismo correo
 * interno y no pueden coexistir.
 */
export const USERNAME_PATTERN = /^[a-z0-9áéíóúüñ][a-z0-9áéíóúüñ._-]{2,29}$/;

export const USERNAME_RULES =
  'Usuario no válido: usa minúsculas, números, punto, guion, guion bajo o letras con tilde/ñ (3 a 30 caracteres) y empieza por letra o número.';

/** Limpia espacios, arroba inicial, mayúsculas y normaliza la ñ/tildes a NFC. */
export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .normalize('NFC')
    .toLowerCase()
    .replace(/^@+/, '');
}

/** Transliteración ASCII del usuario para el correo interno de Auth. */
export function usernameSlug(username: string): string {
  return normalizeUsername(username)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function isValidUsername(username: string): boolean {
  return USERNAME_PATTERN.test(normalizeUsername(username));
}

export function usernameError(username: string): string | null {
  if (!isValidUsername(username)) return USERNAME_RULES;
  return null;
}

/** Correo interno `<slug>@ronda.local` que usa Supabase Auth. */
export function authEmailFromUsername(username: string): string {
  return `${usernameSlug(username)}@ronda.local`;
}

/**
 * Traduce lo que escribe la persona en el login (usuario corto con o sin ñ y
 * tildes, o correo completo) al correo interno de Supabase Auth.
 */
export function authEmailFromIdentifier(identifier: string): string {
  const raw = normalizeUsername(identifier).replace(/\s+/g, '');
  if (!raw) return '';
  const at = raw.indexOf('@');
  if (at > 0) {
    return `${usernameSlug(raw.slice(0, at))}${raw.slice(at)}`;
  }
  return `${usernameSlug(raw)}@ronda.local`;
}
