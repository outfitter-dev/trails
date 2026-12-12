import { createTestApp } from 'tui';
import type { AppAgent } from 'tui';
import type { AgentApp } from 'tui/agent';

// The SDK's agentServer retains the AgentApp for the process lifetime. Give it
// a switchable reference so even a cached driver stops seeing the host frame.
export const bindSessionAgent = (owner: AppAgent) => {
  let target: AgentApp;
  const app: AgentApp = {
    get frame() {
      return target.frame;
    },
    press: (shortcut) => target.press(shortcut),
    screen: () => target.screen(),
    settle: () => target.settle(),
    type: (text) => target.type(text),
  };
  const agent: AppAgent = {
    listen: (mounted) => {
      target = mounted;
      owner.listen(app);
    },
    serve: () => owner.serve(),
  };
  return {
    agent,
    detach: () => {
      // A throwing proxy would crash the SDK socket handler. This empty frame
      // has no components, shortcuts, host I/O or access to the old session.
      target = createTestApp({
        columns: 1,
        rows: 1,
        view: () => {
          // The detached agent must see an empty screen.
        },
      });
    },
  };
};
