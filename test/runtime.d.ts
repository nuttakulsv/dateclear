declare module 'node:fs' {
  export function readFileSync(path: URL, encoding: 'utf8'): string;
}

declare module 'node:child_process' {
  export function execFileSync(file: string, args: string[], options: { input: string; encoding: 'utf8' }): string;
}
