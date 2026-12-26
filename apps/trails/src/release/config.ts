import { z } from 'zod';

/** Kinds of change that a release rule can apply to. */
export const releaseFactTypeValues = [
  'package-content',
  'public-package-route',
  'public-trail-contract',
] as const;

/**
 * Ways to state release intent that a release rule can list. The release check
 * accepts a changeset for every rule, and reads this list only to decide
 * whether `release:none` can replace one.
 */
export const releaseIntentSourceValues = [
  'changeset',
  'no-release-override',
] as const;

/**
 * Severities that a release rule can declare. The release check enforces only
 * `error` rules.
 */
export const releaseRuleSeverityValues = ['error', 'warning'] as const;

/** Schema for the kind of change that a release rule applies to. */
export const releaseFactTypeSchema = z.enum(releaseFactTypeValues);
/** Schema for the way a branch states its release intent. */
export const releaseIntentSourceSchema = z.enum(releaseIntentSourceValues);
/** Schema for the severity of a release rule. */
export const releaseRuleSeveritySchema = z.enum(releaseRuleSeverityValues);

/**
 * Schema for one release rule. A rule is enabled, has `error` severity, and
 * lists `changeset` intent unless it says otherwise.
 */
export const releaseRuleSchema = z.object({
  description: z.string().optional(),
  enabled: z.boolean().default(true),
  facts: z.array(releaseFactTypeSchema).min(1),
  id: z.string().min(1),
  intent: z.array(releaseIntentSourceSchema).min(1).default(['changeset']),
  severity: releaseRuleSeveritySchema.default('error'),
});

/** Kind of change that a release rule applies to. */
export type ReleaseFactType = z.output<typeof releaseFactTypeSchema>;
/** Way a branch can state its release intent, such as a changeset. */
export type ReleaseIntentSource = z.output<typeof releaseIntentSourceSchema>;
/** Requirement that certain kinds of change carry release intent. */
export type ReleaseRule = z.output<typeof releaseRuleSchema>;
/**
 * Release rule as written in a Trails config, where fields with defaults are
 * optional.
 */
export type ReleaseRuleInput = z.input<typeof releaseRuleSchema>;

/**
 * Rules requiring release intent for package content, package removals, and
 * public trail contracts.
 */
export const defaultReleaseRules = [
  {
    description:
      'Public package removals require an exact governed Regrade route or classified multi-owner fold plus branch-local release intent.',
    enabled: true,
    facts: ['public-package-route'],
    id: 'public-package-route-requires-regrade',
    intent: ['changeset'],
    severity: 'error',
  },
  {
    description:
      'Publishable package content changes require positive release intent.',
    enabled: true,
    facts: ['package-content'],
    id: 'package-content-requires-intent',
    intent: ['changeset', 'no-release-override'],
    severity: 'error',
  },
  {
    description:
      'Public trail contract changes require positive release intent.',
    enabled: true,
    facts: ['public-trail-contract'],
    id: 'public-trail-contract-requires-intent',
    intent: ['changeset', 'no-release-override'],
    severity: 'error',
  },
] as const satisfies readonly ReleaseRuleInput[];

/**
 * Schema for the `release` section of a Trails config. Uses
 * `defaultReleaseRules` when `rules` is omitted.
 */
export const releaseConfigSchema = z
  .object({
    rules: z.array(releaseRuleSchema).default(() => [...defaultReleaseRules]),
  })
  .default({ rules: [...defaultReleaseRules] });

/** Release rules with every default filled in. */
export type ReleaseConfig = z.output<typeof releaseConfigSchema>;
/**
 * Release rules as written in a Trails config, where fields with defaults are
 * optional.
 */
export type ReleaseConfigInput = z.input<typeof releaseConfigSchema>;

/** Release config that applies when a repository does not define its own. */
export const defaultReleaseConfig = releaseConfigSchema.parse({});
