import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

let problems: { path: string; problem: string }[] = [];
vi.mock("@/lib/site-check", () => ({ checkSite: async () => problems }));
let discord: { path: string; problem: string }[] | "throws" = [];
vi.mock("@/lib/discord-check", () => ({
  checkDiscord: async () => {
    if (discord === "throws") throw new Error("unexpected");
    return discord;
  },
}));
const posted: unknown[][] = [];
vi.mock("@/lib/discord", async (load) => ({
  ...(await load<typeof import("@/lib/discord")>()),
  postWebhook: async (_hook: string, embeds: unknown[]) => {
    posted.push(embeds);
    return true;
  },
}));

const { GET } = await import("./route");

const call = (auth = "Bearer cron-secret") =>
  GET(new Request("https://eclipse.test/api/cron/site-check", { headers: { authorization: auth } }));

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "cron-secret");
  vi.stubEnv("DISCORD_MOD_WEBHOOK_URL", "https://discord.test/hook");
  problems = [];
  discord = [];
  posted.length = 0;
});
afterEach(() => vi.unstubAllEnvs());

describe("the daily site check's schedule", () => {
  it("answers only the scheduler, which sends the cron secret", async () => {
    expect((await call("Bearer wrong")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer ")).status).toBe(401);
  });

  it("stays quiet in Discord when the site is healthy", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ problems: [] });
    expect(posted).toEqual([]);
  });

  it("tells the moderators' channel what broke, and fails so the scheduler shows it", async () => {
    problems = [{ path: "/dressing-room", problem: "answered 500" }];
    const res = await call();
    expect(res.status).toBe(500);
    expect(posted).toHaveLength(1);
    expect(JSON.stringify(posted[0])).toContain("/dressing-room");
    expect(JSON.stringify(posted[0])).toContain("answered 500");
  });

  it("tells what broke in Discord beside what broke on the site, and one check failing hides nothing", async () => {
    problems = [{ path: "/dressing-room", problem: "answered 500" }];
    discord = [{ path: "Discord: new-look posts", problem: "its webhook is gone" }];
    await call();
    expect(JSON.stringify(posted[0])).toContain("2 problems");
    expect(JSON.stringify(posted[0])).toContain("webhook is gone");
    vi.spyOn(console, "error").mockImplementation(() => {});
    discord = "throws";
    await call();
    expect(JSON.stringify(posted[1])).toContain("answered 500");
  });

  it("still answers when no channel is set up", async () => {
    vi.stubEnv("DISCORD_MOD_WEBHOOK_URL", "");
    problems = [{ path: "/", problem: "did not answer" }];
    expect((await call()).status).toBe(500);
    expect(posted).toEqual([]);
  });
});
