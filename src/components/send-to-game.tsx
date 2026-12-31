"use client";

import { Loader2, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useTransition } from "react";
import { toast } from "sonner";
import { sendLookToGame } from "@/app/actions";
import { reach } from "@/lib/reach";
import { useAccount } from "@/lib/use-account";
import { Button } from "@/components/ui/button";

/** Files a look with the visitor's sets, so their next sync brings it into the game. */
export function SendToGame({ id }: { id: string }) {
  const t = useTranslations("sendToGame");
  const [sending, startSending] = useTransition();
  const unreachable = useTranslations("layout")("unreachable");
  const [account, , checking] = useAccount();

  function send(event: React.MouseEvent) {
    // Cards are links; a send must not open the drawer as well.
    event.preventDefault();
    event.stopPropagation();
    if (!checking && !account) {
      // Say how to go on, not only that it did not work: signing in comes back to this look.
      const next = encodeURIComponent(`/community-gallery/${id}`);
      toast(t("signIn"), {
        description: <a href={`/auth/login?provider=discord&next=${next}`} className="underline underline-offset-2">{t("signInLink")}</a>,
        duration: 9000,
      });
      return;
    }
    startSending(async () => {
      const r = await reach(() => sendLookToGame(id), unreachable);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      if (r.value.linked) {
        toast.success(t("sent", { name: r.value.name }), {
          description: t("sentHint"),
        });
      } else {
        toast.success(t("savedToSets", { name: r.value.name }), {
          description: <Link href="/loadouts#link-game" className="underline underline-offset-2">{t("linkHint")}</Link>,
        });
      }
    });
  }

  return (
    <Button
      type="button"
      variant="outline"
      className="h-[2.9rem] px-5 text-[0.95rem]"
      disabled={sending}
      onClick={send}
    >
      {sending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
      {t("button")}
    </Button>
  );
}
