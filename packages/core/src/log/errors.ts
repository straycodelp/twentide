export type LogErrorCode = 'format' | 'not-author';

/** A command or fact that cannot be built or signed. */
export class LogError extends Error {
  readonly code: LogErrorCode;

  constructor(code: LogErrorCode, message: string) {
    super(message);
    this.name = 'LogError';
    this.code = code;
  }
}

/** An effect that does not fit the state: on replay this is a divergence, never something to skip. */
export class EffectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EffectError';
  }
}
