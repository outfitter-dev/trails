import type {
  ProjectAwareWardenRule,
  ProjectContext,
  WardenDiagnostic,
  WardenExportedShapeDefinition,
} from './types.js';

const RULE_NAME = 'shape-clone';

/** Shapes that match today but belong to separate contracts, with the reason. */
const ALLOWED_SHAPE_GROUPS: readonly {
  /** Each side as `package#export`. The reason covers these owners only. */
  readonly members: readonly string[];
  readonly reason: string;
}[] = [
  {
    members: [
      '@ontrails/mcp#McpFetchBoundaryOptions',
      '@ontrails/rpc#RpcUpgradeBoundaryOptions',
    ],
    reason:
      'the MCP and RPC network boundaries document different defaults and change independently',
  },
  {
    members: [
      '@ontrails/blob#BlobResourceOptions',
      '@ontrails/kv#KvResourceOptions',
      '@ontrails/queue#QueueProducerOptions',
    ],
    reason: 'each portable resource family owns its own authoring options',
  },
  {
    members: [
      '@ontrails/blob#BlobContractCase',
      '@ontrails/kv#KvContractCase',
      '@ontrails/queue#QueueContractCase',
    ],
    reason:
      'each portable resource family owns the cases its testing entry point returns',
  },
  {
    members: [
      '@ontrails/hono#SurfaceHttpResult',
      '@ontrails/http#SurfaceHttpResult',
      '@ontrails/rpc#SurfaceRpcWebSocketResult',
    ],
    reason: 'peer surfaces own their runtime handles',
  },
  {
    members: [
      '@ontrails/http#HttpLayerInputRendering',
      '@ontrails/rpc#RpcLayerInputRendering',
    ],
    reason: 'peer surfaces own how they render a layer input',
  },
  {
    members: [
      '@ontrails/library#LibraryCollision',
      '@ontrails/topography#TopoGraphLibraryCollision',
    ],
    reason:
      'the lock owns its serialized record; @ontrails/library owns the derived one and neither package depends on the other',
  },
  {
    members: [
      '@ontrails/library#CompiledFile',
      '@ontrails/trails#ScaffoldVersionsFile',
    ],
    reason: 'a path with its content is a coincidence, not a shared contract',
  },
];

const definitionLocation = (
  definition: WardenExportedShapeDefinition
): string =>
  `"${definition.name}" in ${definition.workspaceName} (${definition.filePath}:${definition.line})`;

const memberId = ({ name, workspaceName }: WardenExportedShapeDefinition) =>
  `${workspaceName}#${name}`;

/** Definitions of the same shape in another package, under any name. */
const clonesOf = (
  current: WardenExportedShapeDefinition,
  definitions: readonly WardenExportedShapeDefinition[]
): readonly WardenExportedShapeDefinition[] =>
  definitions.filter(
    (definition) =>
      definition.workspaceName !== current.workspaceName &&
      !ALLOWED_SHAPE_GROUPS.some(
        ({ members }) =>
          members.includes(memberId(current)) &&
          members.includes(memberId(definition))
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
    'Warn when modules of different published packages export the same object shape.',
  name: RULE_NAME,
  severity: 'warn',
};
