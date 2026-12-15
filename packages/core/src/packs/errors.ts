export type PackErrorCode = 'format' | 'unsupported';

/** A pack file that is malformed, or uses something this build does not apply yet. */
export class PackError extends Error {
  readonly code: PackErrorCode;

  constructor(code: PackErrorCode, message: string) {
    super(message);
    this.name = 'PackError';
    this.code = code;
  }
}
