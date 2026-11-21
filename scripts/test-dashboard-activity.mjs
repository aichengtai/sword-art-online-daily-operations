import assert from 'node:assert/strict';
import test from 'node:test';
import { completedActivityInPeriod } from '../app/lib/dashboard-activity.ts';

const day = (date) => ({ start: new Date(2026, 10, date), end: new Date(2026, 10, date + 1) });

test('a habit completed after midnight counts on its start day', () => {
  const task = {
    status: 'completed',
    startedAt: new Date(2026, 10, 21, 23, 30).toISOString(),
    completedAt: new Date(2026, 10, 22, 0, 15).toISOString(),
  };
  assert.equal(completedActivityInPeriod(task, day(21)), true);
  assert.equal(completedActivityInPeriod(task, day(22)), false);
});

test('period boundaries use start time and count each habit once', () => {
  const task = { status: 'completed', startedAt: new Date(2026, 10, 23).toISOString() };
  const week = { start: new Date(2026, 10, 16), end: new Date(2026, 10, 23) };
  assert.equal(completedActivityInPeriod(task, week), false);
  assert.equal(completedActivityInPeriod(task, day(23)), true);
  assert.equal(completedActivityInPeriod({ ...task, startedAt: week.start.toISOString() }, week), true);
});

test('unfinished habits and missing or invalid start times do not count', () => {
  for (const status of ['pending', 'inProgress']) {
    assert.equal(completedActivityInPeriod({ status, startedAt: day(21).start.toISOString() }, day(21)), false);
  }
  for (const startedAt of ['', 'invalid']) {
    assert.equal(completedActivityInPeriod({ status: 'completed', startedAt }, day(21)), false);
  }
});
