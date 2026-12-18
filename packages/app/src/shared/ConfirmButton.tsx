// A button that acts on the second tap; leaving it cancels the first.
import { useState } from 'react';
import { Btn, type ButtonVariant } from '../ui/kit.tsx';

export function ConfirmButton({ label, confirm, onConfirm, disabled, className, variant = 'ghost' }: {
  readonly label: string
  readonly confirm: string
  readonly onConfirm: () => void
  readonly disabled?: boolean | undefined
  readonly className?: string | undefined
  readonly variant?: ButtonVariant
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <Btn
      size="sm"
      variant={confirming ? 'danger' : variant}
      className={className}
      disabled={disabled}
      onBlur={() => setConfirming(false)}
      onClick={() => {
        if (!confirming) return setConfirming(true);
        setConfirming(false);
        onConfirm();
      }}
    >
      {confirming ? confirm : label}
    </Btn>
  );
}
