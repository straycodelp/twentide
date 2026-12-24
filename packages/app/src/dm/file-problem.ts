// What went wrong with a file, in words: a server names the problem, the PC program says it itself.
import { useI18n } from '../i18n/index.ts';

const KNOWN = ['tooBig', 'tooHeavy', 'notBackup', 'busy', 'signedOut', 'full', 'tooManyOpen', 'campaigns', 'space', 'lapsed', 'unreachable'] as const;
export type FileProblem = (typeof KNOWN)[number] | 'failed';

export class FileRefused extends Error {
  readonly problem: FileProblem;

  /** `detail`: what the server found in the file. */
  constructor(problem: FileProblem, detail = '') {
    super(detail);
    this.problem = problem;
  }
}

/** The problem a server names, or `failed`. */
export const fileProblem = (code: unknown): FileProblem => KNOWN.find((known) => known === code) ?? 'failed';

export function useFileProblem(): (failure: unknown) => string {
  const { t } = useI18n();
  return (failure) => {
    if (failure instanceof FileRefused) return [t(`web.file.${failure.problem}`), failure.message].filter(Boolean).join(' ');
    return failure instanceof Error ? failure.message : String(failure);
  };
}
