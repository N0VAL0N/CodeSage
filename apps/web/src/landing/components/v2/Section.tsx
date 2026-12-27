import type { ReactNode } from "react";

export default function Section({
  eyebrow,
  title,
  lead,
  children,
  className = "",
}: {
  eyebrow?: string;
  title?: string;
  lead?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`mx-auto max-w-6xl px-4 py-20 ${className}`}>
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      {title && <h2 className="h2 mt-3">{title}</h2>}
      {lead && <p className="lead">{lead}</p>}
      {children && <div className="mt-10">{children}</div>}
    </section>
  );
}
