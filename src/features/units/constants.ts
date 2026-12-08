export const UNIT_STATUSES = ["vacant", "occupied", "reserved", "maintenance", "inactive"] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

/** "occupied" is controlled by tenancies (M3), never set by hand. */
export const MANUAL_UNIT_STATUSES = ["vacant", "reserved", "maintenance", "inactive"] as const;
export type ManualUnitStatus = (typeof MANUAL_UNIT_STATUSES)[number];

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  vacant: "Vacant",
  occupied: "Occupied",
  reserved: "Reserved",
  maintenance: "Under maintenance",
  inactive: "Inactive",
};

export const FURNISHINGS = ["unfurnished", "semi_furnished", "fully_furnished"] as const;
export const FURNISHING_LABELS: Record<(typeof FURNISHINGS)[number], string> = {
  unfurnished: "Unfurnished",
  semi_furnished: "Semi-furnished",
  fully_furnished: "Fully furnished",
};

export const AREA_UNITS = ["sq_ft", "sq_m", "sq_yd"] as const;
export const AREA_UNIT_LABELS: Record<(typeof AREA_UNITS)[number], string> = {
  sq_ft: "sq ft",
  sq_m: "sq m",
  sq_yd: "sq yd (gaj)",
};

export const UNIT_CONFIGURATIONS = ["1 RK", "1 BHK", "2 BHK", "3 BHK", "4 BHK", "Room", "Shared room", "Shop", "Office", "Godown", "Whole property"] as const;
