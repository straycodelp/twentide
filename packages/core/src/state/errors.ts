export type StateErrorCode =
  | 'schema' // a fact written against a newer state schema
  | 'order' // a fact that does not follow the one before
  | 'malformed'; // a fact whose fields contradict each other

export class StateError extends Error {
  override readonly name = 'StateError';
  readonly code: StateErrorCode;

  constructor(code: StateErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
