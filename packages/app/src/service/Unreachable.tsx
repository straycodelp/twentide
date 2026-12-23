import { useI18n } from '../i18n/index.ts';
import { Gate } from '../ui/gate.tsx';
import { Btn } from '../ui/kit.tsx';

export function Unreachable({ onRetry }: { readonly onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <Gate>
      <p>{t('web.problem.unreachable')}</p>
      <Btn variant="primary" onClick={onRetry}>
        {t('common.retry')}
      </Btn>
    </Gate>
  );
}
