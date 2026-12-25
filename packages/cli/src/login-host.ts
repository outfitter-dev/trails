import { PermitError, Result } from '@ontrails/core';
import type {
  AnyResource,
  BasePermit,
  ResourceOverrideMap,
  SurfaceConfigValues,
  Topo,
  TrailContext,
} from '@ontrails/core';
import { inspectAuthStatus } from '@ontrails/permits';
import type {
  AuthLoginHost,
  AuthLogoutHost,
  AuthLogoutReceipt,
  AuthResourceConfig,
  AuthStatusFlagCredential,
  AuthStatusHost,
  AuthStatusWorkloadCredential,
} from '@ontrails/permits';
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
  readonly tokenEnvVar?: string | undefined;
  /** Progress and safe verification instructions, normally written to stderr. */
  readonly write?: ((message: string) => void) | undefined;
  readonly workload?: AuthStatusWorkloadCredential | undefined;
  readonly workloadTokenEnvVar?: string | undefined;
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

const isCredentialsStore = (value: unknown): value is CredentialsStore =>
  typeof value === 'object' &&
  value !== null &&
  'storage' in value &&
  typeof value.storage === 'string' &&
  'get' in value &&
  typeof value.get === 'function' &&
  'set' in value &&
  typeof value.set === 'function' &&
  'delete' in value &&
  typeof value.delete === 'function';

const findTrailCredentialsResource = (
  graph: Topo | undefined
): AnyResource | undefined => {
  if (!graph) {
    return undefined;
  }
  const declared = graph.resources.get(credentialsResource.id);
  if (declared) {
    return declared;
  }
  for (const trail of graph.list()) {
    const match = trail.resources.find(
      (resource) => resource.id === credentialsResource.id
    );
    if (match) {
      return match;
    }
  }
  return undefined;
};

const materializeCliCredentials = async (
  options: CliLoginOptions,
  configValues: SurfaceConfigValues | undefined,
  ctx: TrailContext,
  resources?: ResourceOverrideMap | undefined,
  graph?: Topo | undefined
): Promise<Result<CredentialsStore, PermitError>> => {
  if (options.credentials) {
    return Result.ok(options.credentials);
  }
  if (resources && Object.hasOwn(resources, credentialsResource.id)) {
    const override = resources[credentialsResource.id];
    if (isCredentialsStore(override)) {
      return Result.ok(override);
    }
    return Result.err(
      new PermitError(
        'The credentials resource override does not implement the credentials store contract.'
      )
    );
  }
  const targetResource =
    findTrailCredentialsResource(graph) ?? credentialsResource;
  const materialized = await targetResource.create({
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
  if (!isCredentialsStore(materialized.value)) {
    return Result.err(
      new PermitError(
        'The credentials resource does not implement the credentials store contract.'
      )
    );
  }
  return Result.ok(materialized.value);
};

/** Bind portable auth.login to the CLI's local interaction and credential resource. */
export const createCliLoginHost = (
  auth: AuthResourceConfig,
  options: CliLoginOptions = {},
  configValues?: SurfaceConfigValues,
  resourceOverrides?: ResourceOverrideMap,
  graph?: Topo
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
      const materialized = await materializeCliCredentials(
        options,
        configValues,
        ctx,
        resourceOverrides,
        graph
      );
      if (materialized.isErr()) {
        return materialized;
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

export interface CliStatusHostContext {
  readonly appName: string;
  readonly flag?:
    | { readonly label: string; readonly permit: BasePermit }
    | undefined;
  readonly graph?: Topo | undefined;
  readonly launch?:
    | { readonly label: string; readonly permit: BasePermit }
    | undefined;
  readonly resources?: ResourceOverrideMap | undefined;
}

/** Bind portable auth.status to the CLI's credential store, environment, flags and launch credentials. */
export const createCliStatusHost = (
  auth: AuthResourceConfig,
  options: CliLoginOptions = {},
  configValues?: SurfaceConfigValues,
  context?: CliStatusHostContext
): AuthStatusHost => ({
  execute: async (ctx) => {
    const materialized = await materializeCliCredentials(
      options,
      configValues,
      ctx,
      context?.resources,
      context?.graph
    );
    if (materialized.isErr()) {
      return materialized;
    }
    const flag: AuthStatusFlagCredential | undefined = context?.flag;
    return await inspectAuthStatus({
      appName: context?.appName,
      auth,
      credentials: materialized.value,
      env: ctx.env,
      flag,
      launch: context?.launch,
      tokenEnvVar: options.tokenEnvVar,
      workload: options.workload,
      workloadTokenEnvVar: options.workloadTokenEnvVar,
    });
  },
});

const formatLogoutMessage = (receipt: AuthLogoutReceipt): string => {
  if (receipt.outcome === 'revoked') {
    return 'Signed out and revoked stored credentials at the provider.\n';
  }
  if (receipt.outcome === 'partial') {
    return receipt.accessRevoked === true && receipt.refreshRevoked === false
      ? 'Signed out locally and revoked access token at provider; refresh token was not revoked.\n'
      : 'Signed out locally and revoked refresh token at provider; access token was not revoked.\n';
  }
  if (receipt.outcome === 'local_only') {
    return receipt.revocationAttempted || receipt.revocationError !== undefined
      ? 'Signed out and cleared local credentials only; provider revocation did not complete.\n'
      : 'Signed out and cleared local credentials only (provider did not advertise revocation).\n';
  }
  return 'Not signed in; local credentials store is empty.\n';
};

/** Bind portable auth.logout to the CLI's issuer discovery and credential store. */
export const createCliLogoutHost = (
  auth: AuthResourceConfig,
  options: CliLoginOptions = {},
  configValues?: SurfaceConfigValues,
  resourceOverrides?: ResourceOverrideMap,
  graph?: Topo
): AuthLogoutHost => ({
  execute: async (ctx) => {
    if (ctx.dryRun) {
      return Result.err(
        new PermitError(
          'Logout cannot run with --dry-run. Run auth logout without it when ready.'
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
      const materialized = await materializeCliCredentials(
        options,
        configValues,
        ctx,
        resourceOverrides,
        graph
      );
      if (materialized.isErr()) {
        return materialized;
      }
      const { logout } = await import('@ontrails/permits/login');
      const result = await logout({
        abortSignal: options.abortSignal
          ? AbortSignal.any([options.abortSignal, cancellation.signal])
          : cancellation.signal,
        auth,
        credentials: materialized.value,
        ...(options.fetch ? { fetch: options.fetch } : {}),
      });
      if (result.isOk()) {
        write(formatLogoutMessage(result.value));
        if (result.value.cleanupWarning) {
          write(`${result.value.cleanupWarning}\n`);
        }
      }
      return result;
    } catch {
      return Result.err(
        new PermitError(
          'Logout could not complete. Check the local credential store and auth configuration.'
        )
      );
    } finally {
      process.removeListener('SIGINT', cancel);
    }
  },
});
