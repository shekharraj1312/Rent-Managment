export const PROPERTY_TYPES = [
  "independent_house",
  "apartment_building",
  "apartment",
  "shop",
  "office",
  "warehouse",
  "other_residential",
  "other_commercial",
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  independent_house: "Independent house",
  apartment_building: "Apartment building",
  apartment: "Individual apartment / flat",
  shop: "Shop",
  office: "Office",
  warehouse: "Warehouse / godown",
  other_residential: "Other residential",
  other_commercial: "Other commercial",
};

/** Types usually rented as a single unit: offer to create it automatically. */
export const SINGLE_UNIT_TYPES: readonly PropertyType[] = ["independent_house", "apartment", "shop", "office", "warehouse"];

export const AMENITY_SUGGESTIONS = [
  "Parking",
  "Two-wheeler parking",
  "Power backup",
  "Water supply 24x7",
  "Borewell",
  "Lift",
  "Security / guard",
  "CCTV",
  "Rooftop access",
  "Near main road",
] as const;
