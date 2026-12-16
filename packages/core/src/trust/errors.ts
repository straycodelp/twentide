export type TrustErrorCode =
  | 'signature' // the signature does not verify
  | 'signer' // signed by a key that may not sign this object
  | 'campaign' // made for another campaign
  | 'counter' // a rotation that does not follow the one before
  | 'replaced' // a rotation from an authority another rotation already replaced
  | 'grant' // a grant carried by a rotation that the new authority did not sign
  | 'format'; // a body that is not what its kind requires

export class TrustError extends Error {
  override readonly name = 'TrustError';
  readonly code: TrustErrorCode;

  constructor(code: TrustErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
