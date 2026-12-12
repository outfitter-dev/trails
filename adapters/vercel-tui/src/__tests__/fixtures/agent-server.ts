import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { topo } from '@ontrails/core';
import { deriveTuiSurface } from '@ontrails/tui';
import { text } from 'tui';
import { agentServer } from 'tui/agent';

import { createTuiApp } from '../../surface.js';

const name = `trails-vercel-tui-${process.pid}`;
const graph = topo('agent-server', {});
const adapter = createTuiApp(graph, {
  agent: agentServer({ allow: () => true, name }),
  view: (frame) => text(frame, 0, 0, 'agent server'),
});
const rendered = deriveTuiSurface(graph).unwrap();
const session = await adapter.mount(rendered, {
  input: { read: () => Promise.resolve(null) },
  output: { write: () => {} },
});
const directory = join(
  tmpdir(),
  `tui-agent-${String(process.getuid?.() ?? 0)}`
);
let socketFound = false;
for (let attempt = 0; attempt < 100 && !socketFound; attempt += 1) {
  await Bun.sleep(5);
  socketFound = await readdir(directory, { recursive: true })
    .then((entries) =>
      entries.some((entry) => entry.endsWith(`/${String(process.pid)}.sock`))
    )
    .catch(() => false);
}
await session.stop('normal');
await session.unmount();
process.stdout.write(
  socketFound ? 'agent-server-ready\n' : 'agent-server-missing\n'
);
// tui 0.4.1's public agentServer is process-owned: its internal socket stop
// function is not exposed through AppAgent, so the containing process owns exit.
process.exit(socketFound ? 0 : 1);
