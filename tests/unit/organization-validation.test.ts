import { describe, expect, it } from "vitest";
import { createOrganizationSchema } from "@/features/organizations/validation";
import { slugify } from "@/features/organizations/service";

const valid = { organizationName: "Sharma Properties", ownerName: "Ravi Sharma", city: "Darbhanga", state: "Bihar" };

describe("createOrganizationSchema", () => {
  it("accepts minimal valid input and normalises optional fields", () => {
    const r = createOrganizationSchema.parse({ ...valid, contactPhone: "98765 43210", contactEmail: "" });
    expect(r.contactPhone).toBe("+919876543210");
    expect(r.contactEmail).toBeUndefined();
  });

  it("rejects unknown states, bad phones and bad emails", () => {
    expect(createOrganizationSchema.safeParse({ ...valid, state: "Atlantis" }).success).toBe(false);
    expect(createOrganizationSchema.safeParse({ ...valid, contactPhone: "12345" }).success).toBe(false);
    expect(createOrganizationSchema.safeParse({ ...valid, contactEmail: "not-an-email" }).success).toBe(false);
  });

  it("ignores any organizationId smuggled into the payload", () => {
    const r = createOrganizationSchema.parse({ ...valid, organizationId: "00000000-0000-0000-0000-000000000000" });
    expect("organizationId" in r).toBe(false);
  });
});

describe("slugify", () => {
  it("produces url-safe slugs with a random suffix", () => {
    expect(slugify("Sharma & Sons Properties!")).toMatch(/^sharma-sons-properties-[a-z0-9]{1,6}$/);
    expect(slugify("श्री")).toMatch(/^org-[a-z0-9]{1,6}$/);
  });
});
