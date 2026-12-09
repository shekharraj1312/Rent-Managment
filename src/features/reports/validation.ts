import { z } from "zod";

const date = z.iso.date().optional().catch(undefined);

/** Filters from the URL. Defaults: the current financial year to date is decided by the service. */
export const reportQuerySchema = z
  .object({
    from: date,
    to: date,
    propertyId: z.uuid().optional().catch(undefined),
  })
  .transform((q) => (q.from && q.to && q.from > q.to ? { ...q, from: q.to, to: q.from } : q));
export type ReportQuery = z.output<typeof reportQuerySchema>;
