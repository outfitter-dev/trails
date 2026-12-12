export {
  createTuiApp,
  surface,
  type CreateTuiAppOptions,
  type SurfaceOptions,
  type TuiAppBindings,
  type TuiAppKeys,
  type TuiAppView,
  type VercelTuiAdapter,
  type VercelTuiAgentAction,
} from './surface.js';

export { starter } from './starter.js';
export { agentServer } from 'tui/agent';
export type {
  AgentAction,
  AgentResult,
  AgentSnapshot,
  AgentStep,
  AgentServerOptions,
} from 'tui/agent';
export type {
  AppAgent,
  AppOptions,
  Frame,
  Key,
  MouseOptions,
  TerminalInput,
  TerminalOutput,
} from 'tui';
