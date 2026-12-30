import "server-only";
import { adminConfigured, discordIdOfLook, roleLeaving, roleLeft, swapRoleHolder } from "@/lib/data/admin";
import { bot, botConfigured, setRole } from "@/lib/discord-bot";

// The community server's one earned role, Look of the Week: the player behind this week's
// winner, one person at a time. It needs its role id set, the server's id and the bot's
// token; with any missing, nothing is handed out.

const guild = () => process.env.DISCORD_GUILD_ID ?? "";
const weekRole = () => process.env.DISCORD_WEEK_ROLE_ID ?? "";

const ready = (role: string) => Boolean(role && guild() && botConfigured() && adminConfigured());

/**
 * The weekly role as Discord shows it in an embed, by name and colour, where it pings no one.
 * Null when the site hands no role out, so nothing promises one.
 */
export const weekRoleMention = () => (ready(weekRole()) ? `<@&${weekRole()}>` : null);

/**
 * Moves the Look of the Week role to the winner's player, or takes it back in a quiet week.
 * A player Discord failed to take it from stays on the list, and is asked for again next week.
 */
export async function crownLookOfTheWeek(look: string | null) {
  if (!ready(weekRole())) return;
  const winner = look ? await discordIdOfLook(look) : null;
  await swapRoleHolder("look_of_the_week", winner);
  for (const member of await roleLeaving("look_of_the_week")) {
    const gone = await setRole(guild(), member, weekRole(), false, "Another look is the Look of the Week").catch((e) => {
      // Out of reach is not taken back: the winner still gets the role, and this waits a week.
      console.error("Taking the Look of the Week role back failed:", e);
      return false;
    });
    if (gone) await roleLeft("look_of_the_week", member);
  }
  if (winner) await setRole(guild(), winner, weekRole(), true, "Made the Eclipse Look of the Week");
}

const MANAGE_ROLES = BigInt(1 << 28);
const ADMINISTRATOR = BigInt(1 << 3);
interface Role { id: string; position: number; permissions: string; tags?: { bot_id?: string } }

/**
 * Why the bot could not hand out the weekly role, or null when it could, or when Discord gave
 * no answer to go by. A bot may only hand out roles below its own, and only with Manage Roles.
 * This only reads, for the daily check (src/lib/discord-check.ts).
 */
export async function weekRoleProblem(app: string): Promise<string | null> {
  if (!weekRole() || !guild() || !botConfigured()) return null;
  const res = await bot(`/guilds/${guild()}/roles`).catch(() => null);
  const roles = res?.ok ? ((await res.json().catch(() => null)) as Role[] | null) : null;
  if (!Array.isArray(roles)) return null;
  const role = roles.find((r) => r.id === weekRole());
  if (!role) return "is gone";
  const own = roles.find((r) => r.tags?.bot_id === app);
  const may = own && (BigInt(own.permissions) & (MANAGE_ROLES | ADMINISTRATOR)) !== BigInt(0) && own.position > role.position;
  return may ? null : "the bot cannot hand it out: it needs Manage Roles and a role above this one";
}
