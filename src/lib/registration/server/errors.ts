import 'server-only';

/** A unique key already exists (Postgres 23505): a username, or the same student in the same category. */
export class DuplicateError extends Error {
  constructor(message = 'duplicate') {
    super(message);
    this.name = 'DuplicateError';
  }
}

/** The environment or the database is not set up (missing variables, table, column or settings row): routes answer 503. */
export class NotSetUpError extends Error {
  constructor(message = 'not set up') {
    super(message);
    this.name = 'NotSetUpError';
  }
}

/** NotSetUpError, also from another copy of this module (the demo store is shared through globalThis; see http.ts). */
export function isNotSetUp(e: unknown): boolean {
  return e instanceof NotSetUpError || (e instanceof Error && e.name === 'NotSetUpError');
}

/** DuplicateError, also from another copy of this module. */
export function isDuplicate(e: unknown): boolean {
  return e instanceof DuplicateError || (e instanceof Error && e.name === 'DuplicateError');
}

/**
 * What a log line may say about a failure that does not stop the answer (the simulator fee date, a use row): the class
 * name of our own errors, else the message, which the stores build without a child's data or a code.
 */
export function errorCode(e: unknown): string {
  if (!(e instanceof Error)) return 'unknown error';
  return e.name !== 'Error' ? e.name : e.message.slice(0, 200);
}
