import type { DeployFinding, DeployProviderFacts } from '@ontrails/deploy';

import { hasCloudflareWildcardWeekday, isCloudflareCronUtc } from '../cron.js';
import type { CloudflareLockFacts } from '../deploy-schema.js';

type Facts = DeployProviderFacts['facts'];

const checkHost = (
  facts: Facts,
  cloudflare: CloudflareLockFacts
): readonly DeployFinding[] => {
  const findings: DeployFinding[] = [];
  if (facts.host.shape === 'process') {
    findings.push({
      code: 'host-unrealizable',
      fact: { family: 'host', id: 'shape' },
      message:
        'The app runs as a long-running process. A Worker runs per request, so set the host shape to "fetch".',
      severity: 'error',
    });
  }
  if (facts.host.assets !== (cloudflare.host.assets !== undefined)) {
    findings.push({
      code: 'host-mismatch',
      fact: { family: 'host', id: 'assets' },
      message:
        'The deploy and Cloudflare overlays disagree about static assets. Pass both the same host value.',
      severity: 'error',
    });
  }
  if (facts.endpoints.mcp?.path !== cloudflare.host.mcp?.path) {
    findings.push({
      code: 'host-mismatch',
      fact: { family: 'endpoint', id: 'mcp' },
      message:
        'The deploy and Cloudflare overlays disagree about the MCP path. Pass both the same host value.',
      severity: 'error',
    });
  }
  return findings;
};

const checkResources = (
  facts: Facts,
  cloudflare: CloudflareLockFacts
): readonly DeployFinding[] => {
  const bound = new Set(cloudflare.bindings.map((item) => item.resourceId));
  return facts.resources.flatMap(
    ({ resourceId, role, targetLocked }): DeployFinding[] => {
      const fact = { family: 'resource', id: resourceId } as const;
      if (
        targetLocked !== undefined &&
        targetLocked.provider !== 'cloudflare'
      ) {
        return [
          {
            code: 'resource-locked-elsewhere',
            fact,
            message: `Resource "${resourceId}" runs only on ${targetLocked.provider}.`,
            severity: 'error',
          },
        ];
      }
      if (!bound.has(resourceId)) {
        return [
          {
            code: 'resource-unbound',
            fact,
            message: `Resource "${resourceId}" (${role}) has no Cloudflare binding. Name the one your Worker reads in the Cloudflare overlay options, as { bindings: { ${JSON.stringify(resourceId)}: "NAME" } }.`,
            severity: 'error',
          },
        ];
      }
      return targetLocked === undefined
        ? []
        : [
            {
              code: 'resource-target-locked',
              fact,
              message: `Resource "${resourceId}" (${role}) uses a Cloudflare-only API, so it cannot move to another provider unchanged.`,
              severity: 'info',
            },
          ];
    }
  );
};

/** Names that cannot share one place in a Worker's `env`. */
const checkBindingNames = (
  cloudflare: CloudflareLockFacts
): readonly DeployFinding[] => {
  const uses = [
    ...cloudflare.bindings.map((item) => ({
      name: item.binding,
      // Several stores may share one D1 database.
      use: item.role === 'store' ? 'store' : `resource ${item.resourceId}`,
    })),
    ...cloudflare.requiredSecrets.map(({ name }) => ({ name, use: 'secret' })),
    ...(cloudflare.host.analytics === undefined
      ? []
      : [{ name: cloudflare.host.analytics.binding, use: 'analytics' }]),
    ...(cloudflare.host.assets === undefined
      ? []
      : [{ name: cloudflare.host.assets.binding, use: 'assets' }]),
  ];
  const byName = Map.groupBy(uses, ({ name }) => name);
  return [
    ...[...byName]
      .filter(([, group]) => new Set(group.map(({ use }) => use)).size > 1)
      .map(([name]): DeployFinding => ({
        code: 'binding-collision',
        fact: { family: 'resource', id: name },
        message: `Binding name "${name}" is used for more than one thing. Give each its own name. Two names can point at the same Cloudflare resource.`,
        severity: 'error',
      })),
    ...cloudflare.bindings
      .filter(
        ({ email, rateLimit, role, secretName }) =>
          email === undefined &&
          rateLimit === undefined &&
          role === undefined &&
          secretName === undefined
      )
      .map(({ binding, resourceId }): DeployFinding => ({
        code: 'binding-role-unknown',
        fact: { family: 'resource', id: resourceId },
        message: `Binding "${binding}" has no role Trails knows, so only its name is checked in the build, not its type.`,
        severity: 'info',
      })),
  ];
};

const checkSchedules = (facts: Facts): readonly DeployFinding[] =>
  facts.triggers.schedules.flatMap(
    ({ cron, sourceId, timezone }): DeployFinding[] => {
      const finding = (message: string): DeployFinding => ({
        code: 'trigger-unrealizable',
        fact: { family: 'trigger', id: sourceId },
        message,
        severity: 'error',
      });
      return [
        ...(isCloudflareCronUtc(timezone)
          ? []
          : [
              finding(
                `Schedule "${sourceId}" uses timezone "${timezone}". Cloudflare runs crons in UTC only.`
              ),
            ]),
        ...(hasCloudflareWildcardWeekday(cron)
          ? []
          : [
              finding(
                `Schedule "${sourceId}" sets a day of the week. Use "*" there, because Cloudflare numbers weekdays differently.`
              ),
            ]),
      ];
    }
  );

const checkSecrets = (
  facts: Facts,
  cloudflare: CloudflareLockFacts
): readonly DeployFinding[] => {
  const needed = new Set(facts.secrets.map(({ name }) => name));
  const recorded = new Set(cloudflare.requiredSecrets.map(({ name }) => name));
  return [...needed.symmetricDifference(recorded)].map((name) => ({
    code: 'secret-mismatch',
    fact: { family: 'secret', id: name },
    message: `Only one of the deploy and Cloudflare overlays requires secret "${name}". Pass both the same secrets option.`,
    severity: 'error',
  }));
};

/** What Cloudflare cannot run, or only Cloudflare can, before any build. */
export const checkCloudflareFacts = (
  facts: Facts,
  cloudflare: CloudflareLockFacts
): readonly DeployFinding[] => [
  ...checkHost(facts, cloudflare),
  ...checkResources(facts, cloudflare),
  ...checkBindingNames(cloudflare),
  ...checkSchedules(facts),
  ...checkSecrets(facts, cloudflare),
];
