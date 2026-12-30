import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShowcaseMessage } from "@/lib/showcase-post";
import type { Interaction } from "./reply";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

// Discord and the database are stubbed: what is proved here is which posts become looks, that
// players were told first and can say no, that a player gets one card, and who may press what.
let configured = true;
/** Looks by the showcase message they came from. */
let looks: Record<string, { id: string; player: string }> = {};
let byCode: Record<string, string> = {};
/** Whether the look's player has signed in on the site, so it is theirs already. */
let hasAccount = true;
const imported: { discordId: string; messageId: string }[] = [];
const removals: [string, string, boolean][] = [];
vi.mock("@/lib/data/admin", () => ({
  adminConfigured: () => configured,
  lookOfMessage: async (id: string) => looks[id]?.id ?? null,
  messagesOfPlayer: async (player: string) => Object.keys(looks).filter((m) => looks[m].player === player),
  publicLookWithCode: async (code: string) => byCode[code] ?? null,
  storeScreenshot: async () => {},
  removeScreenshots: async () => {},
  importDiscordLook: async (id: string, look: { discordId: string; messageId: string }) => {
    imported.push(look);
    looks[look.messageId] = { id, player: look.discordId };
    return id;
  },
  removeDiscordLook: async (player: string, look: string, moderates: boolean) => {
    removals.push([player, look, moderates]);
    const message = Object.keys(looks).find((m) => looks[m].id === look);
    if (!message) return "gone";
    if (looks[message].player !== player && !moderates) return "refused";
    delete looks[message];
    return "removed";
  },
}));
vi.mock("@/lib/data/compress", () => ({
  compressScreenshot: async () => ({ full: Buffer.from("f"), thumb: Buffer.from("t"), small: Buffer.from("s") }),
}));
vi.mock("@/lib/look-feed", () => ({ announceLook: async () => {} }));
vi.mock("@/lib/data", () => ({ repository: { getOutfit: async (id: string) => ({ id, sharedOnDiscord: !hasAccount }) } }));

let channel: ShowcaseMessage[] | null = [];
let pins: { content: string; changed: string }[] | null = [];
let canReact = true;
let fileBreaks = false;
const replies: { message: string; body: { content: string; components: unknown[] }; options: unknown }[] = [];
const CODE = "ECA1:c2xvdCAxNSA0MjAK";
const V2 = `${CODE}~P1:${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(60_000)]).toString("base64")}`;
vi.mock("@/lib/discord-bot", () => ({
  botConfigured: () => configured,
  latestMessages: async () => channel,
  pinnedIn: async () => pins,
  messageOf: async (_: string, id: string) => channel?.find((m) => m.id === id) ?? null,
  messagesBefore: async (_: string, id: string) => (channel ?? []).filter((m) => m.id < id),
  messagesAfter: async (_: string, id: string) => (channel ?? []).filter((m) => m.id > id),
  download: async (url: string) => {
    if (fileBreaks && url.endsWith("broken.txt")) throw new Error("no answer");
    return url.endsWith(".txt") ? Buffer.from(V2) : Buffer.from("png");
  },
  react: async (_: string, message: string, name: string, on = true) => {
    if (!canReact) return false;
    const post = channel!.find((m) => m.id === message)!;
    post.reactions = (post.reactions ?? []).filter((r) => r.emoji.name !== name);
    if (on) post.reactions.push({ me: true, emoji: { name } });
    return true;
  },
  replyTo: async (_: string, message: string, body: { content: string; components: unknown[] }, options: unknown) =>
    (replies.push({ message, body, options }), true),
}));

const { cardButton, addNewPosts } = await import("./showcase-card");
const { SHOWCASE_CHANNEL } = await import("@/lib/showcase-post");
const { siteUrl } = await import("@/lib/site");

const NOW = Date.parse("2026-12-31T12:00:00.000Z");
const PLAYER = "354266414397390858";
const STRANGER = "708022303841058907";
const LOOK = "11111111-1111-4111-8111-111111111111";
const MODERATOR = String(1 << 13);
/** Ids after the day the bot began adding posts by itself. */
const id = (n: number) => `15880000000000000${String(n).padStart(2, "0")}`;
const minutesAgo = (n: number) => new Date(NOW - n * 60_000).toISOString();
const NOTICE = { content: "Posts with a code go on the website. Write **no site** to keep yours off.", changed: minutesAgo(24 * 60) };
const FILE = { url: "https://cdn.discordapp.com/attachments/1/2/message.txt", content_type: "text/plain; charset=utf-8", size: V2.length };
const IMAGE = { url: "https://cdn.discordapp.com/attachments/1/2/shot.png", content_type: "image/png" };
const by = (player: string) => ({ id: player, username: "happy", global_name: "Happy" });
const post = (n: number, over: Partial<ShowcaseMessage> = {}): ShowcaseMessage => ({
  id: id(n), channel_id: SHOWCASE_CHANNEL, timestamp: minutesAgo(10), content: "", author: by(PLAYER), attachments: [IMAGE, FILE], ...over,
});
type Button = { style: number; label: string; custom_id?: string; url?: string };
const buttons = (components: unknown) => (components as { components: Button[] }[])[0].components;
const marks = (n: number) => (channel!.find((m) => m.id === id(n))!.reactions ?? []).map((r) => r.emoji.name);
const press = (custom_id: string, who = PLAYER, permissions = "0", locale = "en-US"): Interaction => ({
  type: 3, application_id: "1", token: "t", guild_id: "2", channel_id: SHOWCASE_CHANNEL, locale, guild_locale: "en-US",
  member: { user: { id: who }, permissions }, message: { id: "1400000000000000099", flags: 0 }, data: { name: "", custom_id },
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  configured = canReact = hasAccount = true;
  fileBreaks = false;
  looks = {};
  byCode = {};
  channel = [];
  pins = [NOTICE];
  replies.length = imported.length = removals.length = 0;
});

describe("a showcase post with a code", () => {
  it("becomes its player's look, marked with a reaction and told once, quietly", async () => {
    hasAccount = false;
    channel = [post(1)];
    expect(await addNewPosts(NOW)).toEqual({ added: 1, failed: 0 });
    expect(imported).toMatchObject([{ discordId: PLAYER, messageId: id(1) }]);
    expect(marks(1)).toEqual(["🌐"]);
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({ message: id(1), options: { quiet: true } });
    const look = looks[id(1)].id;
    expect(replies[0].body.content).toContain("no site");
    const [view, signIn, remove] = buttons(replies[0].body.components);
    expect(view.url).toBe(`${siteUrl}/community-gallery/${look}`);
    expect(signIn.url).toContain("/auth/login?provider=discord");
    expect(remove.custom_id).toBe(`card:remove:${id(1)}:${look}`);

    // The next runs leave it alone, and the player's later looks get the reaction alone.
    expect(await addNewPosts(NOW)).toEqual({ added: 0, failed: 0 });
    channel.push(post(2, { content: "ECA1:c2xvdCAxNSA0MjEK", attachments: [IMAGE] }));
    expect(await addNewPosts(NOW)).toEqual({ added: 1, failed: 0 });
    expect(marks(2)).toEqual(["🌐"]);
    expect(replies).toHaveLength(1);
  });

  it("offers no sign-in to a player whose account has the look, and tells one whose older looks were added by hand", async () => {
    looks = { "1400000000000000001": { id: LOOK, player: PLAYER } };
    channel = [post(1)];
    await addNewPosts(NOW);
    expect(buttons(replies[0].body.components).map((b) => b.label)).toEqual(["View on the website", "Remove"]);
  });

  it("is left alone until the pinned notice is there, and when it is older than the notice", async () => {
    channel = [post(1)];
    pins = [{ content: "Show us your looks! https://eclipsewow.vercel.app", changed: NOTICE.changed }];
    expect(await addNewPosts(NOW)).toEqual({ added: 0, failed: 0 });
    pins = [{ ...NOTICE, changed: minutesAgo(9) }];
    expect(await addNewPosts(NOW)).toEqual({ added: 0, failed: 0 });
    expect(imported).toEqual([]);
    expect(marks(1)).toEqual([]);
    pins = null;
    expect(await addNewPosts(NOW)).toEqual({ added: 0, failed: 1 });
  });

  it.each(["no site", "Vampire, No Site please", "nosite", "no-site", "без сайта", "Мой образ (Без сайта)"])("stays off the site when it says %j", async (words) => {
    channel = [post(1, { content: words })];
    expect(await addNewPosts(NOW)).toEqual({ added: 0, failed: 0 });
    expect(imported).toEqual([]);
  });

  it("stays off when its player says so beside it, but not for another look or another player", async () => {
    const words = (n: number, over: Partial<ShowcaseMessage>) => post(n, { content: "no site", attachments: [IMAGE], ...over });
    channel = [words(1, {}), post(2)];
    expect((await addNewPosts(NOW)).added).toBe(0);
    channel = [words(1, { author: by(STRANGER) }), words(2, { attachments: [FILE] }), post(3)];
    expect((await addNewPosts(NOW)).added).toBe(1);
    expect(imported.map((l) => l.messageId)).toEqual([id(3)]);
  });

  it.each(["not on this site", "no sites here", "volcano site", "безсайтов"])("is not kept off by %j", async (words) => {
    channel = [post(1, { content: words })];
    expect((await addNewPosts(NOW)).added).toBe(1);
  });

  it("waits a few minutes, and skips chat, plain pictures, codes that are not one, bots and older posts", async () => {
    channel = [
      post(1, { timestamp: minutesAgo(4) }),
      post(2, { content: "Code?", attachments: [] }),
      post(3, { attachments: [IMAGE], author: by(STRANGER) }),
      post(4, { content: "ECA1:hello", attachments: [IMAGE] }),
      post(5, { author: { ...by("1"), bot: true } }),
      post(6, { timestamp: minutesAgo(181) }),
    ];
    expect(await addNewPosts(NOW)).toEqual({ added: 0, failed: 0 });
    expect(replies).toEqual([]);
  });

  it("is marked, with nothing added or said, when the site has its look already", async () => {
    byCode = { [CODE]: LOOK };
    channel = [post(1)];
    expect(await addNewPosts(NOW)).toEqual({ added: 0, failed: 0 });
    expect(imported).toEqual([]);
    expect(replies).toEqual([]);
    expect(marks(1)).toEqual(["🌐"]);
  });

  it("is added once when Discord refuses the reaction, and marked by a later run", async () => {
    canReact = false;
    channel = [post(1)];
    expect(await addNewPosts(NOW)).toEqual({ added: 1, failed: 1 });
    canReact = true;
    expect(await addNewPosts(NOW)).toEqual({ added: 0, failed: 0 });
    expect(imported).toHaveLength(1);
    expect(replies).toHaveLength(1);
    expect(marks(1)).toEqual(["🌐"]);
  });

  it("is still added when another one breaks, and a run never adds many", async () => {
    fileBreaks = true;
    channel = [post(0, { attachments: [{ ...FILE, url: "https://cdn.discordapp.com/attachments/1/2/broken.txt" }] }), ...Array.from({ length: 12 }, (_, i) => post(i + 1))];
    expect(await addNewPosts(NOW)).toEqual({ added: 5, failed: 1 });
  });

  it("waits for the bot to be set up, and says a refused channel failed", async () => {
    configured = false;
    channel = [post(1)];
    expect(await addNewPosts(NOW)).toEqual({ added: 0, failed: 0 });
    configured = true;
    channel = null;
    expect(await addNewPosts(NOW)).toEqual({ added: 0, failed: 1 });
  });
});

describe("the card's buttons", () => {
  const added = async () => {
    channel = [post(1)];
    await addNewPosts(NOW);
    return looks[id(1)].id;
  };

  it("take the look off for its player or a moderator, and it stays off", async () => {
    for (const [who, permissions] of [[PLAYER, "0"], [STRANGER, MODERATOR]]) {
      looks = {};
      const look = await added();
      const { type, data } = await cardButton(press(`card:remove:${id(1)}:${look}`, who, permissions));
      expect(type).toBe(7);
      expect(data.allowed_mentions).toEqual({ parse: [] });
      expect(data.content).toMatch(/removed/i);
      expect(buttons(data.components).map((b) => b.custom_id)).toEqual([`card:add:${id(1)}`]);
      expect(looks).toEqual({});
      expect(marks(1)).toEqual(["🚫"]);
      expect(await addNewPosts(NOW)).toEqual({ added: 0, failed: 0 });
    }
  });

  it("refuse anyone else, privately, whichever they press", async () => {
    const look = await added();
    for (const button of [`card:remove:${id(1)}:${look}`, `card:add:${id(1)}`]) {
      const { type, data } = await cardButton(press(button, STRANGER));
      expect(type).toBe(4);
      expect(data.flags).toBe(64);
      expect(data.content).toMatch(/only the player who posted/i);
    }
    expect(looks[id(1)].id).toBe(look);
    expect(marks(1)).toEqual(["🌐"]);
  });

  it("put it back", async () => {
    await cardButton(press(`card:remove:${id(1)}:${await added()}`));
    const { type, data } = await cardButton(press(`card:add:${id(1)}`));
    expect(type).toBe(7);
    expect(buttons(data.components).at(-1)!.custom_id).toBe(`card:remove:${id(1)}:${looks[id(1)].id}`);
    expect(marks(1)).toEqual(["🌐"]);
  });

  it("still take the look off once its post is deleted, but cannot put it back", async () => {
    const look = await added();
    channel = [];
    expect((await cardButton(press(`card:remove:${id(1)}:${look}`))).type).toBe(7);
    expect(looks).toEqual({});
    expect((await cardButton(press(`card:add:${id(1)}`))).data.content).toMatch(/gone/i);
  });

  it("say a button from an older card is gone", async () => {
    for (const old of [`card:copy:${id(1)}`, "card:else:1"]) {
      const { type, data } = await cardButton(press(old));
      expect(type).toBe(4);
      expect(data.flags).toBe(64);
    }
    expect(removals).toEqual([]);
  });
});
