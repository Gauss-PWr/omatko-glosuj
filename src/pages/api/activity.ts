import type { APIRoute } from "astro";
import { z } from "astro/zod";
import { activityService, authService } from "$lib/server";
import { userEventSchema } from "$lib/domain/user";

const body = z.strictObject({ event: userEventSchema });

/**
 * Records that the signed-in user's app went to the foreground or background
 * (see src/components/ActivityTracker.astro). Sent with `keepalive`, so the
 * response is never read: 204 on success, a bare status otherwise.
 */
export const POST: APIRoute = async ({ cookies, request }) => {
  const token = cookies.get("omatko-token")?.value;
  const auth = token ? await authService.auth(token) : undefined;
  if (!auth?.ok) return new Response(null, { status: 401 });

  let parsed;
  try {
    parsed = body.safeParse(await request.json());
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!parsed.success) return new Response(null, { status: 400 });

  await activityService.record(auth.value.userId, parsed.data.event);
  return new Response(null, { status: 204 });
};
