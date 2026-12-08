import { describe, expect, it } from "vitest";
import { formatIndianMobile, maskMobile, normalizeIndianMobile } from "@/lib/phone";

describe("normalizeIndianMobile", () => {
  it.each([
    ["9876543210", "+919876543210"],
    ["98765 43210", "+919876543210"],
    ["+91 98765-43210", "+919876543210"],
    ["09876543210", "+919876543210"],
    ["919876543210", "+919876543210"],
    ["6000000001", "+916000000001"],
  ])("accepts %s", (input, expected) => {
    expect(normalizeIndianMobile(input)).toBe(expected);
  });

  it.each(["", "12345", "5876543210", "+1 415 555 0100", "abcdefghij", "98765432101"])("rejects %s", (input) => {
    expect(normalizeIndianMobile(input)).toBeNull();
  });
});

describe("formatting", () => {
  it("formats and masks", () => {
    expect(formatIndianMobile("+919876543210")).toBe("+91 98765 43210");
    expect(maskMobile("+919876543210")).toBe("+91 ••••• •3210");
  });
});
