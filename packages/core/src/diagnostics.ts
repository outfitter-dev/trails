/**
 * Shared diagnostic vocabulary for governance-style findings.
 *
 * Runtime side-channel records and field-state reports can still define their
 * own shapes. This base exists for tools that report rule or check failures.
 */

/** Whether a diagnostic fails the check or only warns. */
export type DiagnosticSeverity = 'error' | 'warn';

/** Fields shared by diagnostics that report a failed check. */
export interface DiagnosticBase<TCode extends string = string> {
  readonly code?: TCode | undefined;
  readonly message: string;
  readonly severity: DiagnosticSeverity;
}

/** Fields shared by diagnostics that name the rule they came from. */
export interface RuleDiagnosticBase<
  TCode extends string = string,
  TRule extends string = string,
> extends DiagnosticBase<TCode> {
  readonly rule: TRule;
}
