import { loginWithBrowser } from './login/browser.js';
import type { BrowserLoginOptions } from './login/browser.js';
import { loginWithDevice } from './login/device.js';
import type { DeviceAuthorizationPrompt } from './login/device.js';

export {
  loginWithBrowser,
  type BrowserLoginOptions,
  type LoginCredentialWriter,
  type LoginReceipt,
} from './login/browser.js';
export {
  selectLoginFlow,
  type LoginFlow,
  type LoginIssuerMetadata,
  type LoginTerminal,
  type SelectLoginFlowOptions,
} from './login/flow.js';
export {
  loginWithDevice,
  type DeviceAuthorizationPrompt,
  type DeviceLoginOptions,
} from './login/device.js';
export {
  logout,
  type LogoutCredentialStore,
  type LogoutOptions,
} from './login/logout.js';

/**
 * Options for `login`, covering both the browser and device flows. Set `device`
 * to use the device flow even when a browser is available.
 */
export interface LoginOptions extends BrowserLoginOptions {
  readonly device?: boolean;
  readonly onAuthorization: (
    prompt: DeviceAuthorizationPrompt
  ) => Promise<void> | void;
}

/** Select the requested terminal flow, then let its runtime validate issuer and client support. */
export const login = (options: LoginOptions) =>
  options.device ||
  !options.terminal.canOpenBrowser ||
  !options.terminal.canListenOnLoopback
    ? loginWithDevice(options)
    : loginWithBrowser(options);
