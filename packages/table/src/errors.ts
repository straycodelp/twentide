export type TableErrorCode =
  | 'closed' // the session was closed
  | 'stopped' // the table stopped after a failure and must be opened again from its log
  | 'storage' // a write failed or took too long
  | 'lease'; // the given lease does not start the next epoch

export class TableError extends Error {
  override readonly name = 'TableError';
  readonly code: TableErrorCode;

  constructor(code: TableErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}
