import type { PropertyType } from "./constants";

export type PropertyFormValues = {
  name: string;
  type: PropertyType;
  addressLine1: string;
  addressLine2: string;
  locality: string;
  city: string;
  district: string;
  state: string;
  pinCode: string;
  latitude: string;
  longitude: string;
  description: string;
  amenities: string[];
  otherAmenities: string;
  ownerName: string;
  ownerPhone: string;
  createSingleUnit: boolean;
};

export const emptyPropertyValues = (defaults: { city?: string; state?: string } = {}): PropertyFormValues => ({
  name: "",
  type: "independent_house",
  addressLine1: "",
  addressLine2: "",
  locality: "",
  city: defaults.city ?? "",
  district: "",
  state: defaults.state ?? "Bihar",
  pinCode: "",
  latitude: "",
  longitude: "",
  description: "",
  amenities: [],
  otherAmenities: "",
  ownerName: "",
  ownerPhone: "",
  createSingleUnit: true,
});
