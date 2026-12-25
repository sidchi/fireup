import type { UserRole } from "@/generated/prisma/enums";

import { authorize, type CurrentUser } from "./access";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * True if a state-changing request came from this site. Browsers send Origin on every such
 * request, so a missing one is rejected. This backs up the cookie's SameSite=Lax.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return false;
  return URL.canParse(origin) && new URL(origin).host === host;
}

function failure(status: 401 | 403, error: string) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Builds `withRole` over any way of finding the current user, so it can be tested alone. */
export function createRoleGuard(getUser: () => Promise<CurrentUser | null>) {
  return function withRole<Context>(
    roles: readonly UserRole[],
    handler: (request: Request, user: CurrentUser, context: Context) => Promise<Response>,
  ) {
    return async (request: Request, context: Context): Promise<Response> => {
      if (!SAFE_METHODS.has(request.method) && !isSameOrigin(request)) {
        return failure(403, "cross_origin");
      }
      const user = await getUser();
      const decision = authorize(user, roles);
      if (decision === "unauthenticated") return failure(401, "unauthenticated");
      if (decision === "forbidden") return failure(403, "forbidden");
      return handler(request, user!, context);
    };
  };
}
