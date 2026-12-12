import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { deriveTuiTrailAction } from './derive.js';

const typedTrail = trail('typed.read', {
  implementation: (input) => Result.ok({ count: input.name.length }),
  input: z.object({ name: z.string() }),
  output: z.object({ count: z.number() }),
});
const action = deriveTuiTrailAction(topo('typed', { typedTrail }), typedTrail);

const validInput = action.invoke({ name: 'trail' });
const validOutput: Promise<Result<{ count: number }, Error>> = validInput;
void validOutput;

// @ts-expect-error typed invokers reject missing authored input.
void action.invoke({});
// @ts-expect-error typed invokers reject an input field with the wrong type.
void action.invoke({ name: 42 });
