import { z } from "zod";
import { optionalDecimal, optionalRupees, optionalText, requiredText } from "@/lib/validation";
import { AREA_UNITS, FURNISHINGS, MANUAL_UNIT_STATUSES, UNIT_STATUSES } from "./constants";

export const unitInputSchema = z
  .object({
    name: requiredText("a unit name or number", 60),
    floor: optionalText(30),
    configuration: optionalText(40),
    area: optionalDecimal({ min: 0.01, max: 10_000_000, scale: 2, label: "area" }),
    areaUnit: z.enum(AREA_UNITS).optional().or(z.literal("").transform(() => undefined)),
    furnishing: z.enum(FURNISHINGS).default("unfurnished"),
    expectedRent: optionalRupees,
    defaultDeposit: optionalRupees,
    notes: optionalText(2000),
  })
  .superRefine((v, ctx) => {
    if (v.area && !v.areaUnit) ctx.addIssue({ code: "custom", path: ["areaUnit"], message: "Choose the area unit" });
  });
export type UnitInput = z.input<typeof unitInputSchema>;
export type UnitData = z.output<typeof unitInputSchema>;

export const createUnitSchema = z.object({ propertyId: z.uuid(), unit: unitInputSchema });
export const updateUnitSchema = z.object({ unitId: z.uuid(), unit: unitInputSchema });
export const setUnitStatusSchema = z.object({ unitId: z.uuid(), status: z.enum(MANUAL_UNIT_STATUSES) });

export const listUnitsQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  propertyId: z.uuid().optional().catch(undefined),
  status: z.enum(UNIT_STATUSES).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(1).default(1),
});
export type ListUnitsQuery = z.output<typeof listUnitsQuerySchema>;
