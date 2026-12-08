import type { FURNISHINGS } from "./constants";

export type UnitFormValues = {
  name: string;
  floor: string;
  configuration: string;
  area: string;
  areaUnit: string;
  furnishing: (typeof FURNISHINGS)[number];
  expectedRent: string;
  defaultDeposit: string;
  notes: string;
};

export const emptyUnitValues: UnitFormValues = {
  name: "",
  floor: "",
  configuration: "",
  area: "",
  areaUnit: "sq_ft",
  furnishing: "unfurnished",
  expectedRent: "",
  defaultDeposit: "",
  notes: "",
};
