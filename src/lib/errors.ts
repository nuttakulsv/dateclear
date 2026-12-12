export class InputError extends Error {
  code: string;
  field?: string;
  status: 400 | 413 | 422;

  constructor(code: string, message: string, field?: string, status: 400 | 413 | 422 = 400) {
    super(message);
    this.code = code;
    this.field = field;
    this.status = status;
  }
}

export function stringInput(value: unknown, field: string, max = 200): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new InputError('INVALID_INPUT', `${field} must be a nonempty string of at most ${max} characters.`, field);
  }
  return value.trim();
}
