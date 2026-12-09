/** Builds a wa.me link: opens WhatsApp on the user's own phone with the message pre-filled (no API, no cost). */
export function whatsappShareUrl(text: string, phoneE164?: string | null) {
  const to = phoneE164 ? phoneE164.replace(/\D/g, "") : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}
