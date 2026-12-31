import { after } from "next/server";
import { repository } from "@/lib/data";
import { adminConfigured, type CopiedLook, markCopies, mostCopied, recordLookOfTheWeek } from "@/lib/data/admin";
import { AMBER, plain, postWebhook } from "@/lib/discord";
import { crownLookOfTheWeek, weekRoleMention } from "@/lib/discord-roles";
import { siteUrl } from "@/lib/site";

// Called by Vercel's scheduler (vercel.json crons) every Monday. It posts the look of
// the week to the community Discord through DISCORD_WEBHOOK_URL, records the win for its
// creator's profile badge, and moves the Look of the Week role to its player. The same post
// names the looks visitors copied most, so their creators hear that people wear them. A quiet
// week posts nothing and takes the role back: the site only shows what was recorded.

/**
 * Roles and the record never stop the weekly post: they run after the answer, once the
 * post is out, and each one's failure is logged without stopping the others.
 */
async function roles(winner: string | null) {
  const [crown, record, mark] = await Promise.allSettled([
    crownLookOfTheWeek(winner),
    winner && adminConfigured() ? recordLookOfTheWeek() : null,
    // Every Monday, a quiet one too: the next post counts one week, not two.
    adminConfigured() ? markCopies() : null,
  ]);
  if (crown.status === "rejected") console.error("The Look of the Week role failed:", crown.reason);
  if (record.status === "rejected") console.error("Recording the Look of the Week failed:", record.reason);
  if (mark.status === "rejected") console.error("Starting the next week of copies failed:", mark.reason);
}

/** How long the copies may hold the post back: it is worth more than they are. */
const COPIES_WAIT_MS = 5000;

/** The week's most copied looks, or none when they cannot be read: the post goes out either way. */
async function copied(): Promise<CopiedLook[]> {
  if (!adminConfigured()) return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("no answer in time")), COPIES_WAIT_MS);
  });
  return Promise.race([mostCopied(), late]).catch((error: unknown) => {
    console.error("The most copied looks could not be read:", error);
    return [];
  }).finally(() => clearTimeout(timer));
}

const copiedLine = ({ outfit_id, title, author, copies }: CopiedLook) =>
  // A title's brackets would end the link early, so plain() escapes them with the rest.
  `[${plain(title.slice(0, 100))}](${siteUrl}/community-gallery/${outfit_id})${author ? ` by **${plain(author)}**` : ""} · ${copies} ${copies === 1 ? "copy" : "copies"}`;

/** The award's words: who won, with how many upvotes, and what they wear for it. */
function award(author: string | null, votes: number): string {
  const upvotes = `${votes.toLocaleString("en-US")} ${votes === 1 ? "upvote" : "upvotes"}`;
  const won = `${author ? `Congratulations, **${plain(author)}**! Your` : "This"} look got ${upvotes}, `
    + "the most of any look posted in the last seven days.";
  const role = weekRoleMention();
  return author && role ? `${won}\n\nYou wear the ${role} role until next Monday.` : won;
}

export async function GET(request: Request) {
  // Vercel sends this header when CRON_SECRET is set. With no secret, nothing passes.
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }
  const hook = process.env.DISCORD_WEBHOOK_URL;
  // A database that cannot answer is not a quiet week: nobody loses the role over it, and the
  // failed run shows in the scheduler's log.
  const read = await repository.lookOfTheWeek({ failure: "throw" }).then((pick) => ({ pick }), (error: unknown) => {
    console.error("The Look of the Week could not be read:", error);
    return null;
  });
  if (!read) return Response.json({ posted: false }, { status: 500 });
  const { pick } = read;
  const favourites = hook && pick ? await copied() : [];
  // Registered here so a quiet week or a refused post still moves the roles.
  after(() => roles(pick?.post.id ?? null));
  if (!hook || !pick) return Response.json({ posted: false });

  const { post, votes } = pick;
  const url = `${siteUrl}/community-gallery/${post.id}`;
  // Nothing runs this again before next Monday, so it waits out more than other posts do.
  const posted = await postWebhook(hook, [{
    author: { name: "⭐ Look of the Week" },
    title: post.title.slice(0, 256),
    url,
    description: award(post.author, votes),
    color: AMBER,
    ...(favourites.length ? { fields: [{ name: "Most copied this week", value: favourites.map(copiedLine).join("\n").slice(0, 1024) }] } : {}),
    ...(post.gallery.length ? { image: { url: `${url}/cover` } } : {}),
    footer: { text: "Want to be next? Post a look in the Community Gallery and collect upvotes." },
  }], {
    tries: 5,
    maxWaitMs: 30_000,
    buttons: [
      { label: "See the look and copy its code", url },
      { label: "Open the Community Gallery", url: `${siteUrl}/community-gallery` },
    ],
  });
  if (!posted) return Response.json({ posted: false }, { status: 502 });
  return Response.json({ posted: true, id: post.id });
}
