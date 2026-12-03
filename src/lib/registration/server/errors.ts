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
