import { syncLinkedRoles } from "@/lib/linked-roles";

// Called by Vercel's scheduler (vercel.json crons) every day: each connected player's
// looks and upvotes, to Discord, so their Linked Roles follow what they publish.
export async function GET(request: Request) {
  // Vercel sends this header when CRON_SECRET is set. With no secret, nothing passes.
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }
  const done = await syncLinkedRoles();
  // One player failing is theirs, and is tried again tomorrow. Everyone failing is ours, such
  // as an app secret that was reset, so the scheduler's log shows it.
  return Response.json(done, { status: done.failed && !done.pushed ? 500 : 200 });
}
