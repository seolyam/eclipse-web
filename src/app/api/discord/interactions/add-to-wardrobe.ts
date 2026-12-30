import "server-only";
import { adminConfigured, lookOfMessage, publicLookWithCode } from "@/lib/data/admin";
import { botConfigured, messagesAfter, messagesBefore, react } from "@/lib/discord-bot";
import { withPaste, withPastesOf } from "@/lib/pasted-code";
import { SHOWCASE_CHANNEL, codeFor, codeIn, images, lookWithCode, showcaseLook, type NoLook, type ShowcaseLook, type ShowcaseMessage } from "@/lib/showcase-post";
import { siteUrl } from "@/lib/site";
import { say, type Interaction, type Reply } from "./reply";
import { addShowcaseLook, claimNote, moderates } from "./showcase-look";
import { translator, type T } from "./t";

// "Add to Community Gallery" on a #showcase post's right-click menu: what
// tools/import-discord-showcase.mts does for the whole channel, for one post, at once.
// Its player, or a moderator, can add it; the look is credited to the player either way.

type Made = { ok: true; look: ShowcaseLook } | { ok: false; why: NoLook };

/** The look a post makes: the post holds a code, or shows the picture of a code its player sent beside it. */
function lookFrom(target: ShowcaseMessage, code: ShowcaseMessage, around: ShowcaseMessage[]): Made {
  if (code === target) return showcaseLook(target, new Map([...around, target].map((m) => [m.id, m])), around);
  // The screenshots right-clicked are the ones meant, also when the code carries a picture of its own.
  const made = lookWithCode(target, code.content, null, target.timestamp);
  return made.ok ? made : { ok: false, why: made.why === "code" ? "badCode" : "noPicture" };
}

/** The look a post became, now ("fresh") or before, or what to tell the person who asked. */
export type AddedPost = { look: string; fresh: boolean } | { refused: Reply };

/** The bot's reactions on a post: its look is on the site, or was taken off it. Either means the scheduled run leaves the post alone. */
export const ON_SITE = "🌐";
export const TAKEN_OFF = "🚫";

const reacted = (post: ShowcaseMessage, emoji: string) => post.reactions?.some((r) => r.me && r.emoji.name === emoji) ?? false;
export const handled = (post: ShowcaseMessage) => reacted(post, ON_SITE) || reacted(post, TAKEN_OFF);

/** Swaps the bot's reaction. The new one goes on first, so the post is never without one in between. */
export async function mark(post: ShowcaseMessage, emoji: typeof ON_SITE | typeof TAKEN_OFF): Promise<boolean> {
  const other = emoji === ON_SITE ? TAKEN_OFF : ON_SITE;
  const done = reacted(post, emoji) || (await react(SHOWCASE_CHANNEL, post.id, emoji));
  if (done && reacted(post, other)) await react(SHOWCASE_CHANNEL, post.id, other, false);
  return done;
}

/** Whether someone may add this post, or take its look off the site: its player, or a moderator. */
export const mayAct = (interaction: Interaction, player: string) =>
  interaction.member?.user.id === player || moderates(interaction.member?.permissions);

// The post itself, or the same code published on the site or from another post: the
// database answers one public look per code with the look already there.
// Who may ask for that is the caller's to check.
export async function addPost(clicked: ShowcaseMessage, t: T): Promise<AddedPost> {
  const refused = (text: string): AddedPost => ({ refused: say(text) });
  const target = await withPaste(clicked);
  const coded = codeIn(target.content) !== null;
  if (!coded && !images(target).length) return refused(t("bot.add.noCode"));
  const existing = await lookOfMessage(target.id);
  if (existing) return { look: existing, fresh: false };

  // Players often send the code and its picture as two posts, in either order, so when one
  // half is missing here, read both sides.
  const read = async () => {
    const [before, after] = await Promise.all([messagesBefore(SHOWCASE_CHANNEL, target.id), messagesAfter(SHOWCASE_CHANNEL, target.id)]);
    return withPastesOf(target.author.id, [...before, target, ...after]);
  };
  const around = coded && images(target).length ? [] : await read();
  const code = coded ? target : codeFor(target, around);
  if (!code) return refused(t("bot.add.noCode"));
  const other = code === target ? null : await lookOfMessage(code.id);
  if (other) return { look: other, fresh: false };
  const made = lookFrom(target, code, around);
  if (!made.ok) return refused(t("bot.add.cannot", { reason: t(`bot.add.why.${made.why}`) }));
  // The database settles this too, but only after the screenshots were compressed and stored.
  const published = await publicLookWithCode(made.look.code);
  if (published) return { look: published, fresh: false };

  const added = await addShowcaseLook(made.look);
  if (added.status === "badShot") return refused(t("bot.add.badShot"));
  return { look: added.id, fresh: added.status === "added" };
}

export async function addToWardrobe(interaction: Interaction, t: T = translator(interaction.locale)): Promise<Reply> {
  if (!adminConfigured() || !botConfigured()) return say(t("bot.add.off"));
  const data = interaction.data;
  const clicked = data?.target_id ? data.resolved?.messages?.[data.target_id] : undefined;
  if (!clicked) return say(t("bot.add.noPost"));
  if ((interaction.channel_id ?? clicked.channel_id) !== SHOWCASE_CHANNEL) {
    return say(t("bot.add.wrongChannel", { channel: `<#${SHOWCASE_CHANNEL}>` }));
  }
  if (!mayAct(interaction, clicked.author.id)) return say(t("bot.add.notYours"));
  const added = await addPost(clicked, t);
  if ("refused" in added) return added.refused;
  await mark(clicked, ON_SITE).catch((error: unknown) => console.error("A post got no reaction:", error));
  // A moderator cannot sign in for its player, and a look that was already there may be somebody else's.
  const note = added.fresh && interaction.member?.user.id === clicked.author.id ? await claimNote(added.look, t) : null;
  if (note) return note;
  return say(t(added.fresh ? "bot.add.added" : "bot.add.already", { url: `${siteUrl}/community-gallery/${added.look}` }));
}
