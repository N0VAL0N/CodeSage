import type { ReactNode } from "react";

/**
 * Появление блока при монтировании. Раньше здесь был framer-motion; в основном
 * приложении его нет, поэтому используем уже подключённый tw-animate-css.
 */
export default function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <div
      className={`animate-in fade-in slide-in-from-bottom-4 fill-mode-both duration-700 ${className}`}
      style={delay ? { animationDelay: `${delay}s` } : undefined}
    >
      {children}
    </div>
  );
}
