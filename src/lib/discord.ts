// What the site sends to the community Discord. Every message turns mentions off, so a
// look's title or a name can never ping @everyone or anyone else.

/** Discord reads embed text as markdown. A name or title is shown as typed. */
export const plain = (text: string) => text.replace(/([\\*_~`|>[\]()#-])/g, "\\$1");

/** The site's amber, as Discord wants it: one number. */
export const AMBER = 0xf2a93b;

export const NO_MENTIONS = { parse: [] as string[] };

/**
 * Discord shows a code block with a copy button; past this, the site is the place to copy it.
 * Looks made with Eclipse 2.0.0 run a little over a thousand letters. A plain message holds
 * 2,000 in all, and the bot's answer to "Ask for the code" has its own words beside the code.
 */
const MAX_CODE = 1500;

/**
 * A look's code as a block Discord gives a copy button. Null when it is too long to
 * show, or holds a backtick that could close the block and turn the rest into markdown.
 */
export function codeBlock(code: string): string | null {
  return code.length <= MAX_CODE && !code.includes("`") ? `\`\`\`\n${code}\n\`\`\`` : null;
}

export interface Embed {
  author?: { name: string };
  title?: string;
  url?: string;
  description?: string;
  color?: number;
  image?: { url: string };
  thumbnail?: { url: string };
  footer?: { text: string };
  fields?: { name: string; value: string; inline?: boolean }[];
}

/** A button that opens a page: the only kind a channel webhook may send. */
export interface LinkButton { label: string; url: string }

/** The wait before trying again when Discord is down or out of reach. Tests shorten it. */
export const pace = { retryMs: 1000 };

/** How long one request to Discord may take before it counts as failed. */
export const DISCORD_TIMEOUT_MS = 15_000;

/**
 * How long to wait before asking Discord again, or null when asking again would not help. A
 * 429 (too fast) says how long itself; an outage (5xx), or no answer at all (null), says nothing.
 */
export async function retryAfter(res: Response | null, attempt: number): Promise<number | null> {
  if (res?.status === 429) {
    const body = (await res.json().catch(() => ({}))) as { retry_after?: number };
    return Math.ceil((body.retry_after ?? 1) * 1000);
  }
  return !res || res.status >= 500 ? pace.retryMs * attempt : null;
}

/** Discord drops a channel webhook's buttons unless the address asks for them. */
function withComponents(hook: string): string {
  const url = new URL(hook);
  url.searchParams.set("with_components", "true");
  return url.href;
}

/**
 * Posts to a channel webhook. It is tried once more when Discord says it is sending too fast,
 * is down or cannot be reached. A post that only gets one chance can ask for more tries, and
 * for longer waits than the few seconds after which one is dropped. False, and a log line,
 * when it did not go out.
 */
export async function postWebhook(
  hook: string, embeds: Embed[],
  { tries = 2, maxWaitMs = 5000, buttons = [] }: { tries?: number; maxWaitMs?: number; buttons?: LinkButton[] } = {},
): Promise<boolean> {
  const address = buttons.length ? withComponents(hook) : hook;
  const components = buttons.map((b) => ({ type: 2, style: 5, ...b }));
  const body = JSON.stringify({
    allowed_mentions: NO_MENTIONS, embeds, ...(buttons.length ? { components: [{ type: 1, components }] } : {}),
  });
  for (let attempt = 1; ; attempt++) {
    // Never logged as it is: an error about the address could carry the webhook's secret.
    const res = await fetch(address, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS),
    }).catch(() => null);
    if (res?.ok) return true;
    const waitMs = attempt < tries ? await retryAfter(res, attempt) : null;
    if (waitMs === null || waitMs > maxWaitMs) {
      console.error("Discord refused a webhook post:", res?.status ?? "no answer", (await res?.text().catch(() => "")) ?? "");
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}
