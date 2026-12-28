import "server-only";
import { adminConfigured, askCode, lookOfMessage, unaskCode } from "@/lib/data/admin";
import { NO_MENTIONS, codeBlock, plain } from "@/lib/discord";
import { botConfigured, messageOf, messagesAfter, messagesBefore, replyTo } from "@/lib/discord-bot";
import { readPaste, withPaste, withPastesOf } from "@/lib/pasted-code";
import { SHOWCASE_CHANNEL, codeFor, codeIn, images, lookWithCode, type ShowcaseMessage } from "@/lib/showcase-post";
import { siteUrl } from "@/lib/site";
import { EPHEMERAL, FORM, MESSAGE, UPDATE, linkButton, say, type ClickAnswer, type Form, type Interaction, type Reply } from "./reply";
import { addShowcaseLook, claimNote, moderates } from "./showcase-look";
import { translator, type T } from "./t";

// "Ask for the code" on a #showcase picture that came without one. The bot replies under the
// post, which tells its player, with a button only they (or a moderator) can use. It opens a
// form for the code, and sending it adds the look to the Community Gallery with the post's
// screenshots and puts the code where it was asked for. A person starts it every time.

const ADD = /^code:add:([0-9]{17,20}):([0-9]{17,20})$/;
const SAVE = /^code:save:([0-9]{17,20}):([0-9]{17,20})$/;

/**
 * The most a form's box takes. A code alone is about a thousand letters, but since Eclipse 2.0.0
 * Share puts a picture inside it, which is far longer: that one goes in as a text file.
 */
const MAX_CODE = 4000;
const MIN_TITLE = 3;
const MAX_TITLE = 80;

const LABEL = 18;
const TEXT = 4;
const FILE = 19;
const SHORT = 1;
const PARAGRAPH = 2;

export const opensCodeForm = (customId: string) => customId.startsWith("code:add:");
export const isCodeForm = (customId: string) => customId.startsWith("code:save:");

const lookUrl = (id: string) => `${siteUrl}/community-gallery/${id}`;
const messageUrl = (guild: string | undefined, id: string) => `https://discord.com/channels/${guild ?? "@me"}/${SHOWCASE_CHANNEL}/${id}`;
const nameOf = (user: { id: string; username?: string; global_name?: string | null }) => plain(user.global_name || user.username || user.id);

const addButton = (post: ShowcaseMessage, t: T) =>
  [{ type: 1, components: [{ type: 2, style: 1, label: t("bot.ask.add"), custom_id: `code:add:${post.id}:${post.author.id}` }] }];

/** Only the player who posted a look has its code; a moderator may enter one they were given. */
const mayAdd = (interaction: Interaction, player: string) =>
  interaction.member?.user.id === player || moderates(interaction.member?.permissions);

export async function askForCode(interaction: Interaction, t: T = translator(interaction.locale)): Promise<Reply> {
  if (!adminConfigured() || !botConfigured()) return say(t("bot.ask.off"));
  const data = interaction.data;
  const post = data?.target_id ? data.resolved?.messages?.[data.target_id] : undefined;
  const asker = interaction.member?.user;
  if (!post || !asker) return say(t("bot.add.noPost"));
  if ((interaction.channel_id ?? post.channel_id) !== SHOWCASE_CHANNEL) {
    return say(t("bot.ask.wrongChannel", { channel: `<#${SHOWCASE_CHANNEL}>` }));
  }
  if (post.author.bot || !images(post).length) return say(t("bot.ask.noPicture"));

  // Nobody is asked for a code that is already there.
  const around = async () => {
    const [earlier, later] = await Promise.all([messagesBefore(SHOWCASE_CHANNEL, post.id), messagesAfter(SHOWCASE_CHANNEL, post.id)]);
    return withPastesOf(post.author.id, [...earlier, post, ...later]);
  };
  const given = codeIn((await withPaste(post)).content) ? post : codeFor(post, await around());
  if (given) return say(t("bot.ask.given", { url: messageUrl(interaction.guild_id, given.id) }));
  const existing = await lookOfMessage(post.id);
  if (existing) return say(t("bot.add.already", { url: lookUrl(existing) }));

  if (asker.id === post.author.id) return { ...say(t("bot.ask.own")), components: addButton(post, t) };

  const turn = await askCode(post.id, asker.id);
  if (turn !== "ok") return say(t(turn === "slow" ? "bot.ask.slow" : "bot.ask.already"));
  // Everyone in the channel reads the request, so it is in the server's language.
  const inServer = translator(interaction.guild_locale);
  const sent = await replyTo(SHOWCASE_CHANNEL, post.id, {
    content: inServer("bot.ask.request", { name: nameOf(asker) }),
    components: addButton(post, inServer),
  }).catch((error: unknown) => {
    // No answer from Discord is a request nobody saw, so it must not count as asked for a week.
    console.error("A request for a code could not be posted:", error);
    return false;
  });
  if (!sent) {
    await unaskCode(post.id);
    return say(t("bot.ask.cannotPost"));
  }
  return say(t("bot.ask.done", { name: nameOf(post.author) }));
}

/** The button's answer. It must be the click's first, so nothing here waits on anything. */
export function codeForm(interaction: Interaction): { type: typeof FORM; data: Form } | ClickAnswer {
  const t = translator(interaction.locale);
  const button = ADD.exec(interaction.data?.custom_id ?? "");
  if (!button) return { type: MESSAGE, data: say(t("bot.gone")) };
  const [, post, player] = button;
  if (!mayAdd(interaction, player)) return { type: MESSAGE, data: say(t("bot.ask.notYours")) };
  return {
    type: FORM,
    data: {
      custom_id: `code:save:${post}:${player}`,
      title: t("bot.ask.formTitle"),
      components: [
        {
          type: LABEL, label: t("bot.ask.codeLabel"), description: t("bot.ask.codeHint"),
          component: { type: TEXT, custom_id: "code", style: PARAGRAPH, max_length: MAX_CODE, placeholder: "ECA1:", required: false },
        },
        {
          type: LABEL, label: t("bot.ask.fileLabel"), description: t("bot.ask.fileHint"),
          component: { type: FILE, custom_id: "file", min_values: 0, max_values: 1, file_types: [".txt"], required: false },
        },
        {
          type: LABEL, label: t("bot.ask.titleLabel"), description: t("bot.ask.titleHint"),
          component: { type: TEXT, custom_id: "title", style: SHORT, max_length: MAX_TITLE, required: false },
        },
      ],
    },
  };
}

const field = (interaction: Interaction, id: string) =>
  interaction.data?.components?.find((c) => c.component?.custom_id === id)?.component?.value ?? "";

/** The code the form gives: typed in, or in the text file attached instead. */
async function codeGiven(interaction: Interaction): Promise<string> {
  const typed = field(interaction, "code");
  if (codeIn(typed) !== null) return typed;
  const id = interaction.data?.components?.find((c) => c.component?.custom_id === "file")?.component?.values?.[0];
  const file = id ? interaction.data?.resolved?.attachments?.[id] : undefined;
  return (file && (await readPaste(file))?.look) ?? typed;
}

/** The form, sent. The request becomes its answer; a refusal is the sender's alone. */
export async function saveCode(interaction: Interaction): Promise<ClickAnswer> {
  const t = translator(interaction.locale);
  const privately = (text: string): ClickAnswer => ({ type: MESSAGE, data: say(text) });
  const form = SAVE.exec(interaction.data?.custom_id ?? "");
  if (!form) return privately(t("bot.gone"));
  if (!adminConfigured() || !botConfigured()) return privately(t("bot.ask.off"));
  const [, postId, player] = form;
  if (!mayAdd(interaction, player)) return privately(t("bot.ask.notYours"));
  const title = field(interaction, "title").trim().slice(0, MAX_TITLE);
  if (title && title.length < MIN_TITLE) return privately(t("bot.ask.shortTitle"));

  // The post itself says whose it is and what it shows, as it is now.
  const post = await messageOf(SHOWCASE_CHANNEL, postId);
  if (!post || post.author.id !== player) return privately(t("bot.ask.postGone"));
  const made = lookWithCode(post, await codeGiven(interaction), title || null, new Date().toISOString());
  if (!made.ok) return privately(t(made.why === "code" ? "bot.ask.badCode" : "bot.ask.noPicture"));

  const added = await addShowcaseLook(made.look);
  if (added.status === "badShot") return privately(t("bot.add.badShot"));

  // A request is for everyone; the button shown to the player alone is not.
  const alone = ((interaction.message?.flags ?? 0) & EPHEMERAL) !== 0;
  const tm = alone ? t : translator(interaction.guild_locale);
  const url = lookUrl(added.id);
  const text = added.status === "added"
    ? tm("bot.ask.added", { title: plain(made.look.title), url })
    : tm("bot.add.already", { url });
  const own = added.status === "added" && interaction.member?.user.id === player;
  const note = own ? await claimNote(added.id, t) : null;
  return {
    type: UPDATE,
    data: {
      content: [text, codeBlock(made.look.code)].filter(Boolean).join("\n"),
      components: linkButton(tm("bot.look.open"), url),
      allowed_mentions: NO_MENTIONS,
    },
    ...(note ? { note } : {}),
  };
}
