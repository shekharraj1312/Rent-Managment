import "server-only";
import { headers } from "next/headers";

/** Client IP and user agent for audit records. */
export async function getRequestMeta(): Promise<{ ipAddress: string | null; userAgent: string | null }> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  return {
    ipAddress: forwarded ? forwarded.split(",")[0]!.trim() : h.get("x-real-ip"),
    userAgent: h.get("user-agent"),
  };
}
