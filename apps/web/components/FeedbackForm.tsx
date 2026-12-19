"use client";
/** Inside the chat bubble (FeedbackBubble): tell us what bothers you or what to improve, with screenshots (lib/feedback.ts). */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { accountsEnabled } from "@/lib/appwrite/config";
import { useSyncStatus } from "@/lib/db/hooks";
import { KINDS, MAX_EDGE, MAX_MESSAGE, MAX_SHOTS, sendFeedback, type Kind, type SendProblem } from "@/lib/feedback";
import { newId } from "@/lib/ids";
import { toJpeg } from "@/lib/image";
import { SignIn } from "@/components/AccountSection";
import { IconPlus, IconX } from "@/components/icons";
import { btn, cx, ErrorText, Field, inputCls, Segmented } from "@/components/ui";

const EMAIL = "getpreptable@gmail.com";

/** `onSent`: it has gone. `onDone`: close. `onAnother`: start a new, empty one. */
interface Props {
  onSent: () => void;
  onDone: () => void;
  onAnother: () => void;
}

export function Feedback(props: Props) {
  const t = useTranslations("feedback");
  const status = useSyncStatus();
  const userId = status?.account?.userId;
  if (!status) return <div aria-busy="true" className="h-40" />;
  if (userId) return <FeedbackForm userId={userId} {...props} />;
  return (
    <>
      {accountsEnabled && (
        <section className="flex flex-col gap-3">
          <h3 className="m-0 font-display text-lg font-bold">{t("signInTitle")}</h3>
          <p className="m-0 text-sm leading-5">{t("signIn")}</p>
          <SignIn />
        </section>
      )}
      <p className="m-0 text-sm leading-5 text-muted">
        {t("email")}{" "}
        <a href={`mailto:${EMAIL}`} className="font-semibold text-ink">
          {EMAIL}
        </a>
      </p>
    </>
  );
}

interface Shot {
  id: string;
  blob: Blob;
  url: string;
}

function FeedbackForm({ userId, onSent, onDone, onAnother }: Props & { userId: string }) {
  const t = useTranslations("feedback");
  const locale = useLocale();
  const [id] = useState(newId);
  const [kind, setKind] = useState<Kind>("problem");
  const [message, setMessage] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [empty, setEmpty] = useState(false);
  const [badImage, setBadImage] = useState(false);
  const [problem, setProblem] = useState<SendProblem | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const thanks = useRef<HTMLHeadingElement>(null);

  // Let go of the previews' memory when leaving.
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  useEffect(() => document.getElementById("fb-message")?.focus(), []);
  useEffect(() => {
    if (sent) thanks.current?.focus();
  }, [sent]);

  const addShots = async (files: File[]) => {
    setBadImage(false);
    for (const file of files.slice(0, MAX_SHOTS - shots.length)) {
      const blob = await toJpeg(file, MAX_EDGE);
      if (!blob) {
        setBadImage(true);
        continue;
      }
      const url = URL.createObjectURL(blob);
      urls.current.push(url);
      setShots((s) => (s.length < MAX_SHOTS ? [...s, { id: newId(), blob, url }] : s));
    }
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = message.trim();
    setEmpty(!text);
    if (!text) return document.getElementById("fb-message")?.focus();
    setBusy(true);
    setProblem(null);
    const failed = await sendFeedback({ id, userId, kind, message: text, locale, shots });
    setBusy(false);
    if (failed) return setProblem(failed);
    setSent(true);
    onSent();
  };

  if (sent)
    return (
      <section className="flex flex-col gap-4">
        <h3 ref={thanks} tabIndex={-1} className="m-0 font-display text-2xl font-bold outline-none">
          {t("sentTitle")}
        </h3>
        <p className="m-0 text-[15px] leading-[22px]">{t("sentBody")}</p>
        <button type="button" onClick={onDone} className={btn.primary}>
          {t("close")}
        </button>
        <button type="button" className={btn.secondary} onClick={onAnother}>
          {t("another")}
        </button>
      </section>
    );

  return (
    <form onSubmit={send} noValidate className="flex flex-col gap-5">
      <p className="m-0 text-[15px] leading-[22px]">{t("intro")}</p>
      <Segmented label={t("kind")} size="lg" value={kind} onChange={setKind} options={KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) }))} />

      <Field label={t(`ask.${kind}`)} htmlFor="fb-message" error={empty ? t("empty") : null}>
        <textarea
          id="fb-message"
          rows={6}
          maxLength={MAX_MESSAGE}
          value={message}
          aria-invalid={empty}
          placeholder={t(`example.${kind}`)}
          onChange={(e) => {
            setMessage(e.target.value);
            setEmpty(false);
          }}
          className={cx(inputCls, "h-auto py-3 leading-6")}
        />
      </Field>

      <div className="flex flex-col gap-2">
        <p className="m-0 text-sm font-semibold">
          {t("shots")} <span className="font-normal text-muted">{t("shotsHint", { max: MAX_SHOTS })}</span>
        </p>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = ""; // the same picture can be chosen again after removing it
            void addShots(files);
          }}
        />
        <ul className="m-0 grid list-none grid-cols-3 gap-2.5 p-0">
          {shots.map((s, i) => (
            <li key={s.id} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local preview */}
              <img src={s.url} alt={t("shotAlt", { n: i + 1 })} className="block aspect-[3/4] w-full rounded-xl border border-line bg-surface object-cover" />
              <button
                type="button"
                disabled={busy}
                aria-label={t("removeShot", { n: i + 1 })}
                onClick={() => setShots((all) => all.filter((x) => x.id !== s.id))}
                className={cx(btn.icon, "absolute right-1 top-1")}
              >
                <IconX />
              </button>
            </li>
          ))}
          {shots.length < MAX_SHOTS && (
            <li>
              <button
                type="button"
                disabled={busy}
                onClick={() => picker.current?.click()}
                className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-line-strong bg-transparent px-1 text-center text-[13px] font-semibold text-ink"
              >
                <IconPlus />
                {t("addShot")}
              </button>
            </li>
          )}
        </ul>
        {badImage && <ErrorText>{t("badImage")}</ErrorText>}
      </div>

      <p className="m-0 text-[13px] leading-[18px] text-muted">{t("privacy")}</p>
      {problem && <ErrorText>{t(`errors.${problem}`)}</ErrorText>}
      <button type="submit" disabled={busy} className={btn.primary}>
        {busy ? t("sending") : t("send")}
      </button>
    </form>
  );
}
