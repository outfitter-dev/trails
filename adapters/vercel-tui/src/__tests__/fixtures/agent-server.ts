import { createInterface } from 'node:readline';

import { topo } from '@ontrails/core';
import { deriveTuiSurface } from '@ontrails/tui';
import { Input } from 'tui';
import { agentServer } from 'tui/agent';

import { createTuiApp } from '../../surface.js';

const name = process.env['TRAILS_TUI_AGENT_NAME'];
if (name === undefined) {
  throw new Error('TRAILS_TUI_AGENT_NAME is required');
}

let value = '';
const graph = topo('agent-server', {});
const adapter = createTuiApp(graph, {
  agent: agentServer({ allow: () => true, name }),
  view: (frame) => {
    Input.Root(
      frame,
      {
        id: 'probe',
        label: 'Probe',
        onValueChange: (next) => {
          value = next;
        },
        value,
      },
      (root) => Input.Field(root, frame.rect)
    );
  },
});
const rendered = deriveTuiSurface(graph).unwrap();
const input = Promise.withResolvers<null>();
const session = await adapter.mount(rendered, {
  input: { read: () => input.promise },
  output: { write: () => {} },
});

if (process.argv[2] === 'mcp') {
  await session.runLoop();
}

process.stdout.write('mounted\n');
const commands = createInterface({ input: process.stdin });
for await (const command of commands) {
  if (command === 'unmount') {
    await session.stop('normal');
    await session.unmount();
    process.stdout.write('unmounted\n');
  } else if (command === 'exit') {
    process.stdout.write('exiting\n', () => process.exit(0));
  }
}
