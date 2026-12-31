// Loads the stories into the engine, keeps the simulator running and answers each step.
import { useEffect, useState } from 'react';
import type { Stats, TraceResult } from '../engine/types.ts';
import { useBackend, type BackendFactory } from '../engine/useBackend.ts';
import { ASHA_REPORTS, DEMO_ACCOUNTS, DEMO_RATE, type Question } from './script.ts';

export function useDemoEngine(createBackend: BackendFactory | undefined, question: Question | null) {
  const { backend, retry } = useBackend(createBackend);
  const [stats, setStats] = useState<Stats | null>(null);
  const [story, setStory] = useState<TraceResult | null>(null);
  const [answer, setAnswer] = useState<{ key: string; result: TraceResult & { micros: number } } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!backend) return;
    let current = true;
    setFailed(false);
    setStory(null);
    const off = backend.onStats(setStats);
    void (async () => {
      try {
        await backend.runScenario('asha', 0);
        await backend.runScenario('ring', 0);
        const whole = await backend.trace({ rule: 'victims_first', reports: ASHA_REPORTS });
        if (!current) return;
        setStory(whole);
        await backend.startSim({ rate: DEMO_RATE, accounts: DEMO_ACCOUNTS, seed: 42 });
      } catch {
        if (current) setFailed(true);
      }
    })();
    return () => {
      current = false;
      off();
    };
  }, [backend]);

  const key = question ? `${question.rule}-${question.reports.join()}-${question.asOf ?? 'all'}` : '';
  useEffect(() => {
    if (!backend || !story || !question) return;
    let current = true;
    backend
      .trace({ rule: question.rule, reports: question.reports, asOf: question.asOf })
      .then((result) => current && setAnswer({ key, result }))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
    // `key` stands for the question.
  }, [backend, story, key]);

  // The last answer stays on screen until the next one arrives, so the picture doesn't blink.
  const sameStory = answer && question && answer.result.reports.length === question.reports.length;
  return {
    stats,
    story,
    result: question && sameStory ? answer.result : null,
    fresh: answer?.key === key,
    failed,
    retry,
  };
}
