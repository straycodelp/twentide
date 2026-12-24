// Deleting a campaign from its card: asked first, it waits some days; while it waits it is kept, or goes at once.
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Btn } from '../ui/kit.tsx';
import { deleteCampaign, keepCampaign, type Campaign } from './api.ts';

/** `act` does what is asked and shows what came of it. */
export function CampaignDeletion({ campaign: { slug, name, deletion }, disabled, act }: {
  readonly campaign: Campaign
  readonly disabled: boolean
  readonly act: (work: () => Promise<unknown>) => void
}) {
  const { t } = useI18n();
  if (deletion === null) {
    return (
      <ConfirmButton label={t('web.campaigns.deleteOf', { name })} question={t('web.campaigns.deleteConfirm', { name })} disabled={disabled} onConfirm={() => act(() => deleteCampaign(slug))}>
        <Short text={t('web.campaigns.delete')} name={t('web.campaigns.deleteOf', { name })} />
      </ConfirmButton>
    );
  }
  return (
    <>
      <ConfirmButton label={t('web.campaigns.deleteNowOf', { name })} question={t('web.campaigns.deleteNowConfirm', { name })} disabled={disabled} onConfirm={() => act(() => deleteCampaign(slug, true))}>
        <Short text={t('web.campaigns.deleteNow')} name={t('web.campaigns.deleteNowOf', { name })} />
      </ConfirmButton>
      <Btn size="sm" variant="primary" disabled={disabled} aria-label={t('web.campaigns.keepOf', { name })} onClick={() => act(() => keepCampaign(slug))}>
        {t('web.campaigns.keep')}
      </Btn>
    </>
  );
}

/** What a button says, and its name for who cannot see which card it is on. */
function Short({ text, name }: { readonly text: string, readonly name: string }) {
  return (
    <>
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{name}</span>
    </>
  );
}
