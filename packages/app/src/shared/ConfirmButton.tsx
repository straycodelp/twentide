// A button that acts on the second tap; leaving it cancels the first.
import { useState } from 'react';

export function ConfirmButton({ label, confirm, onConfirm, disabled, className = '' }: {
  readonly label: string
  readonly confirm: string
  readonly onConfirm: () => void
  readonly disabled?: boolean | undefined
  readonly className?: string
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <button
      type="button"
      className={confirming ? className : `secondary ${className}`}
      disabled={disabled}
      onBlur={() => setConfirming(false)}
      onClick={() => {
        if (!confirming) return setConfirming(true);
        setConfirming(false);
        onConfirm();
      }}
    >
      {confirming ? confirm : label}
    </button>
  );
}
