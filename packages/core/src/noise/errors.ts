export type NoiseErrorCode = 'wrong-step' | 'bad-message' | 'decrypt-failed' | 'too-large' | 'bad-key' | 'nonce-exhausted';

export class NoiseError extends Error {
  readonly code: NoiseErrorCode;

  constructor(code: NoiseErrorCode, message: string) {
    super(message);
    this.name = 'NoiseError';
    this.code = code;
  }
}
