"use client";
/** One editable weekly slot, on the photo review and quick-add confirm screens. */
import { useTranslations } from "next-intl";
import type { Row } from "@/lib/import/save";
import { IconX } from "./icons";
import { cx, inputCls } from "./ui";

export function SlotRow({
  row: r,
  n,
  dayNames,
  commitment = false,
  invalid,
  overlaps,
  onChange,
  onRemove,
}: {
  row: Row;
  /** 1-based position, for labels. */
  n: number;
  dayNames: string[];
  commitment?: boolean;
  invalid: boolean;
  overlaps: string[];
  onChange: (patch: Partial<Row>) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("import");
  const ta = useTranslations("add");
  const label = r.name.trim() || t("rowN", { n });
  return (
    <li className={cx("flex flex-col gap-2 rounded-2xl border bg-surface p-3", r.low ? "border-warn-line" : "border-line")}>
      <div className="flex items-center gap-2">
        <input
          aria-label={`${t(commitment ? "nameCommitment" : "name")} (${t("rowN", { n })})`}
          aria-invalid={invalid && !r.name.trim()}
          value={r.name}
          maxLength={60}
          placeholder={t(commitment ? "namePlaceholderCommitment" : "namePlaceholder")}
          onChange={(e) => onChange({ name: e.target.value })}
          className={cx(inputCls, "h-11 flex-1")}
        />
        {r.low && <CheckThis />}
        <RemoveButton label={t("removeRow", { name: label })} onClick={onRemove} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <select
          aria-label={`${label}: ${ta("day")}`}
          value={r.day}
          onChange={(e) => onChange({ day: Number(e.target.value) })}
          className={cx(inputCls, "col-span-2 h-11 px-3 text-[15px]")}
        >
          {dayNames.map((name, d) => (
            <option key={d} value={d}>
              {name}
            </option>
          ))}
        </select>
        <input
          type="time"
          aria-label={`${label}: ${ta("starts")}`}
          aria-invalid={invalid}
          value={r.start}
          onChange={(e) => onChange({ start: e.target.value })}
          className={cx(inputCls, "h-11 px-2 text-[15px]")}
        />
        <input
          type="time"
          aria-label={`${label}: ${ta("ends")}`}
          aria-invalid={invalid}
          value={r.end}
          onChange={(e) => onChange({ end: e.target.value })}
          className={cx(inputCls, "h-11 px-2 text-[15px]")}
        />
      </div>
      <input
        aria-label={`${label}: ${t(commitment ? "place" : "room")}`}
        value={r.room}
        maxLength={40}
        placeholder={t(commitment ? "place" : "room")}
        onChange={(e) => onChange({ room: e.target.value })}
        className={cx(inputCls, "h-11 text-[15px]")}
      />
      {overlaps.length > 0 && <p className="m-0 text-[13px] text-warn-ink">{t("overlap", { list: overlaps.join(", ") })}</p>}
    </li>
  );
}

export function CheckThis() {
  const t = useTranslations("import");
  return <span className="shrink-0 rounded-full bg-warn-bg px-2 py-1 text-[12px] font-semibold text-warn-ink">{t("checkThis")}</span>;
}

export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="flex h-11 w-9 shrink-0 items-center justify-center text-muted">
      <IconX />
    </button>
  );
}
