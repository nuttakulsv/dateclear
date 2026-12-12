const decimal = /\p{Nd}/u;

export function normalizeDigits(text: string): string {
  return text.replace(/\p{Cf}/gu, '').replace(/\p{Nd}/gu, digit => {
    if (digit <= '9') return digit;
    // Unicode decimal runs are groups of ten. Adjacent sets, such as
    // mathematical styles, also start with a zero every ten code points.
    const code = digit.codePointAt(0)!;
    let first = code;
    while (decimal.test(String.fromCodePoint(first - 1))) first--;
    return String((code - first) % 10);
  });
}

export const fold = (value: string): string =>
  normalizeDigits(value)
    .toLowerCase()
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,،/\-]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

export const clean = (s: string) =>
  normalizeDigits(s)
    .toLowerCase()
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .replace(/\s+/gu, ' ');
