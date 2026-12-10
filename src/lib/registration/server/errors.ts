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

/**
 * What a log line may say about a failure that does not stop the answer (the simulator fee date, a use row): the class
 * name of our own errors, else the message, which the stores build without a child's data or a code.
 */
export function errorCode(e: unknown): string {
  if (!(e instanceof Error)) return 'unknown error';
  return e.name !== 'Error' ? e.name : e.message.slice(0, 200);
}
