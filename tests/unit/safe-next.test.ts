import { describe, expect, it } from "vitest";
import { safeNextPath, withNext } from "@/lib/safe-next";

describe("safeNextPath (open-redirect guard)", () => {
  it.each(["/invite/abc_DEF-123", "/properties?page=2", "/units/1#x"])("allows same-site path %s", (p) => {
    expect(safeNextPath(p)).toBe(p);
  });

  it.each([
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "invite/abc",
    "/foo\nbar",
    "",
    undefined,
    ["/a"],
    `/${"a".repeat(600)}`,
  ])("rejects %s", (p) => {
    expect(safeNextPath(p)).toBe("/select-organization");
  });

  it("builds links with an encoded next", () => {
    expect(withNext("/sign-in", "/invite/a?b=1")).toBe("/sign-in?next=%2Finvite%2Fa%3Fb%3D1");
    expect(withNext("/sign-in", null)).toBe("/sign-in");
  });
});
