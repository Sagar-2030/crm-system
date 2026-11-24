import test from 'node:test';
import assert from 'node:assert/strict';
import { optimisticStageMove, rollbackStageMove } from './dealBoardState.js';

test('optimistically moves a deal and reflects the destination outcome', () => {
  const original = { _id: 'deal-1', title: 'Northstar', stage: { _id: 'stage-1' }, status: 'Open', probability: 20, version: 3 };
  const other = { _id: 'deal-2', title: 'Contoso', stage: { _id: 'stage-1' }, status: 'Open', probability: 20, version: 1 };
  const moved = optimisticStageMove([original, other], original._id, { _id: 'stage-won', outcome: 'won', probability: 100 });
  assert.equal(moved[0].stage._id, 'stage-won');
  assert.equal(moved[0].status, 'Won');
  assert.equal(moved[0].probability, 100);
  assert.equal(moved[0].version, 4);
  assert.equal(moved[1], other);
});

test('failed stage update restores that deal without overwriting another concurrent move', () => {
  const original = { _id: 'deal-1', stage: { _id: 'stage-1' }, status: 'Open', version: 1 };
  const concurrent = { _id: 'deal-2', stage: { _id: 'stage-3' }, status: 'Open', version: 2 };
  const optimistic = optimisticStageMove([original, { ...concurrent, stage: { _id: 'stage-1' } }], original._id, { _id: 'stage-2', outcome: 'open', probability: 40 });
  const withConcurrentChange = optimistic.map((deal) => deal._id === concurrent._id ? concurrent : deal);
  const rolledBack = rollbackStageMove(withConcurrentChange, original);
  assert.deepEqual(rolledBack[0], original);
  assert.deepEqual(rolledBack[1], concurrent);
});
