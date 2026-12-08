/** Phone-first accounts get a non-routable placeholder email that is never shown or emailed. */
export const PLACEHOLDER_EMAIL_DOMAIN = "phone.rentease.invalid";

export function placeholderEmailFor(phoneE164: string): string {
  return `${phoneE164.replace(/\D/g, "")}@${PLACEHOLDER_EMAIL_DOMAIN}`;
}

export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return !!email && email.endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`);
}
