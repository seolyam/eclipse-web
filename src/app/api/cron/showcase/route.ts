import { postCards } from "@/app/api/discord/interactions/showcase-card";

// Called by Vercel's scheduler (vercel.json schedules) every 15 minutes, the most the plan
// allows, and up to 15 minutes late. It puts the bot's card under new #showcase posts that
// hold a code. `vercel schedules disable showcase` stops it, and later deploys keep it stopped.
export async function GET(request: Request) {
  // Vercel sends this header when CRON_SECRET is set. With no secret, nothing passes.
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }
  const done = await postCards();
  // A run where nothing worked shows in the scheduler's log.
  return Response.json(done, { status: done.failed && !done.posted ? 500 : 200 });
}
