import type { CommunicationPreference, VerificationStatus } from "./constants";

export type RenterFormValues = {
  fullName: string;
  phoneNumber: string;
  email: string;
  address: string;
  occupation: string;
  occupants: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactConsent: boolean;
  verificationStatus: VerificationStatus;
  verificationNotes: string;
  communicationPreference: CommunicationPreference;
  communicationConsent: boolean;
  notes: string;
};

export const emptyRenterValues: RenterFormValues = {
  fullName: "",
  phoneNumber: "",
  email: "",
  address: "",
  occupation: "",
  occupants: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  emergencyContactConsent: false,
  verificationStatus: "not_verified",
  verificationNotes: "",
  communicationPreference: "whatsapp",
  communicationConsent: false,
  notes: "",
};
