import { z } from "zod";
import { MAINTENANCE_CATEGORIES, MAINTENANCE_PRIORITIES, MAINTENANCE_STATUSES } from "./status";

const title = z.string({ error: "Say what needs fixing" }).trim().min(3, "Say what needs fixing (at least 3 characters)").max(120, "Keep the title under 120 characters");
const description = z
  .string()
  .trim()
  .max(2000, "Keep it under 2000 characters")
  .optional()
  .transform((v) => v || undefined);

export const createTicketSchema = z.object({
  unitId: z.uuid({ error: "Choose the unit" }),
  title,
  description,
  category: z.enum(MAINTENANCE_CATEGORIES).catch("other"),
  priority: z.enum(MAINTENANCE_PRIORITIES).catch("normal"),
});
export type CreateTicketData = z.output<typeof createTicketSchema>;

export const raiseTicketSchema = z.object({
  tenancyId: z.uuid({ error: "Choose your home" }),
  title,
  description,
  category: z.enum(MAINTENANCE_CATEGORIES).catch("other"),
});
export type RaiseTicketData = z.output<typeof raiseTicketSchema>;

export const updateTicketSchema = z.object({
  ticketId: z.uuid(),
  status: z.enum(MAINTENANCE_STATUSES).optional(),
  priority: z.enum(MAINTENANCE_PRIORITIES).optional(),
  note: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .transform((v) => v || undefined),
});

export const commentSchema = z.object({
  ticketId: z.uuid(),
  body: z.string({ error: "Write a message" }).trim().min(1, "Write a message").max(2000, "Keep it under 2000 characters"),
  internal: z.boolean().optional().default(false),
});

export const listTicketsQuerySchema = z.object({
  view: z.enum(["active", "open", "in_progress", "resolved", "closed", "all"]).catch("active"),
  propertyId: z.uuid().optional().catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined).transform((v) => v || undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type ListTicketsQuery = z.output<typeof listTicketsQuerySchema>;
