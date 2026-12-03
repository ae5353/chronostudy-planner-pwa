// tests/test-recurring-delete.mjs — Verifies recurring task single-occurrence skip, future-series cutoff, and orphaned auto-generated cleanup
import assert from 'node:assert/strict';
import { Store } from '../src/store.js';
import { ensureRecurringTaskOccurrences } from '../src/domain/recurrence.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, val) { map.set(key, String(val)); },
    removeItem(key) { map.delete(key); },
    clear() { map.clear(); }
  };
}

globalThis.localStorage = createMemoryStorage();
globalThis.window = {
  dispatchEvent() {},
  addEventListener() {}
};

// 1. Delete single occurrence (current week) vs projected future week
{
  globalThis.localStorage.clear();
  const s = new Store();
  const pastDone = {
    id: 'task-w-past',
    title: 'Weekly Seminar',
    subject: 'Philosophy',
    dueDate: '2026-11-24',
    recurrence: 'weekly',
    completed: true,
    completedAt: '2026-11-24T16:00:00.000Z',
    completedDates: { '2026-11-24': '2026-11-24T16:00:00.000Z' },
    timeSpentSec: 3600,
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-24T16:00:00.000Z'
  };
  const currentActive = {
    id: 'task-w-cur',
    title: 'Weekly Seminar',
    subject: 'Philosophy',
    dueDate: '2026-12-01',
    recurrence: 'weekly',
    parentRecurringId: 'task-w-past',
    completed: false,
    completedDates: { '2026-11-24': '2026-11-24T16:00:00.000Z' },
    timeSpentSec: 0,
    createdAt: '2026-11-24T16:00:00.000Z',
    updatedAt: '2026-11-24T16:00:00.000Z'
  };
  s.state.tasks = [currentActive, pastDone];
  s.state.sessions = [{
    id: 'sess-w-1',
    taskId: 'task-w-past',
    subject: 'Philosophy',
    topic: 'Weekly Seminar',
    durationSec: 3600,
    startTime: '2026-11-24T15:00:00.000Z',
    endTime: '2026-11-24T16:00:00.000Z'
  }];

  // Delete ONLY Dec 1 occurrence
  s.deleteTask('task-w-cur', { scope: 'single', dateStr: '2026-12-01' });

  const active = s.state.tasks.find((t) => !t.completed);
  assert.ok(active, 'Active weekly task should remain for upcoming weeks');
  assert.equal(active.dueDate, '2026-12-08', 'Single-occurrence delete should advance dueDate to next week');
  assert.equal(s.doesTaskOccurOnDate(active, '2026-12-01'), false, 'Skipped date Dec 1 must not occur');
  assert.equal(s.doesTaskOccurOnDate(active, '2026-12-08'), true, 'Next week Dec 8 must still occur');
  assert.equal(s.doesTaskOccurOnDate(active, '2026-12-15'), true, 'Dec 15 must still occur');

  // Now delete ONLY projected future date Dec 15
  s.deleteTask(active.id, { scope: 'single', dateStr: '2026-12-15' });
  assert.equal(s.doesTaskOccurOnDate(active, '2026-12-08'), true, 'Dec 8 must still occur');
  assert.equal(s.doesTaskOccurOnDate(active, '2026-12-15'), false, 'Skipped future date Dec 15 must not occur');
  assert.equal(s.doesTaskOccurOnDate(active, '2026-12-22'), true, 'Dec 22 must still occur');

  // Past completed record & session stay untouched
  const keptPast = s.state.tasks.find((t) => t.id === 'task-w-past');
  assert.ok(keptPast && keptPast.completed && keptPast.timeSpentSec === 3600, 'Past completed record must stay intact');
  assert.equal(s.state.sessions.length, 1, 'Past study session must stay intact');
}

// 2. Delete this & all upcoming preserves past completed records & study logs, stops all future occurrences
{
  globalThis.localStorage.clear();
  const s = new Store();
  s.state.tasks = [
    {
      id: 'task-s-dec1',
      title: 'French Weekly Reading',
      subject: 'Français',
      dueDate: '2026-12-01',
      recurrence: 'weekly',
      parentRecurringId: 'task-s-nov17',
      completed: false,
      completedDates: {},
      timeSpentSec: 0,
      createdAt: '2026-11-24T12:00:00.000Z',
      updatedAt: '2026-11-24T12:00:00.000Z'
    },
    {
      id: 'task-s-nov24',
      title: 'French Weekly Reading',
      subject: 'Français',
      dueDate: '2026-11-24',
      recurrence: 'weekly',
      parentRecurringId: 'task-s-nov17',
      completed: true,
      completedAt: '2026-11-24T18:00:00.000Z',
      completedDates: { '2026-11-24': '2026-11-24T18:00:00.000Z' },
      timeSpentSec: 1800,
      createdAt: '2026-11-17T18:00:00.000Z',
      updatedAt: '2026-11-24T18:00:00.000Z'
    },
    {
      id: 'task-s-nov17',
      title: 'French Weekly Reading',
      subject: 'Français',
      dueDate: '2026-11-17',
      recurrence: 'weekly',
      completed: true,
      completedAt: '2026-11-17T18:00:00.000Z',
      completedDates: { '2026-11-17': '2026-11-17T18:00:00.000Z' },
      timeSpentSec: 3600,
      createdAt: '2026-11-10T10:00:00.000Z',
      updatedAt: '2026-11-17T18:00:00.000Z'
    }
  ];
  s.state.sessions = [
    { id: 'sess-1', taskId: 'task-s-nov17', subject: 'Français', topic: 'French Weekly Reading', durationSec: 3600, startTime: '2026-11-17T17:00:00.000Z', endTime: '2026-11-17T18:00:00.000Z' },
    { id: 'sess-2', taskId: 'task-s-nov24', subject: 'Français', topic: 'French Weekly Reading', durationSec: 1800, startTime: '2026-11-24T17:30:00.000Z', endTime: '2026-11-24T18:00:00.000Z' }
  ];

  s.deleteTask('task-s-dec1', { scope: 'future', dateStr: '2026-12-01' });

  assert.equal(s.state.tasks.some((t) => t.id === 'task-s-dec1'), false, 'Dec 1 uncompleted task should be deleted');
  assert.ok(s.state.deletedTaskIds['task-s-dec1'], 'Dec 1 task should be tombstoned');
  assert.equal(s.state.tasks.length, 2, 'Both past completed records should remain');
  assert.equal(s.state.sessions.length, 2, 'Both past study sessions should remain');

  // Neither past record should project onto Dec 1 or Dec 8
  for (const t of s.state.tasks) {
    assert.equal(s.doesTaskOccurOnDate(t, '2026-12-01'), false);
    assert.equal(s.doesTaskOccurOnDate(t, '2026-12-08'), false);
  }
  assert.equal(ensureRecurringTaskOccurrences(s.state), false, 'No future occurrences should respawn after series cutoff');
}

// 3. Delete this & all upcoming starting at a future projected date keeps earlier uncompleted week but stops later weeks
{
  globalThis.localStorage.clear();
  const s = new Store();
  s.state.tasks = [{
    id: 'task-fut-cut',
    title: 'Lab Prep',
    subject: 'Physics',
    dueDate: '2026-12-08',
    recurrence: 'weekly',
    completed: false,
    completedDates: {},
    timeSpentSec: 0,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z'
  }];

  s.deleteTask('task-fut-cut', { scope: 'future', dateStr: '2026-12-15' });
  const t = s.state.tasks.find((x) => x.id === 'task-fut-cut');
  assert.ok(t, 'Dec 8 task should remain');
  assert.equal(t.recurrenceEndDate, '2026-12-14');
  assert.equal(s.doesTaskOccurOnDate(t, '2026-12-08'), true, 'Dec 8 should still occur');
  assert.equal(s.doesTaskOccurOnDate(t, '2026-12-15'), false, 'Dec 15 should be cut off');
  assert.equal(s.doesTaskOccurOnDate(t, '2026-12-22'), false, 'Dec 22 should be cut off');

  // Completing Dec 8 must NOT spawn Dec 15 because recurrenceEndDate is Dec 14
  s.toggleTask('task-fut-cut');
  assert.equal(s.state.tasks.length, 1, 'Completing final week before recurrenceEndDate must not spawn a next occurrence');
}

// 4. Orphaned autoGenerated uncompleted task cleanup (exact "French for Reading Chapter 4" scenario)
{
  globalThis.localStorage.clear();
  const s = new Store();
  s.state.tasks = [
    {
      id: 'task-occ-task-1794566278680-5ke1-2026-12-01',
      title: 'French for Reading Chapter 4',
      subject: 'Français',
      dueDate: '2026-12-01',
      recurrence: 'weekly',
      parentRecurringId: 'task-1794566278680-5ke1',
      autoGenerated: true,
      completed: false,
      completedDates: {},
      timeSpentSec: 0,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z'
    },
    {
      id: 'task-1794566278680-5ke1',
      title: 'French for Reading Chapter 4',
      subject: 'Français',
      dueDate: '2026-11-17',
      recurrence: 'weekly',
      autoGenerated: false,
      completed: true,
      completedAt: '2026-11-18T21:22:28.556Z',
      completedDates: { '2026-11-17': '2026-11-29T21:45:25.729Z' },
      timeSpentSec: 7726,
      createdAt: '2026-11-13T10:37:58.680Z',
      updatedAt: '2026-11-29T21:45:25.729Z'
    },
    // Active series with a manual uncompleted task MUST NOT be pruned
    {
      id: 'task-occ-ch5-2026-11-30',
      title: 'French for reading chapter 5',
      subject: 'Français',
      dueDate: '2026-11-30',
      recurrence: 'weekly',
      autoGenerated: true,
      completed: false,
      completedDates: {},
      timeSpentSec: 0,
      createdAt: '2026-11-30T00:00:00.000Z',
      updatedAt: '2026-11-30T00:00:00.000Z'
    },
    {
      id: 'task-ch5-manual',
      title: 'French for reading chapter 5',
      subject: 'Français',
      dueDate: '2026-12-01',
      recurrence: 'weekly',
      autoGenerated: false,
      completed: false,
      completedDates: {},
      timeSpentSec: 0,
      createdAt: '2026-11-21T20:49:23.895Z',
      updatedAt: '2026-11-30T21:14:33.214Z'
    }
  ];
  s.state.sessions = [
    { id: 'sess-fr-1', taskId: 'task-1794566278680-5ke1', subject: 'Français', topic: 'French for Reading Chapter 4', durationSec: 7726, startTime: '2026-11-17T14:46:59.246Z', endTime: '2026-11-17T16:55:45.246Z' }
  ];

  s.reconcileTasksAndSessions(s.state);

  assert.equal(
    s.state.tasks.some((t) => t.id === 'task-occ-task-1794566278680-5ke1-2026-12-01'),
    false,
    'Orphaned autoGenerated Dec 1 French Ch 4 task should be pruned'
  );
  assert.ok(
    s.state.deletedTaskIds['task-occ-task-1794566278680-5ke1-2026-12-01'],
    'Pruned orphaned autoGenerated task must be tombstoned for sync'
  );
  const keptCh4 = s.state.tasks.find((t) => t.id === 'task-1794566278680-5ke1');
  assert.ok(keptCh4 && keptCh4.completed && keptCh4.timeSpentSec === 7726, 'Completed Nov 17 French Ch 4 record must remain intact');
  assert.equal(s.state.sessions.length, 1, 'Nov 17 study session must remain intact');
  assert.equal(
    s.state.tasks.some((t) => t.id === 'task-occ-ch5-2026-11-30'),
    true,
    'Active recurring series autoGenerated task must NOT be pruned'
  );
}

// 5. Sync merge preserves union of skippedDates across devices
{
  globalThis.localStorage.clear();
  const s = new Store();
  s.state.tasks = [{
    id: 'task-sync-skip',
    title: 'Weekly Review',
    subject: 'General',
    dueDate: '2026-12-01',
    recurrence: 'weekly',
    completed: false,
    completedDates: {},
    skippedDates: { '2026-12-08': '2026-12-03T10:00:00.000Z' },
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-03T10:00:00.000Z'
  }];
  s.mergeRemoteState({
    tasks: [{
      id: 'task-sync-skip',
      title: 'Weekly Review',
      subject: 'General',
      dueDate: '2026-12-01',
      recurrence: 'weekly',
      completed: false,
      completedDates: {},
      skippedDates: { '2026-12-15': '2026-12-03T11:00:00.000Z' },
      createdAt: '2026-12-01T09:00:00.000Z',
      updatedAt: '2026-12-03T11:00:00.000Z'
    }]
  });
  const merged = s.state.tasks.find((t) => t.id === 'task-sync-skip');
  assert.ok(merged.skippedDates['2026-12-08'] && merged.skippedDates['2026-12-15'], 'Both skippedDates must survive 3-way sync merge');
}

console.log('PASS: All recurring task deletion & orphan cleanup tests succeeded.');
