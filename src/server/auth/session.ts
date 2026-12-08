import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { db } from "@/server/db";
import { NoActiveOrganizationError, UnauthenticatedError } from "@/server/permissions/errors";
import { resolveOrgContext, type OrgContext } from "@/server/permissions/context";
import type { Permission } from "@/server/permissions/roles";

/** Session for the current request (memoised per request). */
export const getSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

export type AppSession = NonNullable<Awaited<ReturnType<typeof getSession>>>;

/** For Server Actions / Route Handlers: throws if not signed in. */
export async function requireSession(): Promise<AppSession> {
  const session = await getSession();
  if (!session) throw new UnauthenticatedError();
  return session;
}

/** For Server Actions / Route Handlers: verified org context or throws. */
export async function requireOrgContext(permission?: Permission): Promise<OrgContext> {
  const session = await requireSession();
  const organizationId = session.session.activeOrganizationId;
  if (!organizationId) throw new NoActiveOrganizationError();
  return resolveOrgContext(db, { userId: session.user.id, organizationId }, permission);
}

/** For Server Component pages: redirects instead of throwing. */
export async function requirePageSession(): Promise<AppSession> {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  return session;
}

/**
 * For dashboard pages. Redirects to sign-in, organization selection or
 * onboarding as appropriate. Permission failures render the caller's
 * "no access" state, so they are returned, not thrown.
 */
export async function requirePageOrgContext(): Promise<OrgContext> {
  const session = await requirePageSession();
  const organizationId = session.session.activeOrganizationId;
  if (!organizationId) redirect("/select-organization");
  try {
    return await resolveOrgContext(db, { userId: session.user.id, organizationId });
  } catch {
    redirect("/select-organization");
  }
}
