import "server-only";
import { revalidatePath } from "next/cache";
import { repository } from "@/lib/data";
import { adminConfigured, messagesOfPlayer, removeDiscordLook } from "@/lib/data/admin";
import { NO_MENTIONS } from "@/lib/discord";
import { botConfigured, latestMessages, messageOf, pinnedIn, replyTo } from "@/lib/discord-bot";
import { mayHoldPaste } from "@/lib/pasted-code";
import { SHOWCASE_CHANNEL, codeIn, type ShowcaseMessage } from "@/lib/showcase-post";
import { siteUrl } from "@/lib/site";
import { ON_SITE, TAKEN_OFF, addPost, handled, mark, mayAct } from "./add-to-wardrobe";
import { MESSAGE, UPDATE, say, signInButton, type ClickAnswer, type Interaction, type Reply } from "./reply";
import { moderates } from "./showcase-look";
import { translator, type T } from "./t";

// #showcase posts that hold a code become Community Gallery looks by themselves. Discord does
// not tell the bot about new messages, so /api/cron/showcase looks for them. The bot's
// reaction on a post says it is done, which is also the only record kept. A player's first
// look gets one reply, the card, with the way to see it, to sign in for it and to remove it.
//
// Players must have been told: nothing is added unless a pinned message in the channel gives
// the words that keep a post off the site, and never a post older than that notice.

/** What a player writes to keep a post off the site. The pinned notice gives the first one. */
const KEEP_OFF = /\bno[\s-]?site\b|(?<!\p{L})без\s+сайта(?!\p{L})/iu;

const BUTTON = /^card:(?:(add):([0-9]{17,20})|(remove):([0-9]{17,20}):([0-9a-f-]{36}))$/;
export const isCard = (customId: string) => customId.startsWith("card:");

const SECONDARY = 2;
const LINK = 5;

const row = (...components: unknown[]) => [{ type: 1, components }];

/** What everyone reads under a player's first look. `unclaimed` is a look no site account holds yet. */
const onSite = (post: string, look: string, unclaimed: boolean, t: T) => ({
  content: t("bot.card.text"),
  components: row(
    { type: 2, style: LINK, label: t("bot.card.view"), url: `${siteUrl}/community-gallery/${look}` },
    ...(unclaimed ? [signInButton(look, t)] : []),
    { type: 2, style: SECONDARY, label: t("bot.card.remove"), custom_id: `card:remove:${post}:${look}` },
  ),
});

const takenOff = (post: string, t: T) => ({
  content: t("bot.card.removed"),
  components: row({ type: 2, style: SECONDARY, label: t("bot.card.add"), custom_id: `card:add:${post}` }),
});

const isUnclaimed = async (look: string) => Boolean((await repository.getOutfit(look))?.sharedOnDiscord);

const MINUTE = 60 * 1000;
/** Time to take a post back or change it before it is on the site. */
const SETTLED_MS = 5 * MINUTE;
/** How far back a run looks: room for runs that failed, and for a picture sent after its code. */
const RECENT_MS = 3 * 60 * MINUTE;
/** The time around a code in which its player's words and pictures belong to it, as in pictureFor. */
const BESIDE_MS = 60 * MINUTE;
/** A run stays short and never fills the Gallery, whatever happened in the channel. */
const MOST = 5;

/** The first post that could be added by itself, as a Discord id: 30 December 2026. */
const SINCE = BigInt(Date.UTC(2026, 11, 30) - 1_420_070_400_000) << BigInt(22);

const holdsCode = (m: ShowcaseMessage) => codeIn(m.content) !== null || mayHoldPaste(m);

/** The post says so, or its player does beside it, in a message that is not another look's. */
const keptOff = (post: ShowcaseMessage, channel: ShowcaseMessage[]) =>
  channel.some((m) => KEEP_OFF.test(m.content) && m.author.id === post.author.id
    && (m.id === post.id || (!holdsCode(m) && Math.abs(Date.parse(m.timestamp) - Date.parse(post.timestamp)) < BESIDE_MS)));

/** Whether the bot has added a look of this player's by itself before, so they had the card. */
const hadCard = async (player: string, post: string) =>
  (await messagesOfPlayer(player)).some((m) => m !== post && BigInt(m) >= SINCE);

/** Adds each new post that holds a code, and says so under a player's first. */
export async function addNewPosts(now = Date.now()): Promise<{ added: number; failed: number }> {
  const done = { added: 0, failed: 0 };
  if (!adminConfigured() || !botConfigured()) return done;
  const pinned = await pinnedIn(SHOWCASE_CHANNEL);
  if (!pinned) return { added: 0, failed: 1 };
  const told = pinned.filter((p) => KEEP_OFF.test(p.content)).map((p) => Date.parse(p.changed));
  if (!told.length) return done;
  const from = Math.max(Math.min(...told), now - RECENT_MS);
  const channel = await latestMessages(SHOWCASE_CHANNEL);
  if (!channel) return { added: 0, failed: 1 };

  const t = translator();
  for (const post of channel) {
    if (done.added >= MOST) break;
    const at = Date.parse(post.timestamp);
    if (post.author.bot || at < from || now - at < SETTLED_MS || handled(post) || !holdsCode(post) || keptOff(post, channel)) continue;
    // One post that cannot be read must not cost the others their looks.
    try {
      const added = await addPost(post, t);
      // No code Eclipse can wear, or no picture yet. The next run asks again until the post is old.
      if ("refused" in added) continue;
      if (added.fresh) done.added++;
      const first = added.fresh && !(await hadCard(post.author.id, post.id));
      const marked = await mark(post, ON_SITE);
      const said = !first || (await replyTo(SHOWCASE_CHANNEL, post.id, onSite(post.id, added.look, await isUnclaimed(added.look), t), { quiet: true }));
      if (!marked || !said) done.failed++;
    } catch (error) {
      console.error("A showcase post was not added:", error);
      done.failed++;
    }
  }
  return done;
}

/** A card's button: takes the look off the site, or puts it back. */
export async function cardButton(interaction: Interaction): Promise<ClickAnswer> {
  const t = translator(interaction.locale);
  const privately = (text: string): ClickAnswer => ({ type: MESSAGE, data: say(text) });
  const [, add, addPostId, , removePostId, look] = BUTTON.exec(interaction.data?.custom_id ?? "") ?? [];
  const id = add ? addPostId : removePostId;
  if (!id) return privately(t("bot.gone"));
  const who = interaction.member?.user;
  if (!who || !adminConfigured() || !botConfigured()) return privately(t("bot.add.off"));
  // Everyone reads the card, so it stays in the server's language.
  const inServer = translator(interaction.guild_locale);
  const change = (card: Omit<Reply, "allowed_mentions">): ClickAnswer => ({ type: UPDATE, data: { ...card, allowed_mentions: NO_MENTIONS } });
  const post = await messageOf(SHOWCASE_CHANNEL, id);
  const markPost = (emoji: typeof ON_SITE | typeof TAKEN_OFF) =>
    post && mark(post, emoji).catch((error: unknown) => console.error("A post got no reaction:", error));

  if (!add) {
    // The post may be gone already; its look can still be removed.
    const result = await removeDiscordLook(who.id, look, moderates(interaction.member?.permissions));
    if (result === "refused") return privately(t("bot.card.notYours"));
    await markPost(TAKEN_OFF);
    if (result === "removed") for (const path of ["/community-gallery", `/community-gallery/${look}`, "/"]) revalidatePath(path);
    return change(takenOff(id, inServer));
  }

  if (!post) return privately(t("bot.card.gone"));
  if (!mayAct(interaction, post.author.id)) return privately(t("bot.add.notYours"));
  const added = await addPost(post, t);
  if ("refused" in added) return { type: MESSAGE, data: added.refused };
  await markPost(ON_SITE);
  return change(onSite(id, added.look, await isUnclaimed(added.look), inServer));
}
