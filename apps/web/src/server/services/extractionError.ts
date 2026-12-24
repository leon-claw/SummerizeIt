import type { JobErrorCode } from '@summarizeit/shared';

export class ExtractionError extends Error {
  readonly code: JobErrorCode;

  constructor(code: JobErrorCode, message: string) {
    super(message);
    this.name = 'ExtractionError';
    this.code = code;
  }
}

export function getExtractionErrorCode(err: unknown): JobErrorCode {
  if (err instanceof ExtractionError) {
    return err.code;
  }
  return 'GENERIC';
}
