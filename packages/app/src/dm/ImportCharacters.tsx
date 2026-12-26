// Characters from a file another campaign wrote: the DM sees who is in it and picks who comes in.
import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { MAX_EXPORT_BYTES, missingContent, readCharacterFile, type CarriedCharacter, type ReadCharacterFile } from '@twentide/core';
import { characterId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { classLine } from '../shared/class-line.ts';
import { Btn, Overlay, Warning } from '../ui/kit.tsx';
import type { PartyAction } from './CharacterActions.tsx';
import type { Run } from './desk.ts';

type Found = Extract<ReadCharacterFile, { problem: null }>;

/** One character of the file; one whose content the campaign lacks cannot be picked, and says what to add. */
function Row({ character, missing, picked, onPick }: { readonly character: CarriedCharacter, readonly missing: readonly string[], readonly picked: boolean, readonly onPick: (on: boolean) => void }) {
  const { t, locale } = useI18n();
  const content = useContent();
  return (
    <li className="flex flex-col gap-2 border-b border-border py-2 last:border-b-0">
      <label className="m-0 flex min-h-11 flex-row items-center gap-3 text-foreground">
        <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={picked} disabled={missing.length > 0} onChange={(e) => onPick(e.target.checked)} />
        <span className="min-w-0">
          <span className="block font-serif text-lg font-semibold">{character.name}</span>
          <span className="block text-sm text-muted-foreground">{classLine(content, character.classes, locale)}</span>
        </span>
      </label>
      {missing.length > 0 && (
        <Warning>
          {t('dm.import.missing')}
          <span className="block text-sm wrap-break-word opacity-80">{missing.join(', ')}</span>
        </Warning>
      )}
    </li>
  );
}

function Choose({ file, run, onClose }: { readonly file: Found, readonly run: Run, readonly onClose: () => void }) {
  const { t } = useI18n();
  const { rules } = useContent();
  const rows = file.characters.map((character, at) => ({ at, character, missing: missingContent(character, (id) => rules.resolve(id) !== null) }));
  // By place in the file, where two characters may have one id.
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const chosen = rows.filter((r) => r.missing.length === 0 && !left.has(r.at));

  const bring = async (): Promise<void> => {
    setBusy(true);
    const arrived = new Set<number>();
    for (const { at, character } of chosen) {
      if (await run('importCharacter', { id: characterId(), sv: file.sv, character })) arrived.add(at);
    }
    setBusy(false);
    // Who was refused stays to be seen; who arrived is not brought twice.
    if (arrived.size === chosen.length) onClose();
    else setLeft(new Set([...left, ...arrived]));
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted-foreground">{t('dm.import.hint')}</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((r) => (
          <Row
            key={r.at}
            character={r.character}
            missing={r.missing}
            picked={chosen.includes(r)}
            onPick={(on) => setLeft(new Set(on ? [...left].filter((at) => at !== r.at) : [...left, r.at]))}
          />
        ))}
      </ul>
      <div className="flex justify-end gap-2">
        <Btn variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Btn>
        <Btn variant="primary" disabled={busy || chosen.length === 0} onClick={() => void bring()}>
          {t('dm.import.confirm', { count: chosen.length })}
        </Btn>
      </div>
    </div>
  );
}

export function useImportCharacters(run: Run): PartyAction {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [read, setRead] = useState<ReadCharacterFile | null>(null);
  const close = (): void => setRead(null);

  const open = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    try {
      setRead(file.size > MAX_EXPORT_BYTES ? { problem: 'notExport' } : readCharacterFile(await file.text()));
    } catch (failure) {
      console.warn(failure);
      setRead({ problem: 'notExport' });
    }
  };

  return {
    icon: <Upload className="size-4" aria-hidden />,
    label: t('dm.import.open'),
    start: () => input.current?.click(),
    dialog: (
      <>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label={t('dm.import.file')}
          onChange={(e) => {
            void open(e.target.files?.[0]);
            // The same file can be picked again.
            e.target.value = '';
          }}
        />
        <Overlay open={read !== null} onClose={close} title={t('dm.import.title')}>
          {read?.problem === null && <Choose file={read} run={run} onClose={close} />}
          {read !== null && read.problem !== null && <Warning>{t(`dm.import.problem.${read.problem}`)}</Warning>}
        </Overlay>
      </>
    ),
  };
}
