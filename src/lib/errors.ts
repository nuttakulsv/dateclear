export const batchLimit = 100;
export const dateTextLimit = 96;

export class InputError extends Error {
  code: string;
  field?: string;
  status: 400 | 413 | 415 | 422;

  constructor(code: string, message: string, field?: string, status: 400 | 413 | 415 | 422 = 400) {
    super(message);
    this.code = code;
    this.field = field;
    this.status = status;
  }
}

export function stringInput(value: unknown, field: string, max = 200): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new InputError(
      'INVALID_INPUT',
      `${field} must be a nonempty string of at most ${max} characters.`,
      field,
    );
  }
  return value.trim();
}

export const errorDocs = 'https://dateclear.nuttakul-sv.workers.dev/#errors';

export function errorDetail(
  code: string,
  message: string,
  field: string | null = null,
  pointer: string | null = field,
) {
  return { code, message, field, pointer, docs: errorDocs };
}

export function bodyPointer(field?: string, literal = false) {
  if (field === undefined) return null;
  const index = !literal && /^texts\[(\d+)\]$/.exec(field);
  if (index) return '/texts/' + index[1];
  return '/' + field.replace(/~/g, '~0').replace(/\//g, '~1');
}
