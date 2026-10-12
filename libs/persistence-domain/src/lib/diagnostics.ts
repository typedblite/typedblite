/**
 * Execution-diagnostic vocabulary for persistence ports — ADR-021.
 *
 * 🔴 **A structural view, declared here rather than imported.** The engine reports LSP-shaped
 * `Diagnostic`s and ADR-021 Decision 6 says it must not invent a type. This is not a second type:
 * it is the narrowest shape a *port* needs, and the engine's `Diagnostic` satisfies it
 * structurally. The alternative — a domain library importing `vscode-languageserver` — points the
 * Dependency Rule outward for the sake of a data shape, which is exactly what the rule forbids.
 *
 * It lives beside `sync.ts` and `repository.ts` because it is cross-context persistence vocabulary:
 * any TypeDBLite-backed repository can report these, not only the one that does first.
 */

export interface DiagnosticPosition {
  readonly line: number;
  readonly character: number;
}

export interface DiagnosticRange {
  readonly start: DiagnosticPosition;
  readonly end: DiagnosticPosition;
}

/** LSP severities: 1 Error, 2 Warning, 3 Information, 4 Hint. */
export type DiagnosticSeverityCode = 1 | 2 | 3 | 4;

export interface ExecutionDiagnostic {
  readonly range: DiagnosticRange;
  readonly severity?: DiagnosticSeverityCode;
  readonly code?: string | number;
  readonly message: string;
  readonly source?: string;
}
