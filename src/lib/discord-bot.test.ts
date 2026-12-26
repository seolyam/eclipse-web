import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";

vi.mock("server-only", () => ({}));
const { download } = await import("./discord-bot");
const { compressScreenshot } = await import("./data/compress");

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
