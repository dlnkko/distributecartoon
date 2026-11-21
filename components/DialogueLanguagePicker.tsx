"use client";

import { DIALOGUE_LANGUAGES, isDialogueLanguage, type DialogueLanguage } from "@/lib/types";

export function DialogueLanguagePicker({
  value,
  onChange,
  wide = false,
}: {
  value: DialogueLanguage;
  onChange: (language: DialogueLanguage) => void;
  wide?: boolean;
}) {
  const current = isDialogueLanguage(value) ? value : "english";
  return (
    <div
      className={`grid grid-cols-2 gap-2 ${wide ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}
      role="listbox"
      aria-label="Dialogue language"
    >
      {DIALOGUE_LANGUAGES.map((item) => {
        const on = item.id === current;
        return (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={on}
            onClick={() => onChange(item.id)}
            className={`flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left ${
              on
                ? "border-[#3d5afe] bg-[rgba(61,90,254,0.1)] shadow-[0_8px_18px_-12px_rgba(61,90,254,0.75)]"
                : "border-black/[0.06] bg-white hover:border-[#3d5afe]/35"
            }`}
          >
            <span className="min-w-0">
              <span className={`block truncate text-[13px] leading-tight ${on ? "font-semibold text-[#2a3fcf]" : "font-medium text-[var(--cf-ink)]"}`}>
                {item.native}
              </span>
              {item.native === item.label ? null : (
                <span className="mt-0.5 block truncate text-[10px] text-[var(--cf-muted)]">{item.label}</span>
              )}
            </span>
            <span
              className={`grid size-4 shrink-0 place-items-center rounded-full text-[10px] ${
                on ? "bg-[#3d5afe] text-white" : "border border-black/15 bg-white"
              }`}
              aria-hidden
            >
              {on ? "✓" : ""}
            </span>
          </button>
        );
      })}
    </div>
  );
}
