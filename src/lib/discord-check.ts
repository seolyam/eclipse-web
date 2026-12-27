import "server-only";
import { bot, botConfigured } from "@/lib/discord-bot";
import { DISCORD_TIMEOUT_MS } from "@/lib/discord";
import COMMANDS from "@/lib/discord-commands.json";
import { weekRoleProblem } from "@/lib/discord-roles";
import type { Problem } from "@/lib/site-check";

// The Discord half of the daily check: what the site needs there and would lose without
// anyone noticing. It only reads, and only a clear "no" counts: Discord being slow or down for
// a moment is not a problem of ours to report.

/** Each channel webhook, by what stops when it is gone. The address is a secret, so it is never named. */
const HOOKS = [
  ["DISCORD_FEED_WEBHOOK_URL", "new-look posts"],
  ["DISCORD_WEBHOOK_URL", "Look of the Week post"],
  ["DISCORD_MOD_WEBHOOK_URL", "moderators' alerts"],
] as const;

const GONE = [401, 403, 404];

interface Command { type?: number; name: string; options?: { name: string }[] }

/** A command as players meet it: its kind, its name and its options' names. */
const signature = (c: Command) => `${c.type ?? 1} ${c.name} ${(c.options ?? []).map((o) => o.name).join(" ")}`;

async function hooks(): Promise<Problem[]> {
  const found = await Promise.all(HOOKS.map(async ([key, what]) => {
    const hook = process.env[key];
    if (!hook) return null;
    const res = await fetch(hook, { signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS) }).catch(() => null);
    return res && GONE.includes(res.status) ? { path: `Discord: ${what}`, problem: "its webhook is gone" } : null;
  }));
  return found.filter((f) => f !== null);
}

/** What the bot asks as itself, or null when Discord gave no answer to go by. */
async function read<T>(path: string): Promise<T | null> {
  const res = await bot(path).catch(() => null);
  return res?.ok ? ((await res.json().catch(() => null)) as T | null) : null;
}

async function commands(app: string): Promise<Problem[]> {
  const live = await read<Command[]>(`/applications/${app}/commands`);
  if (!Array.isArray(live)) return [];
  const has = new Set(live.map(signature));
  const stale = (COMMANDS as Command[]).filter((c) => !has.has(signature(c))).map((c) => c.name);
  return stale.length
    ? [{ path: "Discord: commands", problem: `${stale.join(", ")} not registered as the site has it. Run tools/register-discord-commands.mjs` }]
    : [];
}

async function weekRole(app: string): Promise<Problem[]> {
  const problem = await weekRoleProblem(app);
  return problem ? [{ path: "Discord: Look of the Week role", problem }] : [];
}

async function asBot(): Promise<Problem[]> {
  if (!botConfigured()) return [];
  const res = await bot("/applications/@me").catch(() => null);
  if (res?.status === 401) return [{ path: "Discord: bot", problem: "its token no longer works" }];
  const { id } = (res?.ok ? await res.json().catch(() => ({})) : {}) as { id?: string };
  return id ? (await Promise.all([commands(id), weekRole(id)])).flat() : [];
}

export const checkDiscord = async (): Promise<Problem[]> => (await Promise.all([hooks(), asBot()])).flat();
