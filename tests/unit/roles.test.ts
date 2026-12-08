import { describe, expect, it } from "vitest";
import { roleHasPermission, statements, type Permission } from "@/server/permissions/roles";

const all: Permission[] = Object.entries(statements).flatMap(([r, actions]) =>
  (actions as readonly string[]).map((a) => `${r}:${a}` as Permission),
);

describe("role permissions", () => {
  it("owner has every permission", () => {
    for (const p of all) expect(roleHasPermission("owner", p), p).toBe(true);
  });

  it("admin cannot delete the organization", () => {
    expect(roleHasPermission("admin", "organization:delete")).toBe(false);
    expect(roleHasPermission("admin", "member:create")).toBe(true);
  });

  it("accountant has no identity-document or property management access", () => {
    expect(roleHasPermission("accountant", "renter:read_documents")).toBe(false);
    expect(roleHasPermission("accountant", "property:create")).toBe(false);
    expect(roleHasPermission("accountant", "member:create")).toBe(false);
    expect(roleHasPermission("accountant", "payment:record")).toBe(true);
  });

  it("property manager cannot void invoices, reverse payments or manage members", () => {
    expect(roleHasPermission("property_manager", "invoice:void")).toBe(false);
    expect(roleHasPermission("property_manager", "payment:reverse")).toBe(false);
    expect(roleHasPermission("property_manager", "member:create")).toBe(false);
    expect(roleHasPermission("property_manager", "settings:update")).toBe(false);
    expect(roleHasPermission("property_manager", "tenancy:activate")).toBe(true);
  });

  it("unknown roles grant nothing", () => {
    for (const r of ["member", "", "OWNER", "renter"]) {
      for (const p of all) expect(roleHasPermission(r, p)).toBe(false);
    }
  });
});
