/**
 * The app's screens shown in the hero phone. DemoPlayer plays them:
 * data-dur = how long a screen stays; data-at = when a part appears; data-tap = when the finger taps it;
 * data-cls="ms:class" = a class added at that time; data-type = text typed from that time. All in ms.
 * Without JavaScript the week screen shows, complete.
 */
import type { Text } from "@/lib/text";
import { COLOURS, Done, Icon } from "./bits";

const small = { fontSize: 12, color: "#5A5C78" };
const left = { alignSelf: "flex-start" } as const;

function PhotoScreen({ t }: { t: Text }) {
  const { demo: d, subjects: s } = t;
  const rows = [
    [2900, s.maths, "07:30"],
    [3150, s.physics, "10:00"],
    [3400, s.english, "13:00"],
  ] as const;
  return (
    <div className="sc cam" data-dur="6200">
      <p style={{ fontSize: 12, color: "#CDCEF2" }}>{d.add}</p>
      <h4 style={{ color: "#fff" }}>{d.takePhoto}</h4>
      <div className="vf">
        <div className="paper">
          <p style={{ textDecoration: "underline", fontWeight: 700 }}>Lundi</p>
          <p>7h30 – 9h30 Maths · A12</p>
          <p>10h – 11h30 Physique · Labo 2</p>
          <p>13h – 14h Anglais · B04</p>
          <p style={{ textDecoration: "underline", fontWeight: 700 }}>Mardi</p>
          <p>8h – 10h Anglais · B04</p>
          <p>10h30 – 12h Maths · A12</p>
        </div>
        <span className="scanl" />
        <Done at={2300}>{d.found}</Done>
      </div>
      <div className="sheet" data-at="2700">
        <p style={{ ...small, fontWeight: 600 }}>{d.check}</p>
        {rows.map(([at, name, time]) => (
          <div className="row" data-at={at} key={name}>
            <Icon name="tick" />
            <b>{name}</b>
            <span className="m">
              {t.days.mon} {time}
            </span>
          </div>
        ))}
        <div className="pbtn" data-at="3700" data-tap="4700">
          {d.addClasses}
        </div>
      </div>
    </div>
  );
}

function WeekScreen({ t }: { t: Text }) {
  const { demo: d, subjects: s, days } = t;
  const week = [days.mon, days.tue, days.wed, days.thu, days.fri];
  const classes = [
    [300, "07:30", "09:30", COLOURS.maths, s.maths, d.rooms.a12],
    [650, "10:00", "11:30", COLOURS.physics, s.physics, d.rooms.lab2],
    [1000, "13:00", "14:00", COLOURS.english, s.english, d.rooms.b04],
    [1350, "15:00", "16:30", COLOURS.chemistry, s.chemistry, d.rooms.lab1],
  ] as const;
  return (
    <div className="sc def" data-dur="5200">
      <p style={{ color: "#5A5C78", fontSize: 11 }}>{d.date}</p>
      <h4>{d.myWeek}</h4>
      <div className="wk">
        {week.map((name, i) => (
          <span key={name} className={["on has", "has"][i]}>
            {name}
            <b>{14 + i}</b>
          </span>
        ))}
      </div>
      <div className="nx" data-at="1700">
        <div className="tb">
          <small>{d.next}</small>07:30
        </div>
        <div>
          <p style={{ fontSize: 14, fontWeight: 700 }}>{s.maths}</p>
          <p style={{ fontSize: 11, color: "#CDCEF2" }}>{d.nextInfo}</p>
        </div>
      </div>
      {classes.map(([at, start, end, colour, name, room]) => (
        <div className="cl" data-at={at} key={start}>
          <div className="t">
            <b>{start}</b>
            {end}
          </div>
          <i style={{ background: colour }} />
          <div>
            <p>{name}</p>
            <small>{room}</small>
          </div>
        </div>
      ))}
      <div className="nav">
        {d.tabs.map((name, i) => (
          <span key={name} className={i === 0 ? "on" : undefined}>
            {name}
          </span>
        ))}
      </div>
    </div>
  );
}

function QuickAddScreen({ t }: { t: Text }) {
  const d = t.demo;
  return (
    <div className="sc" data-dur="5600" style={{ gap: 10 }}>
      <h4 style={{ marginBottom: 0 }}>{d.quickAdd}</h4>
      <p style={small}>{d.quickHint}</p>
      <div className="field">
        <span data-type="300" data-text={d.quickText}>
          {d.quickText}
        </span>
        <span className="car" />
      </div>
      <div className="pbtn" data-tap="2500">
        {d.read}
      </div>
      <Done at={2900} style={left}>
        {d.ready}
      </Done>
      <div className="res" data-at="3200">
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <i style={{ width: 6, height: 22, borderRadius: 3, background: COLOURS.maths }} />
          <b>{t.subjects.maths}</b>
        </div>
        <span>{d.result}</span>
        <span>{d.weekly}</span>
      </div>
      <div className="pbtn" data-at="3600" data-tap="4600" style={{ background: "#191A3A" }}>
        {d.addWeek}
      </div>
    </div>
  );
}

function QuizScreen({ t }: { t: Text }) {
  const d = t.demo;
  return (
    <div className="sc qz" data-dur="6000" style={{ gap: 8 }}>
      <h4 style={{ marginBottom: 0 }}>{d.quizTitle}</h4>
      <p style={small}>{d.quizFrom}</p>
      <Done at={600} style={left}>
        {d.quizReady}
      </Done>
      <p data-at="1100" style={{ ...small, marginTop: 6 }}>
        {d.quizCount}
      </p>
      <p data-at="1100" style={{ fontWeight: 700, fontSize: 15 }}>
        {d.quizQ}
      </p>
      <div className="opt" data-at="1500">
        x²
      </div>
      <div className="opt" data-at="1650" data-tap="3200" data-cls="3500:ok">
        3x²
        <Icon name="tick" size={18} className="tk" />
      </div>
      <div className="opt" data-at="1800">
        3x
      </div>
      <div className="res" data-at="3700">
        <b>{d.correct}</b>
        <span>
          (xⁿ)′ = n·xⁿ⁻¹, {d.so} (x³)′ = 3x²
        </span>
      </div>
    </div>
  );
}

function ExamScreen({ t }: { t: Text }) {
  const { demo: d, kinds: k, topics } = t;
  const rest = [
    [2350, t.tomorrow, k.learn, topics[3]],
    [2600, d.dates[0], k.back, topics[0]],
    [2850, d.dates[1], k.paper, "90 min"],
    [3100, d.dates[2], k.last, ""],
  ] as const;
  return (
    <div className="sc" data-dur="6600" style={{ gap: 8 }}>
      <h4 style={{ marginBottom: 0 }}>{d.examTitle}</h4>
      <p style={small}>{d.examInfo}</p>
      <p data-at="300" style={{ fontSize: 12, fontWeight: 600 }}>
        {d.topicsFound}
      </p>
      <div className="tp">
        {topics.slice(0, 4).map((name, i) => (
          <span key={name} className={i > 1 ? "h" : undefined} data-at={500 + i * 200}>
            {name}
            {i > 1 && ` · ${d.hard}`}
          </span>
        ))}
      </div>
      <Done at={1700} style={left}>
        {d.planReady}
      </Done>
      <div className="ses now" data-at="2100" data-cls="4700:moved">
        <span className="d">
          <span className="a">{t.today}</span>
          <span className="b">{t.tomorrow}</span>
        </span>
        <span>
          <b>{k.learn}</b> · {topics[2]}
        </span>
        <span className="mb" data-tap="4400">
          {d.missed}
        </span>
      </div>
      {rest.map(([at, date, kind, what]) => (
        <div className="ses" data-at={at} key={at}>
          <span className="d">{date}</span>
          <span>
            <b>{kind}</b>
            {what && ` · ${what}`}
          </span>
          <span />
        </div>
      ))}
    </div>
  );
}

export function DemoScreens({ t }: { t: Text }) {
  return (
    <>
      <PhotoScreen t={t} />
      <WeekScreen t={t} />
      <QuickAddScreen t={t} />
      <QuizScreen t={t} />
      <ExamScreen t={t} />
    </>
  );
}
