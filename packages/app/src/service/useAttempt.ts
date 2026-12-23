// One thing asked of the service at a time, and what went wrong with it.
import { useCallback, useState } from 'react';
import { problemOf, type Problem } from './api.ts';

export function useAttempt() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const attempt = useCallback(async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (failure) {
      console.warn(failure);
      setProblem(problemOf(failure));
    }
    setBusy(false);
  }, []);
  return { busy, problem, attempt, clear: () => setProblem(null) };
}
