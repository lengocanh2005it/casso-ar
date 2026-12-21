// Port for the backoff between Copilot tool retries. The real provider sleeps;
// unit tests and eval runs inject a no-op so retries stay fast and
// deterministic. A Symbol token keeps Nest from trying to resolve a bare
// function type (`Function`) as a provider.
export const COPILOT_TOOL_RETRY_DELAY = Symbol('COPILOT_TOOL_RETRY_DELAY');

export type CopilotToolRetryDelay = (ms: number) => Promise<void>;

export const defaultCopilotToolRetryDelay: CopilotToolRetryDelay = (ms) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
