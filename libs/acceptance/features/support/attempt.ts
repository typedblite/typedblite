import type { PromiseAction } from '@cucumber/screenplay';

import type { StoresWorld } from './world.js';

/**
 * Try an action and **remember what happened** on the world, so a scenario can say the store accepted a request or refused it,
 * and why. A refusal is the domain's answer (a duplicate, a malformed document), not a failure of the test, so it is kept
 * and not thrown: a `Then` that expects acceptance asserts there was none.
 */
export const attempt =
  <Answer>(action: PromiseAction<Answer, StoresWorld>): PromiseAction<void, StoresWorld> =>
  async (actor) => {
    actor.world.answer = undefined;
    actor.world.refusal = undefined;
    try {
      actor.world.answer = await action(actor);
    } catch (error) {
      actor.world.refusal = error;
    }
  };
