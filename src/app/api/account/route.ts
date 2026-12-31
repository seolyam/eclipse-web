import { NextResponse } from "next/server";
import { repository } from "@/lib/data";

// The header asks here so pages stay static: reading the session while rendering
// would make every page dynamic. Never cached, because it answers per visitor.
export async function GET() {
  const account = await repository.getAccount();
  // Whether to suggest linking a game. Unknown is left out, so nobody is told to do what they have done.
  const linked = account && await repository.listGameLinks().then((links) => links.length > 0, () => undefined);
  return NextResponse.json(
    { account: account && { ...account, linked } },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
