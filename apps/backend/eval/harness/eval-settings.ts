// Defaults from the ticket: k >= 3 runs per scenario, with a fixed seed so a
// CI failure is reproducible locally. Override with EVAL_K / EVAL_SEED.
export function evalSettings(): { k: number; seed: string } {
  const parsedK = Number.parseInt(process.env.EVAL_K ?? '3', 10);
  return {
    k: Number.isFinite(parsedK) && parsedK >= 1 ? parsedK : 3,
    seed: process.env.EVAL_SEED ?? 'casso-copilot-eval-v1',
  };
}
