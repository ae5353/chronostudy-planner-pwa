// tests/test-sync.mjs — Comprehensive Unit Tests for ChronoStudy Sync Engine & Conflict Resolution
import { strict as assert } from 'node:assert';

// Mock localStorage for Node test environment
global.localStorage = {
  data: {},
  getItem(k) { return this.data[k] || null; },
  setItem(k, v) { this.data[k] = String(v); },
  removeItem(k) { delete this.data[k]; },
  clear() { this.data = {}; }
};

const { store, Store } = await import('../src/store.js');

console.log('Testing ChronoStudy Cloud Synchronization & Conflict Resolution Engine...\n');

// 1. Outbox & Unsynced Entity Tracking
const task1 = store.addTask({
  title: 'Local Phone Task (Offline)',
  subject: 'Circuit Analysis',
  targetMinutes: 45
});
assert(task1 && task1.id, 'Task must be created');
assert.equal(task1.synced, false, 'New local task must start as unsynced');
assert(task1.updatedAt, 'Task must carry an updatedAt timestamp');

const unsynced = store.getUnsyncedChanges();
assert(unsynced.hasChanges, 'Store must report unsynced changes');
assert(unsynced.tasks.some(t => t.id === task1.id), 'Task1 must be in unsynced tasks queue');
console.log('✔ Local-first outbox tracking verified.');

// 2. Mark Synced Acknowledgment
const syncTime = new Date().toISOString();
store.markRecordsSynced(syncTime);
const postSync = store.getUnsyncedChanges();
assert.equal(postSync.hasChanges, false, 'Unsynced changes must be cleared after acknowledgment');
assert.equal(store.getState().sync.status, 'synced', 'Sync status should be marked as synced');
assert.equal(store.getState().sync.lastSyncedAt, syncTime, 'lastSyncedAt must match sync timestamp');
console.log('✔ Sync acknowledgment & status tracking verified.');

// 3. Safety Backup Snapshots (Zero Data Loss Protection)
store.createSafetyBackup();
const savedSnapshot = global.localStorage.getItem('chronostudy_pre_sync_backup');
assert(savedSnapshot, 'Pre-sync safety backup snapshot must be stored in localStorage');
const parsedSnapshot = JSON.parse(savedSnapshot);
assert(parsedSnapshot.state && parsedSnapshot.backupAt, 'Snapshot must contain valid state & timestamp');

// Modify state and test restore
store.addTask({ title: 'Temporary Corrupt Task' });
const restoreRes = store.restoreSafetyBackup();
assert(restoreRes.success, 'Restore safety backup must succeed');
assert(!store.getState().tasks.some(t => t.title === 'Temporary Corrupt Task'), 'Restored state must not contain corrupt task');
console.log('✔ Pre-sync safety snapshot creation and rollback verified.');

// 4. Additive Study Session Merging (Zero loss across multiple devices)
const initialSessionCount = store.getState().sessions.length;
const remoteSessionId = 'sess-device-laptop-' + Date.now();
const remotePayload = {
  version: 12,
  sessions: [
    {
      id: remoteSessionId,
      subject: 'Data Structures',
      topic: 'Binary Search Tree Balancing on Laptop',
      durationSec: 3600,
      startTime: '2026-11-10T14:00:00.000Z',
      endTime: '2026-11-10T15:00:00.000Z',
      notes: 'Completed AVL rotations',
      createdAt: '2026-11-10T15:00:00.000Z',
      updatedAt: '2026-11-10T15:00:00.000Z'
    }
  ],
  tasks: []
};

const mergeResult = store.mergeRemoteState(remotePayload);
assert(mergeResult.success, 'Remote merge must succeed');
const mergedSessions = store.getState().sessions;
assert.equal(mergedSessions.length, initialSessionCount + 1, 'Remote session must be appended');
assert(mergedSessions.some(s => s.id === remoteSessionId), 'Remote session must exist in store');

// Test idempotency: syncing the same remote session again must NOT create duplicates
store.mergeRemoteState(remotePayload);
assert.equal(store.getState().sessions.length, initialSessionCount + 1, 'Duplicate session must not be created on second sync');
console.log('✔ Additive & idempotent session merging verified (zero session loss).');

// 5. Deterministic Task Conflict Resolution (Last-Write-Wins per record)
// Scenario: Device A has an existing task
const conflictTask = store.addTask({
  title: 'Circuit Analysis Problem Set 4',
  subject: 'Circuit Analysis',
  targetMinutes: 60
});
const localTimestamp = conflictTask.updatedAt;

// Simulate Remote Device B having modified the same task 10 minutes later with completion
const futureTime = new Date(new Date(localTimestamp).getTime() + 600000).toISOString();
const remoteTaskPayload = {
  version: 12,
  tasks: [
    {
      ...conflictTask,
      completed: true,
      completedAt: futureTime,
      updatedAt: futureTime
    }
  ]
};

store.mergeRemoteState(remoteTaskPayload);
const resolvedTask = store.getState().tasks.find(t => t.id === conflictTask.id);
assert.equal(resolvedTask.completed, true, 'Remote newer update must win conflict');
assert.equal(resolvedTask.updatedAt, futureTime, 'Task timestamp must be updated to remote');

// Simulate Remote Device having older update — Local must be preserved
const olderTime = new Date(new Date(localTimestamp).getTime() - 600000).toISOString();
const staleRemotePayload = {
  version: 12,
  tasks: [
    {
      ...conflictTask,
      title: 'Stale Overwrite Attempt',
      completed: false,
      updatedAt: olderTime
    }
  ]
};
store.mergeRemoteState(staleRemotePayload);
const keptTask = store.getState().tasks.find(t => t.id === conflictTask.id);
assert.equal(keptTask.title, 'Circuit Analysis Problem Set 4', 'Local newer state must NOT be overwritten by stale remote update');
console.log('✔ Deterministic Last-Write-Wins task conflict resolution verified.');

// 6. Schema Sanitization & Migration Safety
const legacyV10State = {
  version: 10,
  subjects: [
    { id: 'sub-legacy', name: 'Legacy Subject', color: '#ff0000' }
  ],
  tasks: [
    { id: 'task-legacy', title: 'Legacy Task' }
  ]
};

const migratedState = store.sanitizeState(legacyV10State);
assert.equal(migratedState.version, 12, 'Version must be migrated to 12');
assert(migratedState.sync, 'Sync configuration must be initialized');
assert(migratedState.tasks.find(t => t.id === 'task-legacy').updatedAt, 'Legacy task must receive updatedAt timestamp');
assert(migratedState.subjects.some(s => s.name.includes('Circuit Analysis')), 'Authentic subjects must be preserved');
console.log('✔ Forward schema migration safety verified.');

// 7. Deleted Task Tombstone Protection (Prevent resurrection from remote payloads)
const toDeleteTask = store.addTask({ title: 'Task To Be Deleted Forever', targetMinutes: 30 });
const delId = toDeleteTask.id;
assert(store.getState().tasks.some(t => t.id === delId), 'Task must exist before deletion');

store.deleteTask(delId);
assert(!store.getState().tasks.some(t => t.id === delId), 'Task must be removed locally');
assert(store.getState().deletedTaskIds[delId], 'Tombstone must be recorded in deletedTaskIds');

// Simulate incoming remote payload that still contains the deleted task
const resurrectionAttemptPayload = {
  version: 12,
  tasks: [
    { id: delId, title: 'Task To Be Deleted Forever', updatedAt: toDeleteTask.createdAt }
  ]
};
store.mergeRemoteState(resurrectionAttemptPayload);
assert(!store.getState().tasks.some(t => t.id === delId), 'Deleted task must NEVER be resurrected by remote payload');
console.log('✔ Task deletion tombstone engine verified (zero resurrection).');

// 8. Theme / Settings Persistence Across Cloud Sync & Refresh
store.updateSettings({ theme: 'bibliotheca' });
assert.equal(store.getState().settings.theme, 'bibliotheca');
assert(store.getState().settings.updatedAt, 'Settings update must stamp updatedAt');

// Stale remote payload with older settings must NOT overwrite the newly chosen theme
store.mergeRemoteState({
  version: 12,
  settings: {
    theme: 'slate',
    updatedAt: new Date(Date.now() - 60000).toISOString()
  }
});
assert.equal(store.getState().settings.theme, 'bibliotheca', 'Stale remote theme must NOT overwrite newer local theme');

// Verify persisted localStorage value survives reload
const reloadedFromDisk = store.sanitizeState(store.loadState());
assert.equal(reloadedFromDisk.settings.theme, 'bibliotheca', 'New theme must remain persisted in localStorage for page refresh');

// Newer remote settings MUST update local theme
store.mergeRemoteState({
  version: 12,
  settings: {
    theme: 'oxford',
    updatedAt: new Date(Date.now() + 60000).toISOString()
  }
});
assert.equal(store.getState().settings.theme, 'oxford', 'Newer remote settings must update local theme');
console.log('✔ Theme & settings Last-Write-Wins persistence across sync and refresh verified.');

// 9. Fresh device seed subjects & weekly events must NEVER overwrite edited cloud records on first sync
localStorage.clear();
const freshDeviceStore = new Store();
const freshSub = freshDeviceStore.getState().subjects.find((s) => s.id === 'sub-ihya');
const freshEv = freshDeviceStore.getState().weeklyEvents.find((e) => e.id === 'wevent-ihya');
assert.equal(freshSub.updatedAt, '2020-01-01T00:00:00.000Z', 'Seed subject must use ancient epoch updatedAt, not current boot time');
assert.equal(freshEv.updatedAt, '2020-01-01T00:00:00.000Z', 'Seed weeklyEvent must use ancient epoch updatedAt, not current boot time');

freshDeviceStore.mergeRemoteState({
  version: 12,
  subjects: [
    {
      ...freshSub,
      name: 'Kitap Tahlili',
      updatedAt: '2026-12-01T10:00:00.000Z'
    }
  ],
  weeklyEvents: [
    {
      ...freshEv,
      title: 'Kitap Tahlili',
      day: 2,
      updatedAt: '2026-12-01T10:00:00.000Z'
    }
  ]
});
const mergedSub = freshDeviceStore.getState().subjects.find((s) => s.id === 'sub-ihya');
const mergedEv = freshDeviceStore.getState().weeklyEvents.find((e) => e.id === 'wevent-ihya');
assert.equal(mergedSub.name, 'Kitap Tahlili', 'Remote edited subject must win over fresh-device seed default');
assert.equal(mergedEv.day, 2, 'Remote rearranged weeklyEvent day must win over fresh-device Thursday seed default');
assert.equal(mergedEv.title, 'Kitap Tahlili', 'Remote edited weeklyEvent title must win over fresh-device seed default');

// Also verify renaming a seed category tombstones the old name so a fresh device cannot resurrect it
freshDeviceStore.renameCategory('Kardeşlik ve İhya', 'Kitap Tahlili');
assert.ok(freshDeviceStore.getState().deletedGroups['Kardeşlik ve İhya'], 'Renamed category old name must be tombstoned in deletedGroups');
const device2 = new Store();
device2.mergeRemoteState(freshDeviceStore.getSyncPayload());
assert.equal(device2.getState().groups.includes('Kardeşlik ve İhya'), false, 'Renamed old seed category must not resurrect on fresh device');
assert.equal(device2.getState().groups.includes('Kitap Tahlili'), true, 'Renamed new category must appear on fresh device');
console.log('✔ Fresh-device seed defaults never overwrite edited cloud subjects, weekly events, or renamed categories.');

console.log('\nAll Cloud Synchronization & Conflict Resolution tests passed successfully! 🚀');
