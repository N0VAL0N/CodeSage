import Image from "next/image";
import Link from "next/link";
import Reveal from "./Reveal";

export default function Hero({
  eyebrow,
  title,
  lead,
  primary,
  secondary,
  img,
  alt,
  stats,
}: {
  eyebrow?: string;
  title: string;
  lead: string;
  primary: [string, string];
  secondary?: [string, string];
  img: string;
  alt: string;
  stats?: [string, string][];
}) {
  return (
    <section className="glow-bg relative overflow-hidden">
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 md:grid-cols-2 md:py-28">
        <Reveal>
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1 className="mt-4 text-4xl leading-tight font-bold tracking-tight md:text-5xl">
            {title}
          </h1>
          <p className="mt-5 max-w-lg leading-relaxed text-lp-muted">{lead}</p>
          <div className="mt-8 flex gap-4">
            <Link href={primary[1]} className="btn-primary">
              {primary[0]}
            </Link>
            {secondary && (
              <Link href={secondary[1]} className="btn-ghost">
                {secondary[0]}
              </Link>
            )}
          </div>
          {stats && (
            <div className="mt-10 grid grid-cols-3 gap-4 border-t border-lp-line pt-6">
              {stats.map(([k, v]) => (
                <div key={k}>
                  <p className="text-xs text-lp-muted">{k}</p>
                  <p className="mt-1 text-sm font-semibold">{v}</p>
                </div>
              ))}
            </div>
          )}
        </Reveal>
        <Reveal delay={0.15}>
          <div className="relative">
            <div className="absolute -inset-8 rounded-full bg-lp-brand/20 blur-3xl" />
            <Image
              src={img}
              alt={alt}
              width={1200}
              height={900}
              priority
              className="relative w-full rounded-2xl object-cover"
            />
          </div>
        </Reveal>
      </div>
    </section>
  );
}
