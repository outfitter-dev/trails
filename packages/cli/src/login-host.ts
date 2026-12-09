import { PermitError, Result } from '@ontrails/core';
import type { SurfaceConfigValues } from '@ontrails/core';
import type { AuthLoginHost, AuthResourceConfig } from '@ontrails/permits';
import { credentialsResource } from '@ontrails/permits/credentials';
import type { CredentialsStore } from '@ontrails/permits/credentials';
import type {
  BrowserLoginOptions,
  DeviceAuthorizationPrompt,
  LoginTerminal,
} from '@ontrails/permits/login';

/** Public instructions from a device authorization response. */
export type CliDeviceAuthorization = DeviceAuthorizationPrompt;

/** Local host capabilities for explicit app sign-in. Never used during derivation. */
export interface CliLoginOptions {
  readonly abortSignal?: AbortSignal | undefined;
  readonly credentials?: CredentialsStore | undefined;
  readonly fetch?: BrowserLoginOptions['fetch'] | undefined;
  readonly onAuthorization?:
    | ((prompt: CliDeviceAuthorization) => void | Promise<void>)
    | undefined;
  readonly openBrowser?: ((url: URL) => Promise<void>) | undefined;
  readonly terminal?: LoginTerminal | undefined;
  /** Progress and safe verification instructions, normally written to stderr. */
  readonly write?: ((message: string) => void) | undefined;
}

const browserCommand = (): string | undefined => {
  switch (process.platform) {
    case 'darwin': {
      return 'open';
    }
    case 'linux': {
      return 'xdg-open';
    }
    case 'win32': {
      return 'rundll32.exe';
    }
    default: {
      return undefined;
    }
  }
};

const readTerminal = (): LoginTerminal => {
  const automated = Boolean(
    process.env['CI'] && !['0', 'false'].includes(process.env['CI'])
  );
  const interactive = Boolean(
    process.stdin.isTTY && process.stderr.isTTY && !automated
  );
  const remote = Boolean(
    process.env['SSH_CONNECTION'] || process.env['SSH_TTY']
  );
  const display =
    process.platform !== 'linux' ||
    Boolean(process.env['DISPLAY'] || process.env['WAYLAND_DISPLAY']);
  const command = browserCommand();
  return {
    canListenOnLoopback: interactive,
    canOpenBrowser:
      interactive &&
      !remote &&
      display &&
      Boolean(command && Bun.which(command)),
    interactive,
  };
};

/**
 * Native launcher used by the default CLI host.
 * @internal
 */
export const openLocalBrowser = async (url: URL): Promise<void> => {
  const command = browserCommand();
  if (!command) {
    throw new PermitError(
      'This terminal cannot open a browser. Run auth login --device when supported by the configured client.'
    );
  }
  // FileProtocolHandler receives the complete OAuth URL as a single argument.
  // Explorer's exit code can report failure after successfully opening a URL.
  const args =
    process.platform === 'win32'
      ? [command, 'url.dll,FileProtocolHandler', url.href]
      : [command, url.href];
  const child = Bun.spawn(args, {
    stderr: 'ignore',
    stdout: 'ignore',
  });
  // Some launchers stay alive with the browser after the callback completes.
  child.unref();
  if ((await child.exited) !== 0) {
    throw new PermitError(
      'The browser could not be opened. Run auth login --device when supported by the configured client.'
    );
  }
};

/** Print only public verification instructions, including both issuer presentations. */
const renderDeviceAuthorization = (prompt: CliDeviceAuthorization): string => {
  const instructions = [
    `Visit ${prompt.verificationUri}`,
    `Enter code ${prompt.userCode}`,
  ];
  if (prompt.verificationUriComplete) {
    instructions.push(
      `Or open ${prompt.verificationUriComplete}`,
      `Confirm the browser shows code ${prompt.userCode}`
    );
  }
  instructions.push('Waiting for approval in your browser...');
  return `${instructions.join('\n')}\n`;
};

/** Bind portable auth.login to the CLI's local interaction and credential resource. */
export const createCliLoginHost = (
  auth: AuthResourceConfig,
  options: CliLoginOptions = {},
  configValues?: SurfaceConfigValues
): AuthLoginHost => ({
  execute: async (input, ctx) => {
    if (ctx.dryRun) {
      return Result.err(
        new PermitError(
          'Login cannot run with --dry-run. Run auth login without it when ready.'
        )
      );
    }
    const write =
      options.write ??
      ((message: string) => {
        process.stderr.write(message);
      });
    const cancellation = new AbortController();
    const cancel = () => cancellation.abort();
    process.once('SIGINT', cancel);
    try {
      const materialized = options.credentials
        ? Result.ok(options.credentials)
        : await credentialsResource.create({
            config: configValues?.[credentialsResource.id],
            cwd: ctx.cwd,
            env: ctx.env,
            workspaceRoot: ctx.workspaceRoot,
          });
      if (materialized.isErr()) {
        return Result.err(
          new PermitError(
            'The credential store could not be created. Check its local configuration.'
          )
        );
      }
      const credentials = materialized.value;
      const { login } = await import('@ontrails/permits/login');
      const result = await login({
        abortSignal: options.abortSignal
          ? AbortSignal.any([options.abortSignal, cancellation.signal])
          : cancellation.signal,
        auth,
        credentials,
        device: input.device,
        ...(options.fetch ? { fetch: options.fetch } : {}),
        onAuthorization: async (prompt) => {
          write(renderDeviceAuthorization(prompt));
          await options.onAuthorization?.(prompt);
        },
        openBrowser: async (url) => {
          write('Opening your browser for sign-in...\n');
          await (options.openBrowser ?? openLocalBrowser)(url);
        },
        terminal: options.terminal ?? readTerminal(),
      });
      if (result.isOk()) {
        write('Signed in successfully.\n');
        if (credentials.cleanupError) {
          write(
            'Your credential was saved, but an older file credential could not be cleared. Resolve the local credential cleanup before starting another login.\n'
          );
        }
      }
      return result;
    } catch {
      return Result.err(
        new PermitError(
          'Login could not complete. Check the local credential store and auth configuration.'
        )
      );
    } finally {
      process.removeListener('SIGINT', cancel);
    }
  },
});
