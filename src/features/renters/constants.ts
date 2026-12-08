export const VERIFICATION_STATUSES = ["not_verified", "verified", "failed"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  not_verified: "Not verified",
  verified: "Verified",
  failed: "Verification failed",
};

export const COMMUNICATION_PREFERENCES = ["whatsapp", "sms", "email", "none"] as const;
export type CommunicationPreference = (typeof COMMUNICATION_PREFERENCES)[number];
export const COMMUNICATION_LABELS: Record<CommunicationPreference, string> = {
  whatsapp: "WhatsApp",
  sms: "SMS",
  email: "Email",
  none: "Don't send messages",
};
