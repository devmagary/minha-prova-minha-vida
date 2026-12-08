"use client";

import React, { useEffect, useState } from "react";

interface NumericInputProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  showStepper?: boolean;
  className?: string;
  wrapperClassName?: string;
  ariaLabel?: string;
  title?: string;
  id?: string;
  disabled?: boolean;
}

function formatNumericValue(value: number, integer: boolean): string {
  if (!Number.isFinite(value)) return "";
  return integer ? String(Math.trunc(value)) : String(value);
}

function roundToStepPrecision(value: number, step: number, integer: boolean): number {
  if (integer) return Math.trunc(value);
  const stepStr = String(step);
  const dotIdx = stepStr.indexOf(".");
  const decimals = dotIdx >= 0 ? stepStr.length - dotIdx - 1 : 2;
  const factor = 10 ** Math.max(2, decimals);
  return Math.round(value * factor) / factor;
}

export function NumericInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  integer = false,
  showStepper = false,
  className,
  wrapperClassName,
  ariaLabel,
  title,
  id,
  disabled = false,
}: NumericInputProps) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => formatNumericValue(value, integer));

  useEffect(() => {
    if (!focused) {
      setDraft(formatNumericValue(value, integer));
    }
  }, [value, integer, focused]);

  function clampValue(rawNum: number): number {
    let next = integer ? Math.round(rawNum) : rawNum;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    return roundToStepPrecision(next, step, integer);
  }

  function handleTextChange(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value;
    const allowedPattern = integer ? /^\d*$/ : /^[0-9.,]*$/;
    if (!allowedPattern.test(raw)) return;

    setDraft(raw);
    const trimmed = raw.trim();
    if (!trimmed || trimmed.endsWith(".") || trimmed.endsWith(",")) {
      return;
    }

    const normalized = trimmed.replace(",", ".");
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed)) return;

    const candidate = integer ? Math.trunc(parsed) : parsed;
    if (min !== undefined && candidate < min) return;
    if (max !== undefined && candidate > max) return;

    onChange(roundToStepPrecision(candidate, step, integer));
  }

  function commitDraft() {
    const trimmed = draft.trim().replace(",", ".");
    const parsed = trimmed === "" ? NaN : Number(trimmed);
    const fallback = Number.isFinite(value) ? value : (min ?? 0);
    const clamped = clampValue(Number.isFinite(parsed) ? parsed : fallback);
    setDraft(formatNumericValue(clamped, integer));
    if (clamped !== value) {
      onChange(clamped);
    }
  }

  function handleStep(delta: number) {
    if (disabled) return;
    const base = Number.isFinite(value) ? value : (min ?? 0);
    const next = clampValue(base + delta);
    setDraft(formatNumericValue(next, integer));
    onChange(next);
  }

  const inputEl = (
    <input
      id={id}
      type="text"
      inputMode={integer ? "numeric" : "decimal"}
      autoComplete="off"
      value={draft}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onBlur={() => {
        setFocused(false);
        commitDraft();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        }
      }}
      onChange={handleTextChange}
      className={
        className ??
        "w-full min-w-0 min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white text-slate-900"
      }
    />
  );

  if (!showStepper) {
    return inputEl;
  }

  const atMin = min !== undefined && value <= min;
  const atMax = max !== undefined && value >= max;

  return (
    <div className={wrapperClassName ?? "flex items-center gap-1.5 w-full min-w-0"}>
      <button
        type="button"
        disabled={disabled || atMin}
        onClick={() => handleStep(-step)}
        aria-label={ariaLabel ? `Diminuir ${ariaLabel}` : "Diminuir valor"}
        className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 text-slate-800 font-bold text-base disabled:opacity-40 shrink-0"
      >
        −
      </button>
      <input
        id={id}
        type="text"
        inputMode={integer ? "numeric" : "decimal"}
        autoComplete="off"
        value={draft}
        disabled={disabled}
        aria-label={ariaLabel}
        title={title}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onBlur={() => {
          setFocused(false);
          commitDraft();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur();
          }
        }}
        onChange={handleTextChange}
        className={
          className ??
          "min-w-0 flex-1 min-h-[44px] border border-slate-300 rounded-lg px-2.5 py-2 text-sm text-center font-semibold bg-white text-slate-900"
        }
      />
      <button
        type="button"
        disabled={disabled || atMax}
        onClick={() => handleStep(step)}
        aria-label={ariaLabel ? `Aumentar ${ariaLabel}` : "Aumentar valor"}
        className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 text-slate-800 font-bold text-base disabled:opacity-40 shrink-0"
      >
        +
      </button>
    </div>
  );
}
