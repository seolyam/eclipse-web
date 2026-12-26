import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShowcaseMessage } from "./showcase-post";

vi.mock("server-only", () => ({}));
/** What each file's address holds; null cannot be fetched. */
let files: Record<string, Buffer | null> = {};
const opened: string[] = [];
vi.mock("@/lib/discord-bot", () => ({ download: async (url: string) => (opened.push(url), files[url] ?? null) }));
const { mayHoldPaste, withPaste, withPastesOf } = await import("./pasted-code");
const { codeIn, showcaseLook } = await import("./showcase-post");

const PLAYER = { id: "354266414397390858", username: "shadow", global_name: "Shadow" };
const OTHER = { id: "708022303841058907", username: "kira", global_name: null };
// A real code: Simple Spear in the main hand. The picture is the start of a JPEG, made long.
const CODE = "ECA1:c2xvdCAxNSA0MjAK";
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(45_000, 7)]);
const V2 = `${CODE}~P1:${JPEG.toString("base64")}`;
const FILE = { url: "https://cdn.discordapp.com/attachments/1/2/message.txt", content_type: "text/plain; charset=utf-8", size: V2.length };
const IMAGE = { url: "https://cdn.discordapp.com/attachments/1/2/shot.png", content_type: "image/png" };

const message = (over: Partial<ShowcaseMessage>): ShowcaseMessage => ({
  id: "1400000000000000009", timestamp: "2026-12-27T12:00:00.000Z", content: "", author: PLAYER, attachments: [FILE], ...over,
});
const lookFrom = (m: ShowcaseMessage, history: ShowcaseMessage[] = []) => {
  const made = showcaseLook(m, new Map([...history, m].map((x) => [x.id, x])), history);
  if (!made.ok) throw new Error(made.reason);
  return made.look;
};

beforeEach(() => {
  files = { [FILE.url]: Buffer.from(V2) };
  opened.length = 0;
});

describe("a code Discord sent as a text file", () => {
  it("is read into the message, with the picture it carries", async () => {
    const read = await withPaste(message({ content: "Frost knight" }));
    expect(codeIn(read.content)).toBe(CODE);
    expect(Buffer.from(read.carried!.split(",")[1], "base64").equals(JPEG)).toBe(true);
    expect(read.carried).toMatch(/^data:image\/jpeg;base64,/);
    const look = lookFrom(read);
    expect(look).toMatchObject({ code: CODE, title: "Frost knight", description: null, pictures: [read.carried] });
  });

  it("is found among words, and without a picture", async () => {
    files[FILE.url] = Buffer.from(`my look: ${CODE}\nenjoy`);
    const read = await withPaste(message({}));
    expect(codeIn(read.content)).toBe(CODE);
    expect(read.carried).toBeUndefined();
  });

  it("leaves the message alone when its file holds no code, is gone, or is too large", async () => {
    files[FILE.url] = Buffer.from("my raid notes");
    const notes = message({});
    expect(await withPaste(notes)).toBe(notes);
    files[FILE.url] = null;
    expect(await withPaste(notes)).toBe(notes);
    opened.length = 0;
    const huge = message({ attachments: [{ ...FILE, size: 2 * 1024 * 1024 }] });
    expect(mayHoldPaste(huge)).toBe(false);
    expect(await withPaste(huge)).toBe(huge);
    expect(opened).toEqual([]);
  });

  it("opens no file when the message shows its code, and never anyone else's", async () => {
    const shown = message({ content: CODE });
    expect(await withPaste(shown)).toBe(shown);
    await withPastesOf(PLAYER.id, [message({ author: OTHER }), message({ attachments: [IMAGE] })]);
    expect(opened).toEqual([]);
  });
});

describe("the picture of a look whose code carries one", () => {
  const shot = message({ id: "1400000000000000001", attachments: [IMAGE], timestamp: "2026-12-27T11:50:00.000Z" });

  it("is the player's own screenshots when they came with the code", async () => {
    expect(lookFrom(await withPaste(message({ attachments: [FILE, IMAGE] }))).pictures).toEqual([IMAGE.url]);
  });

  it("is the picture the code answers", async () => {
    const reply = await withPaste(message({ message_reference: { message_id: shot.id } }));
    expect(lookFrom(reply, [shot]).pictures).toEqual([IMAGE.url]);
  });

  it("is the carried one rather than a post that is only near it", async () => {
    const read = await withPaste(message({}));
    const look = lookFrom(read, [shot]);
    expect(look.pictures).toEqual([read.carried]);
    expect(look.createdAt).toBe("2026-12-27T12:00:00.000Z");
  });
});
