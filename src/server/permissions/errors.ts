/** Thrown when there is no valid session. */
export class UnauthenticatedError extends Error {
  readonly code = "UNAUTHENTICATED" as const;
  constructor() {
    super("Please sign in to continue.");
  }
}

/**
 * Thrown for BOTH "not a member / no permission" AND "record not in your
 * organization". Using one error avoids revealing whether another
 * organization owns a guessed ID (manifest §9).
 */
export class AccessDeniedError extends Error {
  readonly code = "ACCESS_DENIED" as const;
  constructor(readonly reason: string = "denied") {
    super("You do not have access to this item, or it does not exist.");
  }
}

/** Thrown when a user has no active organization selected. */
export class NoActiveOrganizationError extends Error {
  readonly code = "NO_ACTIVE_ORGANIZATION" as const;
  constructor() {
    super("Choose an organization to continue.");
  }
}
