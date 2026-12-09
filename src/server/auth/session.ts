import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { auth } from "./auth";
import { db } from "@/server/db";
import { AccessDeniedError, NoActiveOrganizationError, UnauthenticatedError } from "@/server/permissions/errors";
import { resolveOrgContext, type OrgContext } from "@/server/permissions/context";
import type { Permission } from "@/server/permissions/roles";
import { requireRenterLinks, resolveRenterContext, type RenterContext } from "@/server/permissions/renter-context";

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

/** For portal Server Actions / Route Handlers: the signed-in renter's links, or throws. */
export async function requireRenterContext(): Promise<RenterContext> {
  const session = await requireSession();
  return requireRenterLinks(await resolveRenterContext(db, session.user.id));
}

/** Memoised per request: the renter links of the signed-in user (null if none). */
export const getRenterContext = cache(async (): Promise<RenterContext | null> => {
  const session = await getSession();
  return session ? resolveRenterContext(db, session.user.id) : null;
});

/** For portal pages: sign-in, or the organization hub when this login has no rentals. */
export async function requirePageRenterContext(): Promise<RenterContext> {
  await requirePageSession();
  const ctx = await getRenterContext();
  if (!ctx) redirect("/select-organization");
  return ctx;
}

/** A platform administrator (user.role = 'admin', granted only by `pnpm admin:grant`; ADR-045). */
export interface PlatformAdminContext {
  readonly userId: string;
}

function isPlatformAdmin(session: AppSession): boolean {
  return session.user.role === "admin" && !session.user.banned;
}

/** For admin Server Actions: throws unless the signed-in user is a platform admin. */
export async function requirePlatformAdmin(): Promise<PlatformAdminContext> {
  const session = await requireSession();
  if (!isPlatformAdmin(session)) throw new AccessDeniedError("not_platform_admin");
  return { userId: session.user.id };
}

/** For /admin pages: a plain 404 for everyone else, so the area is not advertised. */
export async function requirePagePlatformAdmin(): Promise<PlatformAdminContext> {
  const session = await requirePageSession();
  if (!isPlatformAdmin(session)) notFound();
  return { userId: session.user.id };
}
