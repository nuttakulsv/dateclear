# Contributing

Report a reproducible problem or propose a focused improvement in an issue.
Use synthetic dates and remove private document details.

Use Node.js 24. Run `npm ci`, `npm run typecheck`, and
`npm test -- --maxWorkers=4` before opening a pull request.
Keep runtime dependencies limited to Hono. Add tests for calendar and parsing
changes. Use `.ts` import paths and syntax supported by Node's type stripping.
Update the endpoint reference and OpenAPI document when behavior changes.

Contributions are licensed under the MIT License.
