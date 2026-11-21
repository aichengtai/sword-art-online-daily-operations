// Completed habits belong to the local day/period in which they started.
export function completedActivityInPeriod(
  task: { status: string; startedAt: string },
  period: { start: Date; end: Date },
) {
  const start = Date.parse(task.startedAt);
  return task.status === 'completed' && start >= +period.start && start < +period.end;
}
