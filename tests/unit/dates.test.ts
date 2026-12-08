import { describe, expect, it } from "vitest";
import { formatDateIN, formatDateTimeIN } from "@/lib/dates";

describe("Indian date formatting", () => {
  it("formats as DD Mon YYYY in IST", () => {
    expect(formatDateIN("2026-12-08T10:00:00Z")).toBe("08 Dec 2026");
    // 20:00 UTC on 31 Dec is already 1 Jan in India.
    expect(formatDateIN("2026-12-31T20:00:00Z")).toBe("01 Jan 2027");
  });
  it("formats date-time in IST, 24h", () => {
    expect(formatDateTimeIN("2026-12-08T08:35:00Z")).toBe("08 Dec 2026, 14:05");
  });
});
