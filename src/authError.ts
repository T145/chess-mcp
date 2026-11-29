import { UserError } from './errors.js';

/** Authentication/authorization failure; REST maps this to 401 or 403. */
export class AuthError extends UserError {
  override readonly status: number;

  constructor(message: string, status: 401 | 403 = 401) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
  }
}
