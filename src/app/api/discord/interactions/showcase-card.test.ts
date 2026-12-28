import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShowcaseMessage } from "@/lib/showcase-post";
import type { Interaction } from "./reply";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

// Discord and the database are stubbed: what is proved here is which posts get a card, that
// none gets two, that nobody is pinged, and what each button does and for whom.
let configured = true;
let byMessage: Record<string, string> = {};
let byCode: Record<string, string> = {};
const imported: { discordId: string; messageId: string }[] = [];
vi.mock("@/lib/data/admin", () => ({
  adminConfigured: () => configured,
  lookOfMessage: async (id: string) => byMessage[id] ?? null,
  publicLookWithCode: async (code: string) => byCode[code] ?? null,
  storeScreenshot: async () => {},
  removeScreenshots: async () => {},
  importDiscordLook: async (id: string, look: { discordId: string; messageId: string }) => (imported.push(look), id),
}));
vi.mock("@/lib/data/compress", () => ({
  compressScreenshot: async () => ({ full: Buffer.from("f"), thumb: Buffer.from("t"), small: Buffer.from("s") }),
}));
vi.mock("@/lib/look-feed", () => ({ announceLook: async () => {} }));
vi.mock("@/lib/data", () => ({ repository: { getOutfit: async (id: string) => ({ id }) } }));

let channel: ShowcaseMessage[] | null = [];
/** Posts Discord refuses a reply under. */
let refuses: string[] = [];
let fileBreaks = false;
const replies: { channel: string; message: string; body: { content: string; components: unknown[] }; options: unknown }[] = [];
const CODE = "ECA1:c2xvdCAxNSA0MjAK";
const V2 = `${CODE}~P1:${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(60_000)]).toString("base64")}`;
vi.mock("@/lib/discord-bot", () => ({
  botConfigured: () => configured,
  latestMessages: async () => channel,
  messageOf: async (_: string, id: string) => channel?.find((m) => m.id === id) ?? null,
  messagesBefore: async () => [],
  messagesAfter: async () => [],
  download: async (url: string) => {
    if (fileBreaks && url.endsWith("broken.txt")) throw new Error("no answer");
    return url.endsWith(".txt") ? Buffer.from(V2) : Buffer.from("png");
  },
  replyTo: async (to: string, message: string, body: { content: string; components: unknown[] }, options: unknown) => {
    if (refuses.includes(message)) return false;
    replies.push({ channel: to, message, body, options });
    return true;
  },
}));

const { cardButton, postCards } = await import("./showcase-card");
const { SHOWCASE_CHANNEL } = await import("@/lib/showcase-post");
const { siteUrl } = await import("@/lib/site");

const NOW = Date.parse("2026-12-28T12:00:00.000Z");
const PLAYER = "354266414397390858";
const STRANGER = "708022303841058907";
const LOOK = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `14000000000000000${String(n).padStart(2, "0")}`;
const minutesAgo = (n: number) => new Date(NOW - n * 60_000).toISOString();
const FILE = { url: "https://cdn.discordapp.com/attachments/1/2/message.txt", content_type: "text/plain; charset=utf-8", size: V2.length };
const IMAGE = { url: "https://cdn.discordapp.com/attachments/1/2/shot.png", content_type: "image/png" };
const post = (n: number, over: Partial<ShowcaseMessage> = {}): ShowcaseMessage => ({
  id: id(n), channel_id: SHOWCASE_CHANNEL, timestamp: minutesAgo(5), content: "",
  author: { id: PLAYER, username: "happy", global_name: "Happy" }, attachments: [IMAGE, FILE], ...over,
});
/** What Discord gives back for a card the bot sent. */
const sentCard = (n: number, over: number): ShowcaseMessage => ({
  ...post(n, { attachments: [], author: { id: "1", username: "eclipse", global_name: null, bot: true } }),
  components: replies.find((r) => r.message === id(over))!.body.components as ShowcaseMessage["components"],
});
type Button = { style: number; label: string; custom_id?: string; url?: string };
const buttons = (components: unknown) => (components as { components: Button[] }[])[0].components;
const press = (custom_id: string, who = PLAYER, permissions = "0", locale = "en-US"): Interaction => ({
  type: 3, application_id: "1", token: "t", guild_id: "2", channel_id: SHOWCASE_CHANNEL, locale, guild_locale: "en-US",
  member: { user: { id: who }, permissions }, message: { id: "1400000000000000099", flags: 0 }, data: { name: "", custom_id },
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  configured = true;
  fileBreaks = false;
  byMessage = {};
  byCode = {};
  channel = [];
  refuses = [];
  replies.length = imported.length = 0;
});

describe("the card under a showcase post", () => {
  it("goes under a new post whose code came as a text file, quietly and without the file's picture", async () => {
    channel = [post(1)];
    expect(await postCards(NOW)).toEqual({ posted: 1, failed: 0 });
    expect(replies[0]).toMatchObject({ channel: SHOWCASE_CHANNEL, message: id(1), options: { quiet: true } });
    expect(buttons(replies[0].body.components).map((b) => b.custom_id)).toEqual([`card:copy:${id(1)}`, `card:add:${id(1)}`]);
    expect(replies[0].body.content).not.toContain("ECA1");
    // Nothing is published by itself.
    expect(imported).toEqual([]);
  });

  it("is sent once, however often the run comes, also after the look was added", async () => {
    channel = [post(1)];
    await postCards(NOW);
    channel = [post(1), sentCard(2, 1)];
    expect(await postCards(NOW)).toEqual({ posted: 0, failed: 0 });
    const added = await cardButton(press(`card:add:${id(1)}`));
    channel = [post(1), { ...sentCard(2, 1), components: added.data.components as ShowcaseMessage["components"] }];
    expect(await postCards(NOW)).toEqual({ posted: 0, failed: 0 });
  });

  it("skips chat, pictures with no code, codes that are not one, bots and older posts", async () => {
    channel = [
      post(1, { content: "Code?", attachments: [] }),
      post(2, { attachments: [IMAGE] }),
      post(3, { content: "ECA1:hello", attachments: [] }),
      post(4, { author: { id: "1", username: "eclipse", global_name: null, bot: true } }),
      post(5, { timestamp: minutesAgo(61) }),
    ];
    expect(await postCards(NOW)).toEqual({ posted: 0, failed: 0 });
    expect(replies).toEqual([]);
  });

  it("opens the look when the Gallery has it, from this post or published on the site", async () => {
    byMessage = { [id(1)]: LOOK };
    channel = [post(1)];
    await postCards(NOW);
    byMessage = {};
    byCode = { [CODE]: LOOK };
    await postCards(NOW);
    for (const { body } of replies) {
      const [copy, open] = buttons(body.components);
      expect(copy.custom_id).toBe(`card:copy:${id(1)}`);
      expect(open).toMatchObject({ style: 5, url: `${siteUrl}/community-gallery/${LOOK}` });
    }
    expect(replies).toHaveLength(2);
  });

  it("still reaches the other posts when one cannot be read or replied to", async () => {
    fileBreaks = true;
    refuses = [id(2)];
    channel = [post(1, { attachments: [{ ...FILE, url: "https://cdn.discordapp.com/attachments/1/2/broken.txt" }] }), post(2), post(3)];
    expect(await postCards(NOW)).toEqual({ posted: 1, failed: 2 });
    expect(replies.map((r) => r.message)).toEqual([id(3)]);
  });

  it("never fills the channel in one run", async () => {
    channel = Array.from({ length: 30 }, (_, i) => post(i));
    expect((await postCards(NOW)).posted).toBe(10);
  });

  it("does nothing when the bot is not set up, and says a refused channel failed", async () => {
    configured = false;
    channel = [post(1)];
    expect(await postCards(NOW)).toEqual({ posted: 0, failed: 0 });
    configured = true;
    channel = null;
    expect(await postCards(NOW)).toEqual({ posted: 0, failed: 1 });
  });
});

describe("a card's buttons", () => {
  it("give anyone the short code, for them alone", async () => {
    channel = [post(1)];
    const { type, data } = await cardButton(press(`card:copy:${id(1)}`, STRANGER));
    expect(type).toBe(4);
    expect(data.flags).toBe(64);
    expect(data.content!.endsWith(`\n\`\`\`\n${CODE}\n\`\`\``)).toBe(true);
    expect((await cardButton(press(`card:copy:${id(1)}`, STRANGER, "0", "ru"))).data.content).toContain("Скопируйте");
  });

  it("add the look for its player or a moderator, credited to the player, and the card then opens it", async () => {
    channel = [post(1)];
    const refused = await cardButton(press(`card:add:${id(1)}`, STRANGER));
    expect(refused.type).toBe(4);
    expect(refused.data.flags).toBe(64);
    expect(refused.data.content).toMatch(/only the player who posted/i);
    expect(imported).toEqual([]);

    for (const [who, permissions] of [[PLAYER, "0"], [STRANGER, String(1 << 13)]]) {
      const { type, data } = await cardButton(press(`card:add:${id(1)}`, who, permissions));
      expect(type).toBe(7);
      expect(data.allowed_mentions).toEqual({ parse: [] });
      const [copy, open] = buttons(data.components);
      expect(copy.custom_id).toBe(`card:copy:${id(1)}`);
      expect(open.url).toMatch(/\/community-gallery\/[0-9a-f-]{36}$/);
      expect(imported.pop()).toMatchObject({ discordId: PLAYER, messageId: id(1) });
    }
  });

  it("say so when the post or its code is gone", async () => {
    for (const messages of [[], [post(1, { attachments: [IMAGE] })]]) {
      channel = messages;
      const { data } = await cardButton(press(`card:copy:${id(1)}`));
      expect(data.content).toMatch(/gone/i);
      expect(data.flags).toBe(64);
    }
    expect((await cardButton(press("card:else:1"))).data.flags).toBe(64);
  });
});
