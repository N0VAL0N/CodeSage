import Icon from "./Icon";

export default function Card({
  icon,
  title,
  text,
}: {
  icon?: string;
  title: string;
  text: string;
}) {
  return (
    <div className="card">
      {icon && (
        <span className="text-lp-brand-glow">
          <Icon name={icon} />
        </span>
      )}
      <h3 className="mt-4 font-semibold">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-lp-muted">{text}</p>
    </div>
  );
}
