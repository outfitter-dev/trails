/**
 * Root `--help` formatting with alphabetical intra-group sorting and explicit
 * group section ordering for `@ontrails/commander`.
 */

import { Help } from 'commander';
import type { Command, Option } from 'commander';

import { isCommanderCommand } from './custom-commands.js';
import type { RootHelpGrouping } from './custom-commands.js';

const DEFAULT_COMMANDS_HEADING = 'Commands:';

export class TrailsRootHelp extends Help {
  readonly #grouping: RootHelpGrouping | undefined;
  readonly #program: Command;
  readonly #shouldOrganize: boolean;

  constructor(
    program: Command,
    grouping: RootHelpGrouping | undefined,
    shouldOrganize: boolean
  ) {
    super();
    this.#program = program;
    this.#grouping = grouping;
    this.#shouldOrganize = shouldOrganize;
  }

  #resolveCommandHeading(cmd: Command): string {
    return (
      this.#grouping?.resolveGroup(cmd) ??
      (cmd.helpGroup() || DEFAULT_COMMANDS_HEADING)
    );
  }

  override visibleCommands(cmd: Command): Command[] {
    const visible = super.visibleCommands(cmd);
    if (!this.#shouldOrganize || cmd !== this.#program) {
      return visible;
    }

    const explicitCommands: Command[] = [];
    let implicitHelp: Command | undefined;
    for (const sub of visible) {
      if (cmd.commands.includes(sub)) {
        explicitCommands.push(sub);
      } else {
        implicitHelp = sub;
      }
    }

    if (
      implicitHelp !== undefined &&
      (this.#grouping?.resolveGroup(implicitHelp) !== undefined ||
        implicitHelp.helpGroup().length > 0)
    ) {
      return [...explicitCommands, implicitHelp].toSorted((a, b) =>
        a.name().localeCompare(b.name())
      );
    }

    const sortedExplicit = explicitCommands.toSorted((a, b) =>
      a.name().localeCompare(b.name())
    );
    return implicitHelp === undefined
      ? sortedExplicit
      : [...sortedExplicit, implicitHelp];
  }

  override groupItems<T extends Command | Option>(
    unsortedItems: T[],
    visibleItems: T[],
    getGroup: (item: T) => string
  ): Map<string, T[]> {
    if (
      !this.#shouldOrganize ||
      !Object.is(unsortedItems, this.#program.commands)
    ) {
      return super.groupItems(unsortedItems, visibleItems, getGroup);
    }

    const headingFor = (item: T): string =>
      isCommanderCommand(item)
        ? this.#resolveCommandHeading(item)
        : getGroup(item);

    const groups = new Map<string, T[]>();
    for (const heading of this.#grouping?.groupOrder ?? []) {
      if (!groups.has(heading)) {
        groups.set(heading, []);
      }
    }

    let needsDefaultHeading = false;
    for (const item of [...unsortedItems, ...visibleItems]) {
      const heading = headingFor(item);
      if (heading === DEFAULT_COMMANDS_HEADING && !groups.has(heading)) {
        needsDefaultHeading = true;
        continue;
      }
      if (!groups.has(heading)) {
        groups.set(heading, []);
      }
    }
    if (needsDefaultHeading && !groups.has(DEFAULT_COMMANDS_HEADING)) {
      groups.set(DEFAULT_COMMANDS_HEADING, []);
    }

    for (const item of visibleItems) {
      const heading = headingFor(item);
      let bucket = groups.get(heading);
      if (!bucket) {
        bucket = [];
        groups.set(heading, bucket);
      }
      bucket.push(item);
    }

    return groups;
  }
}
