// A choice among a few values, with its name above and what it means below.
import { Segmented } from './kit.tsx';

interface ChoiceProps<T extends string> {
  readonly label: string
  readonly value: T
  readonly options: readonly T[]
  readonly name: (option: T) => string
  readonly onChange: (option: T) => void
  readonly hint?: string
}

export function Choice<T extends string>({ label, value, options, name, onChange, hint }: ChoiceProps<T>) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <span className="text-sm font-semibold">{label}</span>
      <Segmented label={label} value={value} options={options.map((id) => ({ id, label: name(id) }))} onChange={onChange} />
      {hint && <p className="m-0 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}
