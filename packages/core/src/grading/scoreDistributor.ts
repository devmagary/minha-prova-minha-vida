export type ExamGradingMode = "target_auto" | "free_sum";

export interface ScoreItemInput {
  id: string;
  points: number;
  locked: boolean;
}

export interface ScoreDistributionInput {
  targetTotal: number;
  items: ScoreItemInput[];
  mode: ExamGradingMode;
  step?: number;
}

export interface ScoreDistributionResult {
  status: "ok" | "overflow" | "all_locked_mismatch";
  mode: ExamGradingMode;
  targetTotal: number;
  currentTotal: number;
  delta: number;
  overflowBy: number;
  items: ScoreItemInput[];
}

function toCents(value: number): number {
  return Math.round(value * 100);
}

function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

export function distributeExamScores(
  input: ScoreDistributionInput,
): ScoreDistributionResult {
  const targetCents = Math.max(0, toCents(input.targetTotal));
  const stepCents = Math.max(1, toCents(input.step ?? 0.01));

  if (input.items.length === 0) {
    return {
      status: "ok",
      mode: input.mode,
      targetTotal: fromCents(targetCents),
      currentTotal: 0,
      delta: fromCents(targetCents),
      overflowBy: 0,
      items: [],
    };
  }

  if (input.mode === "free_sum") {
    const normalized = input.items.map((item) => ({
      ...item,
      points: fromCents(Math.max(0, toCents(item.points))),
    }));
    const currentCents = normalized.reduce((acc, item) => acc + toCents(item.points), 0);
    return {
      status: "ok",
      mode: "free_sum",
      targetTotal: fromCents(targetCents),
      currentTotal: fromCents(currentCents),
      delta: fromCents(targetCents - currentCents),
      overflowBy: Math.max(0, fromCents(currentCents - targetCents)),
      items: normalized,
    };
  }

  const lockedItems = input.items.filter((item) => item.locked);
  const unlockedItems = input.items.filter((item) => !item.locked);
  const lockedCents = lockedItems.reduce(
    (acc, item) => acc + Math.max(0, toCents(item.points)),
    0,
  );

  if (lockedCents > targetCents) {
    const preserved = input.items.map((item) => ({
      ...item,
      points: item.locked ? fromCents(Math.max(0, toCents(item.points))) : 0,
    }));
    return {
      status: "overflow",
      mode: "target_auto",
      targetTotal: fromCents(targetCents),
      currentTotal: fromCents(lockedCents),
      delta: fromCents(targetCents - lockedCents),
      overflowBy: fromCents(lockedCents - targetCents),
      items: preserved,
    };
  }

  if (unlockedItems.length === 0) {
    const preserved = input.items.map((item) => ({
      ...item,
      points: fromCents(Math.max(0, toCents(item.points))),
    }));
    return {
      status: lockedCents === targetCents ? "ok" : "all_locked_mismatch",
      mode: "target_auto",
      targetTotal: fromCents(targetCents),
      currentTotal: fromCents(lockedCents),
      delta: fromCents(targetCents - lockedCents),
      overflowBy: 0,
      items: preserved,
    };
  }

  const remainingCents = targetCents - lockedCents;
  const count = unlockedItems.length;
  const unlockedMap = new Map<string, number>();

  if (stepCents > 1 && remainingCents % stepCents === 0) {
    const totalSteps = remainingCents / stepCents;
    const baseSteps = Math.floor(totalSteps / count);
    const extraSteps = totalSteps % count;
    unlockedItems.forEach((item, index) => {
      const stepsForItem = baseSteps + (index < extraSteps ? 1 : 0);
      unlockedMap.set(item.id, stepsForItem * stepCents);
    });
  } else {
    const baseCents = Math.floor(remainingCents / count);
    const extraCents = remainingCents % count;
    unlockedItems.forEach((item, index) => {
      const centsForItem = baseCents + (index < extraCents ? 1 : 0);
      unlockedMap.set(item.id, centsForItem);
    });
  }

  const updated = input.items.map((item) => {
    const cents = item.locked
      ? Math.max(0, toCents(item.points))
      : (unlockedMap.get(item.id) ?? 0);
    return {
      ...item,
      points: fromCents(cents),
    };
  });

  const currentCents = updated.reduce((acc, item) => acc + toCents(item.points), 0);

  return {
    status: "ok",
    mode: "target_auto",
    targetTotal: fromCents(targetCents),
    currentTotal: fromCents(currentCents),
    delta: fromCents(targetCents - currentCents),
    overflowBy: 0,
    items: updated,
  };
}
