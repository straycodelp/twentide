// A button that asks in a dialog before acting: for what takes something away that is long to build again.
import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n/index.ts';
import { Btn, Overlay, type ButtonVariant } from './kit.tsx';

/** The question itself, for what is not a button. */
export function ConfirmDialog({ open, onClose, label, question, details, disabled, onConfirm }: {
  readonly open: boolean
  readonly onClose: () => void
  /** Names the action: the title, and the button that does it. */
  readonly label: string
  readonly question: string
  readonly details?: ReactNode
  readonly disabled?: boolean | undefined
  readonly onConfirm: () => void
}) {
  const { t } = useI18n();
  return (
    <Overlay open={open} onClose={onClose} title={label}>
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <p className="m-0">{question}</p>
        {details}
        <div className="flex flex-wrap justify-end gap-2">
          <Btn variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Btn>
          <Btn
            // The dialog gives its focus to this one, so that Enter confirms.
            ref={(button) => button?.setAttribute('autofocus', '')}
            variant="danger"
            disabled={disabled}
            onClick={() => {
              onClose();
              onConfirm();
            }}
          >
            {label}
          </Btn>
        </div>
      </div>
    </Overlay>
  );
}

export function ConfirmButton({ label, question, onConfirm, disabled, blocked, className, variant = 'outline', size = 'sm', children, details, onAsk }: {
  /** Names the action, on the button and on the one that does it. */
  readonly label: string
  readonly question: string
  readonly onConfirm: () => void
  readonly disabled?: boolean | undefined
  /** What the dialog asks is not answered yet: only the button that acts waits. */
  readonly blocked?: boolean | undefined
  readonly className?: string | undefined
  readonly variant?: ButtonVariant
  readonly size?: 'sm' | 'md'
  readonly children?: ReactNode
  /** What else is asked, under the question. */
  readonly details?: ReactNode
  /** Called as the dialog opens. */
  readonly onAsk?: (() => void) | undefined
}) {
  const [asking, setAsking] = useState(false);
  const close = (): void => setAsking(false);
  return (
    <>
      <Btn size={size} variant={variant} className={className} disabled={disabled} onClick={() => {
          onAsk?.();
          setAsking(true);
        }}>
        {children ?? label}
      </Btn>
      <ConfirmDialog open={asking} onClose={close} label={label} question={question} details={details} disabled={disabled || blocked} onConfirm={onConfirm} />
    </>
  );
}
