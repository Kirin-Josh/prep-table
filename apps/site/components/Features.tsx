import type { ReactNode } from "react";
import type { Lang } from "@/lib/site";
import { textOf } from "@/lib/text";
import { COLOURS, Done, Icon } from "./bits";

function Feature({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div className="feat card">
      <h3>{title}</h3>
      <p className="q">{body}</p>
      <div className="out">{children}</div>
    </div>
  );
}

function FileTo({ file, result }: { file: string; result: string }) {
  return (
    <div className="ba">
      <span className="r" style={{ padding: "6px 10px" }}>
        {file}
      </span>
      <Icon name="arr" />
      <Done>{result}</Done>
    </div>
  );
}

export function Features({ lang }: { lang: Lang }) {
  const t = textOf(lang);
  const { ai: a, subjects: s, days } = t;
  return (
    <section className="band" id="ai">
      <div className="wrap">
        <h2>{a.title}</h2>
        <div className="feats">
          <Feature title={a.upload.title} body={a.upload.body}>
            <FileTo file={a.upload.file} result={a.upload.found} />
            <div className="r" style={{ color: "var(--ink)" }}>
              <Icon name="tick" size={16} />
              <b>{s.physics}</b>
              <span className="m">
                {days.tue} 10:00 · {t.demo.rooms.lab2}
              </span>
            </div>
            <p className="q" style={{ fontSize: 12 }}>
              {a.upload.check}
            </p>
          </Feature>
          <Feature title={a.quick.title} body={a.quick.body}>
            <div className="inp">{t.demo.quickText}</div>
            <div className="r">
              <i style={{ background: COLOURS.maths }} />
              <b>{s.maths}</b>
              <span className="m">{days.mon} 08:00–10:00 · A12</span>
            </div>
          </Feature>
          <Feature title={a.quiz.title} body={a.quiz.body}>
            <FileTo file={a.quiz.file} result={a.quiz.ready} />
            <p style={{ fontWeight: 600 }}>{a.quiz.q}</p>
            <div className="r">
              <b>Newton (N)</b>
              <span className="m" style={{ color: "var(--brand)" }}>
                <Icon name="tick" size={16} />
              </span>
            </div>
          </Feature>
          <Feature title={a.why.title} body={a.why.body}>
            <div className="r">
              <b>{a.why.session}</b>
              <span className="m">{t.today} 16:00</span>
            </div>
            <p style={{ fontSize: 13 }}>{a.why.text}</p>
            <p style={{ fontSize: 13 }} className="q">
              <b style={{ color: "var(--ink)" }}>{a.why.tip}</b> {a.why.tipText}
            </p>
          </Feature>
        </div>
      </div>
    </section>
  );
}
