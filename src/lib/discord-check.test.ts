import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import commands from "./discord-commands.json";

vi.mock("server-only", () => ({}));
const { checkDiscord } = await import("./discord-check");

const APP = "1400000000000000001";
const WEEK = "1400000000000000002";
const roles = (own: object = {}, week: object = {}) => [
  { id: "1", position: 5, permissions: String(1 << 28), tags: { bot_id: APP }, ...own },
  { id: WEEK, position: 3, permissions: "0", ...week },
];
let answers: Record<string, () => Response> = {};
const methods: string[] = [];

beforeEach(() => {
  vi.stubEnv("DISCORD_FEED_WEBHOOK_URL", "https://discord.test/feed-secret");
  vi.stubEnv("DISCORD_WEBHOOK_URL", "https://discord.test/week-secret");
  vi.stubEnv("DISCORD_MOD_WEBHOOK_URL", "https://discord.test/mod-secret");
  vi.stubEnv("DISCORD_BOT_TOKEN", "bot-token");
  vi.stubEnv("DISCORD_GUILD_ID", "1400000000000000003");
  vi.stubEnv("DISCORD_WEEK_ROLE_ID", WEEK);
  methods.length = 0;
  answers = {
    "/applications/@me": () => Response.json({ id: APP }),
    // Discord sends back more than it was given.
    "/commands": () => Response.json(commands.map((c) => ({ ...c, id: "9", version: "1" }))),
    "/roles": () => Response.json(roles()),
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    methods.push(init.method ?? "GET");
    const key = Object.keys(answers).find((k) => url.endsWith(k));
    return key ? answers[key]() : Response.json({});
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the daily look at Discord", () => {
  it("finds nothing when all is well, and changes nothing", async () => {
    expect(await checkDiscord()).toEqual([]);
    expect(new Set(methods)).toEqual(new Set(["GET"]));
  });

  it("names a webhook that is gone by what it posts, never by its address", async () => {
    answers["/week-secret"] = () => new Response("{}", { status: 404 });
    const found = await checkDiscord();
    expect(found).toEqual([{ path: "Discord: Look of the Week post", problem: "its webhook is gone" }]);
    expect(JSON.stringify(found)).not.toContain("secret");
  });

  it("says when the bot's token stopped working", async () => {
    answers["/applications/@me"] = () => new Response("{}", { status: 401 });
    expect(await checkDiscord()).toEqual([{ path: "Discord: bot", problem: "its token no longer works" }]);
  });

  it("names a command Discord does not have, or has with other options", async () => {
    answers["/commands"] = () => Response.json(commands.filter((c) => c.name !== "item").map((c) => (c.name === "look" ? { ...c, options: [] } : c)));
    const [{ problem }] = await checkDiscord();
    expect(problem).toMatch(/^look, item not registered/);
  });

  it("says when the weekly role cannot be handed out", async () => {
    for (const broken of [roles({ position: 2 }), roles({ permissions: "0" })]) {
      answers["/roles"] = () => Response.json(broken);
      expect((await checkDiscord())[0].problem).toMatch(/cannot hand it out/);
    }
    answers["/roles"] = () => Response.json(roles().slice(0, 1));
    expect((await checkDiscord())[0].problem).toBe("is gone");
  });

  it("does not take Discord being down for a problem of ours", async () => {
    vi.stubGlobal("fetch", async () => new Response("bad gateway", { status: 502 }));
    expect(await checkDiscord()).toEqual([]);
    vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed"); });
    expect(await checkDiscord()).toEqual([]);
  });

  it("asks nothing with nothing set up", async () => {
    vi.unstubAllEnvs();
    for (const key of ["DISCORD_FEED_WEBHOOK_URL", "DISCORD_WEBHOOK_URL", "DISCORD_MOD_WEBHOOK_URL", "DISCORD_BOT_TOKEN"]) vi.stubEnv(key, "");
    expect(await checkDiscord()).toEqual([]);
    expect(methods).toEqual([]);
  });
});
