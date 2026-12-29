/** SmartHub login field: a white box with its label sitting on the top border. */
export function OutlinedField({
  label,
  id,
  className = "",
  ...input
}: { label: string; id: string; className?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="relative pt-2">
      <label
        htmlFor={id}
        className="absolute left-2 top-0 z-10 rounded-sm bg-[#ebebeb] px-1 text-[11px] leading-4 text-muted"
      >
        {label}
      </label>
      <input
        id={id}
        className={`w-full rounded border border-transparent bg-white px-3 pb-2 pt-3 text-base text-foreground focus:border-brand focus:outline-none ${className}`}
        {...input}
      />
    </div>
  );
}
