import { withRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { handleSubscribe, handleUnsubscribe } from "@/lib/push/http";

/** `withRole` also refuses a cross-origin request. */
export const POST = withRole(["TRAINER", "CLIENT"], (request, user) =>
  handleSubscribe(getPrisma(), user.id, request),
);

export const DELETE = withRole(["TRAINER", "CLIENT"], (request, user) =>
  handleUnsubscribe(getPrisma(), user.id, request),
);
