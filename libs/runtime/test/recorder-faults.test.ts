import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import assert from 'node:assert/strict';

import { StepRecorder, SelfCheckingRecorder } from '../src/recorder.js';
import type { BlockInfo, FrameInfo, StageInfo, StepInfo, StepServices, ValueInfo } from '../src/step-hook.js';

/**
 * 🔴 A recorder must never throw into the engine: a report it cannot place is counted as a fault and the statement
 * carries on (ADR-014). These feed the hook events in an order the engine never sends, and check that each is counted,
 * none escapes, and `SelfCheckingRecorder` says so once on stderr.
 */
const FRAME: FrameInfo = { kind: 'statement', name: 'statement' };
const STAGE: StageInfo = { index: 0, kind: 'match', writes: false, scope: [] };
const BLOCK: BlockInfo = { kind: 'match' };
const STEP: StepInfo = { name: 'thing $p', kind: 'thing', ranges: [] };
const VALUE: ValueInfo = { kind: 'comparison', name: '$a > 1' };
const SERVICES: StepServices = { describe: () => ({ iid: '0x1e0000000000000001', type: '', relation: false, attributes: [] }) };

describe('StepRecorder faults', () => {
  it('counts a stage, a block, a step and a value reported out of place, and throws on none', () => {
    const recorder = new StepRecorder();
    recorder.attached(SERVICES);
    recorder.stageStart(STAGE, []);
    recorder.blockStart(BLOCK, {});
    recorder.stepStart(STEP, 0);
    recorder.valueCompared(VALUE, true);
    recorder.valueBound(VALUE, 1, 1);
    recorder.stepEnd([]);
    recorder.blockEnd([]);
    recorder.stageEnd([]);
    recorder.frameEnd();
    assert.ok(recorder.faults >= 4, `faults: ${recorder.faults}`);
    assert.deepEqual(recorder.finish().frames, []);
  });

  it('counts a frame that starts inside a block', () => {
    const recorder = new StepRecorder();
    recorder.attached(SERVICES);
    recorder.frameStart(FRAME);
    recorder.stageStart(STAGE, []);
    recorder.blockStart(BLOCK, {});
    recorder.frameStart({ kind: 'fetch', name: 'fetch' });
    assert.equal(recorder.faults, 1);
  });
});

describe('SelfCheckingRecorder', () => {
  let errors: string[];
  beforeEach(() => {
    errors = [];
    vi.spyOn(console, 'error').mockImplementation((message: string) => void errors.push(message));
  });
  afterEach(() => vi.restoreAllMocks());

  it('says once, when a statement that finished left a fault, how many reports it could not place', () => {
    const recorder = new SelfCheckingRecorder();
    recorder.attached(SERVICES);
    recorder.frameStart(FRAME);
    recorder.stepStart(STEP, 0); // no block is open
    recorder.frameEnd();
    recorder.frameStart(FRAME); // the next statement rotates, and reports the last one
    recorder.stepStart(STEP, 0);
    recorder.frameEnd();
    recorder.frameStart(FRAME);
    assert.equal(errors.length, 1);
    assert.match(errors[0] as string, /could not place \d+ report/);
  });

  it('forwards a well-formed statement without a word', () => {
    const recorder = new SelfCheckingRecorder();
    recorder.attached(SERVICES);
    recorder.frameStart(FRAME);
    recorder.stageStart(STAGE, []);
    recorder.blockStart(BLOCK, {});
    recorder.stepStart(STEP, 0);
    recorder.valueCompared(VALUE, true);
    recorder.valueBound(VALUE, 1, 1);
    recorder.stepEnd([]);
    recorder.blockEnd([]);
    recorder.stageEnd([]);
    recorder.frameEnd();
    recorder.frameStart(FRAME);
    assert.deepEqual(errors, []);
  });
});
