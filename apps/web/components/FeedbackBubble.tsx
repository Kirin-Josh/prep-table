"use client";
/**
 * The chat bubble on every screen: opens "Send feedback" over whatever the student is doing, so nothing typed behind
 * it is lost. Closing it keeps the draft, so they can go and take a screenshot of another screen, then come back.
 */
import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { IconChat } from "./icons";
import { Sheet } from "./ui";

// Loaded the first time it's opened.
const Feedback = dynamic(() => import("./FeedbackForm").then((m) => m.Feedback), {
  ssr: false,
  loading: () => <div aria-busy="true" className="h-40" />,
});

export function FeedbackBubble() {
  const t = useTranslations("feedback");
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);
  const [draft, setDraft] = useState(0);
  const sent = useRef(false);

  const startAgain = () => {
    sent.current = false;
    setDraft((n) => n + 1);
  };
  const close = () => {
    setOpen(false);
    if (sent.current) startAgain();
  };

  return (
    <>
      {/* On the left: the right corner is the week's "+". Above the tab bar and the forms' buttons. Market orange so it is seen on every screen. */}
      <button
        type="button"
        aria-label={t("title")}
        aria-haspopup="dialog"
        onClick={() => {
          setUsed(true);
          setOpen(true);
        }}
        className="fixed bottom-[calc(env(safe-area-inset-bottom)+100px)] left-[max(12px,calc(50vw-340px))] z-20 flex h-12 w-12 items-center justify-center rounded-full rounded-bl-md border-2 border-surface bg-highlight text-on-highlight shadow-[0_4px_14px_rgb(16_17_37/0.35)]"
      >
        <IconChat />
      </button>
      <Sheet open={open} keep={used} onClose={close} title={t("title")} closeLabel={t("close")}>
        <Feedback key={draft} onSent={() => (sent.current = true)} onDone={close} onAnother={startAgain} />
      </Sheet>
    </>
  );
}
