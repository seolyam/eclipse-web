import "server-only";
import { adminConfigured, lookOfMessage } from "@/lib/data/admin";
import { botConfigured, messagesAfter, messagesBefore } from "@/lib/discord-bot";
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

/** The sign-in note for a look its own player just added. Null for a moderator, or a look that was already there. */
export const noteFor = async (added: { look: string; fresh: boolean }, post: ShowcaseMessage, interaction: Interaction, t: T) =>
  added.fresh && interaction.member?.user.id === post.author.id ? claimNote(added.look, t) : null;

// The post itself, or the same code published on the site or from another post: the
// database answers one public look per code with the look already there.
export async function addPost(clicked: ShowcaseMessage, interaction: Interaction, t: T): Promise<AddedPost> {
  const refused = (text: string): AddedPost => ({ refused: say(text) });
  if (interaction.member?.user.id !== clicked.author.id && !moderates(interaction.member?.permissions)) {
    return refused(t("bot.add.notYours"));
  }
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
  const added = await addPost(clicked, interaction, t);
  if ("refused" in added) return added.refused;
  const note = await noteFor(added, clicked, interaction, t);
  if (note) return note;
  return say(t(added.fresh ? "bot.add.added" : "bot.add.already", { url: `${siteUrl}/community-gallery/${added.look}` }));
}
