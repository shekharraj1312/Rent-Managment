import { z } from "zod";
import { INDIAN_STATES } from "@/lib/india";
import { optionalDecimal, optionalIndianMobile, optionalText, pinCode, requiredText } from "@/lib/validation";
import { PROPERTY_TYPES } from "./constants";

export const propertyInputSchema = z.object({
  name: requiredText("a name for the property", 120),
  type: z.enum(PROPERTY_TYPES, { error: "Choose a property type" }),
  addressLine1: requiredText("the address", 200),
  addressLine2: optionalText(200),
  locality: optionalText(120),
  city: requiredText("the city", 80),
  district: optionalText(80),
  state: z.enum(INDIAN_STATES, { error: "Choose a state" }),
  pinCode,
  latitude: optionalDecimal({ min: -90, max: 90, scale: 6, label: "latitude" }),
  longitude: optionalDecimal({ min: -180, max: 180, scale: 6, label: "longitude" }),
  description: optionalText(2000),
  amenities: z
    .array(z.string().trim().min(1).max(60))
    .max(30)
    .optional()
    .transform((a) => Array.from(new Set(a ?? []))),
  ownerName: optionalText(120),
  ownerPhone: optionalIndianMobile,
});
export type PropertyInput = z.input<typeof propertyInputSchema>;
export type PropertyData = z.output<typeof propertyInputSchema>;

export const createPropertySchema = propertyInputSchema.extend({
  /** Create one "Whole property" unit automatically. */
  createSingleUnit: z.boolean().optional().default(false),
});
export type CreatePropertyInput = z.input<typeof createPropertySchema>;
export type CreatePropertyData = z.output<typeof createPropertySchema>;

export const updatePropertySchema = propertyInputSchema.extend({ propertyId: z.uuid() });
export const propertyIdSchema = z.object({ propertyId: z.uuid() });

export const setAssignmentsSchema = z.object({
  propertyId: z.uuid(),
  memberIds: z.array(z.uuid()).max(100),
});

export const listPropertiesQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  city: z.string().trim().max(80).optional().catch(undefined),
  type: z.enum(PROPERTY_TYPES).optional().catch(undefined),
  status: z.enum(["active", "archived"]).optional().catch("active").default("active"),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(1).default(1),
});
export type ListPropertiesQuery = z.output<typeof listPropertiesQuerySchema>;
