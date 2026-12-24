import Link from "next/link";
import Reveal from "./Reveal";

export default function Cta({
  title,
  text,
  btn,
}: {
  title: string;
  text: string;
  btn: [string, string];
}) {
  return (
    <section id="cta" className="mx-auto max-w-6xl px-4 py-16">
      <Reveal>
        <div className="glow-bg flex flex-col gap-6 rounded-2xl border border-lp-line p-10 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-2xl font-bold">{title}</h2>
            <p className="mt-2 max-w-lg text-sm text-lp-muted">{text}</p>
          </div>
          <Link href={btn[1]} className="btn-primary shrink-0">
            {btn[0]}
          </Link>
        </div>
      </Reveal>
    </section>
  );
}
