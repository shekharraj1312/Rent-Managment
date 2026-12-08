import { describe, expect, it } from "vitest";
import { formatInr, paiseToInputValue, parseRupeesToPaise } from "@/lib/money";

describe("parseRupeesToPaise", () => {
  it.each([
    ["12000", 1200000n],
    ["12,000", 1200000n],
    ["1,20,000", 12000000n],
    ["₹ 12,000.5", 1200050n],
    ["12000.05", 1200005n],
    ["0", 0n],
    ["Rs. 500", 50000n],
    ["0.10", 10n],
  ])("%s -> %s paise", (input, expected) => {
    expect(parseRupeesToPaise(input)).toBe(expected);
  });

  it.each(["", "-100", "12.345", "abc", "1e5", "12..0", ".5", "12.0.0"])("rejects %s", (input) => {
    expect(parseRupeesToPaise(input)).toBeNull();
  });

  it("is exact where floats are not (0.1 + 0.2 style)", () => {
    expect(parseRupeesToPaise("0.29")).toBe(29n);
    expect(parseRupeesToPaise("19.99")! * 3n).toBe(5997n);
  });
});

describe("formatInr", () => {
  it.each([
    [0n, "₹0"],
    [100n, "₹1"],
    [1000000n, "₹10,000"],
    [12345678900n, "₹12,34,56,789"],
    [1200050n, "₹12,000.50"],
    [-50000n, "-₹500"],
    ["99900", "₹999"],
  ])("%s -> %s", (paise, text) => {
    expect(formatInr(paise)).toBe(text);
  });

  it("can always show paise", () => {
    expect(formatInr(1000000n, { alwaysPaise: true })).toBe("₹10,000.00");
  });
});

describe("paiseToInputValue", () => {
  it("round-trips with the parser", () => {
    for (const v of [0n, 5n, 1200000n, 1200050n, 99999999n]) {
      expect(parseRupeesToPaise(paiseToInputValue(v))).toBe(v);
    }
    expect(paiseToInputValue(null)).toBe("");
  });
});
