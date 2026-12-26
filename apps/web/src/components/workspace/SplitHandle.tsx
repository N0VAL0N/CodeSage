"use client";

import { useCallback, useRef } from "react";

const KEYBOARD_STEP = 16;

interface SplitHandleProps {
  label: string;
  /** Текущая ширина панели, которую двигает ручка. */
  value: number;
  min: number;
  max: number;
  /** left — панель слева от ручки (тянем вправо — панель шире). */
  side: "left" | "right";
  onChange: (width: number) => void;
}

/**
 * Ручка ресайза между панелями.
 *
 * Мышь и палец — через pointer capture (события не теряются, если курсор ушёл за
 * ручку), клавиатура — стрелками. Значение ограничиваем здесь, чтобы
 * `aria-valuenow` и ширина панели не расходились.
 */
export function SplitHandle({ label, value, min, max, side, onChange }: SplitHandleProps) {
  const dragRef = useRef<{ x: number; width: number } | null>(null);

  const commit = useCallback(
    (width: number) => {
      onChange(Math.min(max, Math.max(min, Math.round(width))));
    },
    [max, min, onChange],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = { x: event.clientX, width: value };
    },
    [value],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag) return;

      const delta = side === "left" ? event.clientX - drag.x : drag.x - event.clientX;
      commit(drag.width + delta);
    },
    [commit, side],
  );

  const endDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;

      event.preventDefault();
      const grow = event.key === "ArrowRight" ? KEYBOARD_STEP : -KEYBOARD_STEP;
      commit(side === "left" ? value + grow : value - grow);
    },
    [commit, side, value],
  );

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={handleKeyDown}
      className="group flex h-full cursor-col-resize touch-none select-none items-center justify-center rounded-full outline-none focus-visible:bg-ring/20"
    >
      <span className="h-full w-px bg-border transition-colors group-hover:bg-foreground/40" />
    </div>
  );
}
