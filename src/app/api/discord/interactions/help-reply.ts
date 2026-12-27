import { AMBER, NO_MENTIONS } from "@/lib/discord";
import { HELP_IDS } from "@/lib/help";
import { SHOWCASE_CHANNEL } from "@/lib/showcase-post";
import { siteUrl } from "@/lib/site";
import type { Reply } from "./reply";
import type { T } from "./t";

// /help, for everyone in the channel to read. With no topic it is the guide's list of common
// fixes; a topic answers one question, so someone helping can post just that. Apart from the
// list of the bot's own commands, every answer is text the site already shows.

const link = (label: string, url: string) => ({ type: 2, style: 5, label, url });
const numbered = (steps: string[]) => steps.map((step, i) => `${i + 1}. ${step}`).join("\n");

/** A topic's title, text and links, by the value its choice sends (src/lib/discord-commands.json). */
const TOPICS: Record<string, (t: T) => { title: string; text: string; links: [string, string][] }> = {
  install: (t) => ({
    title: t("landing.downloadTitle"),
    text: `${t("landing.downloadLead")}\n\n${numbered([t("guide.steps.files.body"), t("guide.steps.start.body")])}`,
    links: [[t("landing.download"), "/#download"], [t("bot.help.open"), "/guide"]],
  }),
  update: (t) => ({
    title: t("bot.help.updateTitle"),
    text: t("landing.downloadUpdate"),
    links: [[t("landing.download"), "/#download"], [t("bot.help.changes"), "/changelog"]],
  }),
  link: (t) => ({
    title: t("guide.linkTitle"),
    text: `${numbered([t("guide.link.open"), t("guide.link.code"), t("guide.link.enter"), t("guide.link.done")])}\n\n${t("guide.linkAfter")}`,
    links: [[t("guide.linkOpen"), "/loadouts"], [t("bot.help.open"), "/guide#link"]],
  }),
  commands: (t) => ({
    title: t("bot.help.commandsTitle"),
    text: t("bot.help.commands", { channel: `<#${SHOWCASE_CHANNEL}>` }),
    links: [[t("bot.look.open"), "/community-gallery"]],
  }),
  ...Object.fromEntries(HELP_IDS.map((id) => [id, (t: T) => ({
    title: t(`help.${id}.question`),
    text: t(`help.${id}.answer`),
    links: [[t("bot.help.open"), "/guide#help"], [t("landing.download"), "/#download"]] as [string, string][],
  })])),
};

export const HELP_TOPICS = Object.keys(TOPICS);

export function helpReply(topic: string, t: T): Reply {
  const { title, text, links } = Object.hasOwn(TOPICS, topic) ? TOPICS[topic](t) : {
    title: t("bot.help.title"),
    text: `${HELP_IDS.map((id) => `**${t(`help.${id}.question`)}**\n${t(`help.${id}.answer`)}`).join("\n\n")}\n\n${t("bot.help.more")}`,
    links: [[t("bot.help.open"), "/guide#help"], [t("landing.download"), "/#download"]] as [string, string][],
  };
  return {
    embeds: [{ title, description: text, color: AMBER, footer: { text: t("bot.help.footer") } }],
    components: [{ type: 1, components: links.map(([label, path]) => link(label, `${siteUrl}${path}`)) }],
    allowed_mentions: NO_MENTIONS,
  };
}
