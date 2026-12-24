const paths: Record<string, string> = {
  code: "M8 3 4 7l4 4M16 3l4 4-4 4M13 5l-6 8",
  shield: "M12 3l7 3v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6z",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z",
  key: "M15 8a4 4 0 1 0-4 4l-6 6 2 2 2-2 2 2 6-6a4 4 0 0 0 0-6z",
  doc: "M7 3h7l5 5v13H7zM14 3v5h5",
  star: "m12 3 2.6 5.6 6 .8-4.4 4.2 1.1 6L12 16.8 6.7 19.6l1.1-6L3.4 9.4l6-.8z",
  trophy: "M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a4 4 0 0 0 4 4M17 6h3v2a4 4 0 0 1-4 4M10 17h4M9 21h6",
  check: "m5 13 4 4L19 7",
  brain: "M9 4a3 3 0 0 0-3 3 3 3 0 0 0-1 5 3 3 0 0 0 2 5 3 3 0 0 0 3 2V4zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 1 5 3 3 0 0 1-2 5 3 3 0 0 1-3 2V4z",
  users: "M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 20c0-3 3-5 6-5s6 2 6 5M16 11a4 4 0 1 0 0-8M17 15c3 0 5 2 5 5",
  chart: "M4 20V10M10 20V4M16 20v-8M22 20H2",
  spark: "m12 2 2 7 7 2-7 2-2 7-2-7-7-2 7-2z",
};

/** Иконки дополнительного лендинга: тот же набор, что на макете, без новой зависимости. */
export default function Icon({
  name,
  className = "h-5 w-5",
}: {
  name: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={paths[name] ?? paths.check} />
    </svg>
  );
}
