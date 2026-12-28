import "server-only";
import { decodeOutfit } from "@/lib/codec/outfit";
import { adminConfigured, lookOfMessage, publicLookWithCode } from "@/lib/data/admin";
import { NO_MENTIONS, codeBlock } from "@/lib/discord";
import { botConfigured, latestMessages, messageOf, replyTo } from "@/lib/discord-bot";
import { CODE_MAX } from "@/lib/limits";
import { withPaste } from "@/lib/pasted-code";
import { SHOWCASE_CHANNEL, codeIn, type ShowcaseMessage } from "@/lib/showcase-post";
import { siteUrl } from "@/lib/site";
import { addPost, noteFor } from "./add-to-wardrobe";
import { MESSAGE, UPDATE, linkButton, say, type ClickAnswer, type Interaction } from "./reply";
import { translator, type T } from "./t";

// The bot's small reply under a #showcase post that holds a code. Since Eclipse 2.0.0 a code
// carries its picture, so Discord shows it as a long text file; the card gives the short code,
// and lets the post's player add the look to the Community Gallery. Discord does not tell the
// bot about new messages, so /api/cron/showcase looks for them. Nothing is published, and
// nothing is kept, until somebody presses a button.

const BUTTON = /^card:(copy|add):([0-9]{17,20})$/;
export const isCard = (customId: string) => customId.startsWith("card:");
/** Copying answers with a new private message; adding changes the card. */
export const copiesCode = (customId: string) => customId.startsWith("card:copy:");

const PRIMARY = 1;
const SECONDARY = 2;
const LINK = 5;

/** The card under a post: its code, and its look in the Gallery or the way there. */
function card(post: string, look: string | null, t: T) {
  return {
    // Discord draws a line that starts with -# small and grey.
    content: `-# ${t("bot.card.text")}`,
    components: [{
      type: 1,
      components: [
        { type: 2, style: PRIMARY, label: t("bot.card.copy"), custom_id: `card:copy:${post}` },
        look
          ? { type: 2, style: LINK, label: t("bot.look.open"), url: `${siteUrl}/community-gallery/${look}` }
          : { type: 2, style: SECONDARY, label: t("bot.card.add"), custom_id: `card:add:${post}` },
      ],
    }],
  };
}

/** The code a post gives, in its text or its text file. Null when there is none Eclipse can wear. */
async function wearable(post: ShowcaseMessage): Promise<string | null> {
  const code = codeIn((await withPaste(post)).content);
  return code && code.length <= CODE_MAX && decodeOutfit(code).ok ? code : null;
}

/**
 * How old a post may be and still get its card. Runs come up to 30 minutes apart, so this is
 * room for one that failed. It is short because a card a moderator deletes looks the same as
 * one never sent, and would come back until the post is this old.
 */
const RECENT_MS = 60 * 60 * 1000;
/** A run never fills the channel, whatever happened there. */
const MOST = 10;

/** Puts a card under each recent post that holds a code and has none. */
export async function postCards(now = Date.now()): Promise<{ posted: number; failed: number }> {
  const done = { posted: 0, failed: 0 };
  if (!adminConfigured() || !botConfigured()) return done;
  const messages = await latestMessages(SHOWCASE_CHANNEL);
  if (!messages) return { posted: 0, failed: 1 };

  const carded = new Set(messages.filter((m) => m.author.bot).flatMap((m) =>
    (m.components ?? []).flatMap((row) => row.components ?? []).map((b) => BUTTON.exec(b.custom_id ?? "")?.[2])));
  const t = translator();
  for (const post of messages) {
    if (done.posted >= MOST) break;
    if (post.author.bot || carded.has(post.id) || now - Date.parse(post.timestamp) > RECENT_MS) continue;
    // One post that cannot be read must not cost the others their cards.
    try {
      const code = await wearable(post);
      if (!code) continue;
      const look = (await lookOfMessage(post.id)) ?? (await publicLookWithCode(code));
      if (await replyTo(SHOWCASE_CHANNEL, post.id, card(post.id, look, t), { quiet: true })) done.posted++;
      else done.failed++;
    } catch (error) {
      console.error("A showcase post got no card:", error);
      done.failed++;
    }
  }
  return done;
}

/** A card's button. The post is read again, so an edited or deleted one answers as it is now. */
export async function cardButton(interaction: Interaction): Promise<ClickAnswer> {
  const t = translator(interaction.locale);
  const privately = (text: string): ClickAnswer => ({ type: MESSAGE, data: say(text) });
  const click = BUTTON.exec(interaction.data?.custom_id ?? "");
  if (!click) return privately(t("bot.gone"));
  if (!adminConfigured() || !botConfigured()) return privately(t("bot.add.off"));
  const [, verb, id] = click;
  const post = await messageOf(SHOWCASE_CHANNEL, id);
  if (!post) return privately(t("bot.card.gone"));

  if (verb === "copy") {
    const code = await wearable(post);
    if (!code) return privately(t("bot.card.gone"));
    const block = codeBlock(code);
    const text = block ? `${t("bot.card.paste")}\n${block}` : t("bot.card.long");
    // Whoever copies one look is the likeliest to want another.
    return { type: MESSAGE, data: { ...say(text), components: linkButton(t("bot.card.more"), `${siteUrl}/community-gallery`) } };
  }

  const added = await addPost(post, interaction, t);
  if ("refused" in added) return { type: MESSAGE, data: added.refused };
  // Everyone reads the card, so it stays in the server's language.
  const changed: ClickAnswer = { type: UPDATE, data: { ...card(id, added.look, translator(interaction.guild_locale)), allowed_mentions: NO_MENTIONS } };
  const note = await noteFor(added, post, interaction, t);
  return note ? { ...changed, note } : changed;
}
