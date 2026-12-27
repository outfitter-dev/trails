import type {
  ProjectAwareWardenRule,
  ProjectContext,
  WardenDiagnostic,
  WardenExportedShapeDefinition,
} from './types.js';

const RULE_NAME = 'shape-clone';

/** Shapes that match today but belong to separate contracts, with the reason. */
const ALLOWED_SHAPE_GROUPS: readonly {
  readonly names: readonly string[];
  readonly reason: string;
}[] = [
  {
    names: ['McpFetchBoundaryOptions', 'RpcUpgradeBoundaryOptions'],
    reason:
      'the MCP and RPC network boundaries document different defaults and change independently',
  },
  {
    names: ['BlobResourceOptions', 'KvResourceOptions', 'QueueProducerOptions'],
    reason: 'each portable resource family owns its own authoring options',
  },
  {
    names: ['BlobContractCase', 'KvContractCase', 'QueueContractCase'],
    reason:
      'each portable resource family owns the cases its testing entry point returns',
  },
  {
    names: ['SurfaceHttpResult', 'SurfaceRpcWebSocketResult'],
    reason: 'peer surfaces own their runtime handles',
  },
  {
    names: ['HttpLayerInputRendering', 'RpcLayerInputRendering'],
    reason: 'peer surfaces own how they render a layer input',
  },
  {
    names: ['LibraryCollision', 'TopoGraphLibraryCollision'],
    reason:
      'the lock owns its serialized record; @ontrails/library owns the derived one and neither package depends on the other',
  },
  {
    names: ['CompiledFile', 'ScaffoldVersionsFile'],
    reason: 'a path with its content is a coincidence, not a shared contract',
  },
];

const definitionLocation = (
  definition: WardenExportedShapeDefinition
): string =>
  `"${definition.name}" in ${definition.workspaceName} (${definition.filePath}:${definition.line})`;

/**
 * Definitions of the same shape in another package under another name. A shared
 * name is `duplicate-exported-symbol`'s finding, so it is not repeated here.
 */
const clonesOf = (
  current: WardenExportedShapeDefinition,
  definitions: readonly WardenExportedShapeDefinition[]
): readonly WardenExportedShapeDefinition[] =>
  definitions.filter(
    (definition) =>
      definition.workspaceName !== current.workspaceName &&
      definition.name !== current.name &&
      !ALLOWED_SHAPE_GROUPS.some(
        ({ names }) =>
          names.includes(current.name) && names.includes(definition.name)
      )
  );

export const shapeClone: ProjectAwareWardenRule = {
  check(): readonly WardenDiagnostic[] {
    return [];
  },
  checkWithContext(
    _sourceCode: string,
    filePath: string,
    context: ProjectContext
  ): readonly WardenDiagnostic[] {
    return [...(context.exportedShapesBySignature?.values() ?? [])].flatMap(
      (definitions) =>
        definitions
          .filter((definition) => definition.filePath === filePath)
          .flatMap((current): readonly WardenDiagnostic[] => {
            const clones = clonesOf(current, definitions);
            return clones.length > 0
              ? [
                  {
                    filePath,
                    line: current.line,
                    message: `Exported ${current.kind} "${current.name}" in ${current.workspaceName} has the same fields as ${clones
                      .map(definitionLocation)
                      .join(
                        ', '
                      )}. Keep one owner and import or alias it, or record why the two contracts are separate in the rule's allowed groups.`,
                    rule: RULE_NAME,
                    severity: 'warn',
                  },
                ]
              : [];
          })
    );
  },
  description:
    'Warn when published packages export the same object shape under different names.',
  name: RULE_NAME,
  severity: 'warn',
};
