import "server-only";
import { splitCode } from "@/lib/codec/picture";
import { OUTFIT_TAG } from "@/lib/codec/outfit";
import { download } from "@/lib/discord-bot";
import { codeIn, type ShowcaseAttachment, type ShowcaseMessage } from "@/lib/showcase-post";

// Since Eclipse 2.0.0 the game's Share puts a picture inside the code, which makes it far
// longer than a Discord message may be. Discord then sends the paste as a text file, so
// this reads the code back out of that file.

/** The largest code with its picture is under 400 KB. */
const MAX_FILE = 1024 * 1024;

const isPaste = (a: ShowcaseAttachment) => Boolean(a.content_type?.startsWith("text/plain")) && (a.size ?? 0) <= MAX_FILE;

/** Whether a message shows no code itself but has a text file that may hold one. */
export const mayHoldPaste = (m: ShowcaseMessage) => codeIn(m.content) === null && m.attachments.some(isPaste);

/** The code in a text file, and the picture it carried. Null when the file is not text, is too large, or holds no code. */
export async function readPaste(file: ShowcaseAttachment) {
  if (!isPaste(file)) return null;
  const body = await download(file.url);
  if (!body || body.length > MAX_FILE) return null;
  // A file keeps the paste as the game copied it, so a code in one is never wrapped.
  const pasted = new RegExp(`${OUTFIT_TAG}\\S+`).exec(body.toString("utf8"));
  const { look, picture } = splitCode(pasted?.[0] ?? "");
  return codeIn(look) === null ? null : { look, picture };
}

/**
 * The message with the code from its text file written in, as if it had fitted, and the
 * picture that code carried. A message with its own code, or no such file, is returned as it is.
 */
export async function withPaste(m: ShowcaseMessage): Promise<ShowcaseMessage> {
  if (!mayHoldPaste(m)) return m;
  for (const file of m.attachments) {
    const paste = await readPaste(file);
    if (!paste) continue;
    const { look, picture } = paste;
    return {
      ...m,
      content: [m.content, look].filter(Boolean).join("\n"),
      ...(picture ? { carried: `data:${picture.type};base64,${Buffer.from(picture.bytes).toString("base64")}` } : {}),
    };
  }
  return m;
}

/** A channel's messages, with one player's pasted codes read. Nobody else's files are opened. */
export const withPastesOf = (player: string, messages: ShowcaseMessage[]) =>
  Promise.all(messages.map((m) => (m.author.id === player ? withPaste(m) : m)));
