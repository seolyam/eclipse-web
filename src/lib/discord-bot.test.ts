import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";

vi.mock("server-only", () => ({}));
const { download, replyTo } = await import("./discord-bot");
const { compressScreenshot } = await import("./data/compress");

describe("a reply under a post", () => {
  const sent = async (options?: { quiet?: boolean }) => {
    let body = "";
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      body = String(init.body);
      return Response.json({});
    });
    expect(await replyTo("1400000000000000001", "1400000000000000002", { content: "hi", components: [] }, options)).toBe(true);
    vi.unstubAllGlobals();
    return JSON.parse(body);
  };

  it("tells the post's player, or when quiet nobody, and then only once", async () => {
    expect((await sent()).allowed_mentions).toEqual({ parse: [], replied_user: true });
    const quiet = await sent({ quiet: true });
    expect(quiet.allowed_mentions).toEqual({ parse: [], replied_user: false });
    expect(quiet).toMatchObject({ flags: 4096, enforce_nonce: true });
    // The post's id: two runs at once send one message. Discord takes 25 letters at most.
    expect(quiet.nonce).toBe("1400000000000000002");
  });
});

describe("download", () => {
  it("reads the picture inside a code, as a picture the site can store", async () => {
    // The size the game writes: 640 by 800.
    const jpeg = await sharp({ create: { width: 640, height: 800, channels: 3, background: "#334455" } }).jpeg().toBuffer();
    const body = await download(`data:image/jpeg;base64,${jpeg.toString("base64")}`);
    expect(body?.equals(jpeg)).toBe(true);
    const stored = await compressScreenshot(body!);
    expect((await sharp(stored!.full).metadata()).height).toBe(800);
  });

  it("fetches only from Discord", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    expect(await download("https://example.com/message.txt")).toBeNull();
    expect(await download("http://cdn.discordapp.com/message.txt")).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
