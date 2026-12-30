import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShowcaseMessage } from "@/lib/showcase-post";
import type { Interaction } from "./reply";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

// The admin key, the bot and the image work are stubbed: what is proved here is who may
// add a post, what gets written, and that a failed or repeated add leaves nothing behind.
let configured = true;
let alreadyLook: string | null = null;
/** A look with this code that somebody published before. */
let published: string | null = null;
/** What import_discord_look hands back for a race, instead of the new id. */
let racedTo: string | null = null;
const stored: string[] = [];
const removed: string[] = [];
const imported: { id: string; gallery: string[]; discordId: string; title: string }[] = [];
vi.mock("@/lib/data/admin", () => ({
  adminConfigured: () => configured,
  lookOfMessage: async () => alreadyLook,
  publicLookWithCode: async () => published,
  storeScreenshot: async (path: string) => void stored.push(path),
  removeScreenshots: async (paths: string[]) => void removed.push(...paths),
  importDiscordLook: async (id: string, look: { discordId: string; title: string }, gallery: string[]) => {
    imported.push({ id, gallery, discordId: look.discordId, title: look.title });
    return racedTo ?? id;
  },
}));

let history: ShowcaseMessage[] = [];
let later: ShowcaseMessage[] = [];
let readable = true;
let canReact = true;
const reactions: string[] = [];
const downloaded: string[] = [];
// Eclipse 2.0.0's Share: the code and its picture, too long for a message.
const V2 = `ECA1:c2xvdCAxNSA0MjAK~P1:${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3000)]).toString("base64")}`;
vi.mock("@/lib/discord-bot", () => ({
  botConfigured: () => configured,
  messagesBefore: async () => history,
  messagesAfter: async () => later,
  react: async (_: string, message: string, emoji: string) => {
    if (!canReact) throw new Error("no answer");
    reactions.push(`${emoji} ${message}`);
    return true;
  },
  download: async (url: string) => (downloaded.push(url), url.endsWith("message.txt") ? Buffer.from(V2) : readable ? Buffer.from("png") : null),
}));
vi.mock("@/lib/data/compress", () => ({
  compressScreenshot: async () => ({ full: Buffer.from("full"), thumb: Buffer.from("thumb"), small: Buffer.from("small") }),
}));
const announced: string[] = [];
vi.mock("@/lib/look-feed", () => ({ announceLook: async (post: { id: string }) => void announced.push(post.id) }));
let hasAccount = true;
let claimBreaks = false;
let reads = 0;
vi.mock("@/lib/data", () => ({
  repository: {
    getOutfit: async (id: string) => {
      // The first read is for the announcement, the second for who the look belongs to.
      if (++reads > 1 && claimBreaks) throw new Error("no answer");
      return { id, sharedOnDiscord: !hasAccount };
    },
  },
}));

const { addToWardrobe } = await import("./add-to-wardrobe");
const { SHOWCASE_CHANNEL } = await import("@/lib/showcase-post");
const { siteUrl } = await import("@/lib/site");

const PLAYER = "354266414397390858";
const STRANGER = "708022303841058907";
const POST = "1400000000000000009";
const IMAGE = { url: "https://cdn.discordapp.com/attachments/1/2/shot.png", content_type: "image/png" };
// A real code: Simple Spear in the main hand.
const CODE = "ECA1:c2xvdCAxNSA0MjAK";

const post = (over: Partial<ShowcaseMessage> = {}): ShowcaseMessage => ({
  id: POST,
  channel_id: SHOWCASE_CHANNEL,
  timestamp: "2026-11-10T12:00:00.000Z",
  content: `Frost knight ${CODE}`,
  author: { id: PLAYER, username: "shadow", global_name: "Shadow" },
  attachments: [IMAGE, IMAGE],
  ...over,
});

const click = (message: ShowcaseMessage, asker = PLAYER, permissions = "0", channel = SHOWCASE_CHANNEL): Interaction => ({
  type: 2,
  application_id: "app-1",
  token: "tok-1",
  channel_id: channel,
  member: { user: { id: asker }, permissions },
  data: { name: "Add to Community Gallery", type: 3, target_id: message.id, resolved: { messages: { [message.id]: message } } },
});

beforeEach(() => {
  configured = true;
  hasAccount = true;
  claimBreaks = false;
  reads = 0;
  canReact = true;
  alreadyLook = published = null;
  racedTo = null;
  history = [];
  later = [];
  readable = true;
  for (const list of [stored, removed, imported, announced, downloaded, reactions]) list.length = 0;
});

describe("Add to Community Gallery", () => {
  it("adds the post, its screenshots and caption, credits its player and announces it", async () => {
    const reply = await addToWardrobe(click(post()));
    expect(imported).toHaveLength(1);
    const [look] = imported;
    expect(look).toMatchObject({ discordId: PLAYER, title: "Frost knight" });
    expect(look.gallery).toHaveLength(2);
    expect(look.gallery.every((p) => p.startsWith(`discord/${look.id}/`) && p.endsWith(".avif"))).toBe(true);
    // Each screenshot's smaller copies go up before it, as the site uploads.
    expect(stored).toHaveLength(6);
    expect(stored[0]).toMatch(/-thumb\.avif$/);
    expect(stored[1]).toMatch(/-small\.avif$/);
    expect(stored[2]).toBe(look.gallery[0]);
    expect(announced).toEqual([look.id]);
    expect(reply.flags).toBe(64);
    expect(reply.content).toContain(`${siteUrl}/community-gallery/${look.id}`);
  });

  it("adds a code that Discord sent as a text file, with the picture inside it", async () => {
    const file = { url: "https://cdn.discordapp.com/attachments/1/2/message.txt", content_type: "text/plain; charset=utf-8", size: V2.length };
    const reply = await addToWardrobe(click(post({ content: "", attachments: [file] })));
    expect(imported).toHaveLength(1);
    expect(imported[0].gallery).toHaveLength(1);
    expect(downloaded.at(-1)).toMatch(/^data:image\/jpeg;base64,/);
    expect(reply.content).toContain(`/community-gallery/${imported[0].id}`);
  });

  it("opens nothing for someone who may not add the post", async () => {
    const file = { url: "https://cdn.discordapp.com/attachments/1/2/message.txt", content_type: "text/plain" };
    await addToWardrobe(click(post({ content: "", attachments: [file] }), STRANGER));
    expect(downloaded).toEqual([]);
  });

  it("invites a player with no account to sign in for the look, and nobody else", async () => {
    hasAccount = false;
    const mine = await addToWardrobe(click(post()));
    expect(mine.content).toContain(`/community-gallery/${imported[0].id}`);
    expect(JSON.stringify(mine.components)).toContain("/auth/login?provider=discord");
    expect((await addToWardrobe(click(post(), STRANGER, String(1 << 13)))).components).toBeUndefined();
    hasAccount = true;
    expect((await addToWardrobe(click(post()))).components).toBeUndefined();
  });

  it("still says the look was added when it cannot tell whose it is", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    claimBreaks = true;
    expect((await addToWardrobe(click(post()))).content).toContain(`/community-gallery/${imported[0].id}`);
  });

  it("lets a moderator add someone else's post", async () => {
    await addToWardrobe(click(post(), STRANGER, String(1 << 13)));
    expect(imported).toHaveLength(1);
  });

  it("refuses anyone else, and posts outside the showcase", async () => {
    const stranger = await addToWardrobe(click(post(), STRANGER));
    expect(stranger.content).toMatch(/only the player who posted/i);
    const elsewhere = await addToWardrobe(click(post(), PLAYER, "0", "1999999999999999999"));
    expect(elsewhere.content).toMatch(/only posts in/i);
    expect(imported).toEqual([]);
  });

  it("links the look a post already became, writing nothing", async () => {
    alreadyLook = "11111111-1111-4111-8111-111111111111";
    const reply = await addToWardrobe(click(post()));
    expect(reply.content).toContain(`/community-gallery/${alreadyLook}`);
    expect(stored).toEqual([]);
  });

  it("links a look published before with the same code, storing nothing", async () => {
    published = "11111111-1111-4111-8111-111111111111";
    expect((await addToWardrobe(click(post()))).content).toContain(`/community-gallery/${published}`);
    expect(stored).toEqual([]);
  });

  it("marks the post as on the site, and answers the same when Discord refuses that", async () => {
    await addToWardrobe(click(post()));
    expect(reactions).toEqual([`🌐 ${POST}`]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    canReact = false;
    expect((await addToWardrobe(click(post()))).content).toContain("/community-gallery/");
  });

  it("finds the player's picture the code was asked for", async () => {
    const picture = post({ id: "1400000000000000001", content: "Frost knight", timestamp: "2026-11-10T11:50:00.000Z" });
    history = [picture];
    await addToWardrobe(click(post({ content: CODE, attachments: [] })));
    expect(imported[0].title).toBe("Frost knight");
  });

  it("adds the picture that was right-clicked when its code is in the player's next post, with those screenshots", async () => {
    const picture = post({ content: "Frost knight" });
    later = [post({ id: "1400000000000000010", content: CODE, attachments: [], timestamp: "2026-11-10T12:01:00.000Z" })];
    await addToWardrobe(click(picture));
    expect(imported).toHaveLength(1);
    expect(imported[0].title).toBe("Frost knight");
    expect(imported[0].gallery).toHaveLength(2);
    // A code sent as a text file has a picture of its own, but the one clicked is the one meant.
    imported.length = downloaded.length = 0;
    const file = { url: "https://cdn.discordapp.com/attachments/1/2/message.txt", content_type: "text/plain; charset=utf-8" };
    later = [post({ id: "1400000000000000011", content: "", attachments: [file], timestamp: "2026-11-10T12:01:00.000Z" })];
    await addToWardrobe(click(picture));
    expect(imported[0].gallery).toHaveLength(2);
    expect(downloaded.some((url) => url.startsWith("data:"))).toBe(false);
  });

  it("never takes someone else's code for a picture", async () => {
    later = [post({ id: "1400000000000000010", content: CODE, attachments: [], author: { id: STRANGER, username: "x", global_name: null }, timestamp: "2026-11-10T12:01:00.000Z" })];
    expect((await addToWardrobe(click(post({ content: "Frost knight" })))).content).toMatch(/no Eclipse code/i);
    expect(imported).toEqual([]);
  });

  it("says why in the asker's language", async () => {
    const reply = await addToWardrobe({ ...click(post({ content: CODE, attachments: [] })), locale: "ru" });
    expect(reply.content).toContain("нет скриншота");
    expect(reply.content).not.toMatch(/[a-z]{4,}/i);
  });

  it("finds the picture the player sent just after the code", async () => {
    later = [post({ id: "1400000000000000010", content: "Frost knight", timestamp: "2026-11-10T12:01:00.000Z" })];
    await addToWardrobe(click(post({ content: CODE, attachments: [] })));
    expect(imported[0].title).toBe("Frost knight");
  });

  it("says why when the post has no code or no picture", async () => {
    expect((await addToWardrobe(click(post({ content: "nice" })))).content).toMatch(/no eclipse code/i);
    expect((await addToWardrobe(click(post({ attachments: [] })))).content).toMatch(/no screenshot/i);
    expect(imported).toEqual([]);
  });

  it("takes its screenshots back when one cannot be read, or another click added it first", async () => {
    readable = false;
    await addToWardrobe(click(post()));
    expect(imported).toEqual([]);

    readable = true;
    racedTo = "22222222-2222-4222-8222-222222222222";
    const reply = await addToWardrobe(click(post()));
    expect(removed.sort()).toEqual([...stored].sort());
    expect(reply.content).toContain(`/community-gallery/${racedTo}`);
    expect(announced).toEqual([]);
  });

  it("says it is not switched on without the keys it needs", async () => {
    configured = false;
    expect((await addToWardrobe(click(post()))).content).toMatch(/not switched on/i);
  });
});
