/** Why a value could not be encoded, decoded or used as key material. */
export type EncodingErrorCode = 'not-json' | 'bad-utf8' | 'bad-base64url' | 'bad-key';

export class EncodingError extends Error {
  readonly code: EncodingErrorCode;

  constructor(code: EncodingErrorCode, message: string) {
    super(message);
    this.name = 'EncodingError';
    this.code = code;
  }
}
