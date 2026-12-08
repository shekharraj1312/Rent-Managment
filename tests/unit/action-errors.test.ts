import { describe, expect, it } from "vitest";
import { z } from "zod";
import { toFieldErrors } from "@/server/actions";
import { createUnitSchema } from "@/features/units/validation";

describe("toFieldErrors", () => {
  it("maps nested issues to their leaf field names", () => {
    const r = createUnitSchema.safeParse({
      propertyId: "00000000-0000-7000-8000-000000000000",
      unit: { name: "", expectedRent: "12.345", area: "50" },
    });
    expect(r.success).toBe(false);
    const errs = toFieldErrors(r.error!);
    expect(Object.keys(errs).sort()).toEqual(["expectedRent", "name"]);
  });

  it("reports cross-field rules once basic fields are valid", () => {
    const r = createUnitSchema.safeParse({
      propertyId: "00000000-0000-7000-8000-000000000000",
      unit: { name: "Flat 1", area: "50" },
    });
    expect(Object.keys(toFieldErrors(r.error!))).toEqual(["areaUnit"]);
  });

  it("handles top-level fields", () => {
    const r = z.object({ a: z.string().min(2) }).safeParse({ a: "x" });
    expect(toFieldErrors(r.error!)).toHaveProperty("a");
  });
});
