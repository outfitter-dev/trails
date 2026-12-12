import { Result, ValidationError } from '@ontrails/core';

/** Shells supported by the completion generator. */
export type CompletionShell = 'bash' | 'zsh' | 'fish';

type ScriptRenderer = (binName: string) => string;

const renderBashScript: ScriptRenderer = (binName) =>
  `# ${binName} bash completion
_${binName}_complete() {
  local cur inline_prefix suggestion word
  local -a words completion_args
  cur="\${COMP_WORDS[COMP_CWORD]}"
  inline_prefix=""
  if (( COMP_CWORD >= 2 )) && [[ "$cur" == "=" ]] &&
    [[ "\${COMP_WORDS[COMP_CWORD - 1]}" == -* ]]; then
    inline_prefix="\${COMP_WORDS[COMP_CWORD - 1]}="
    words=("\${COMP_WORDS[@]:1:COMP_CWORD - 2}" "$inline_prefix")
  elif (( COMP_CWORD >= 3 )) &&
    [[ "\${COMP_WORDS[COMP_CWORD - 1]}" == "=" ]] &&
    [[ "\${COMP_WORDS[COMP_CWORD - 2]}" == -* ]]; then
    inline_prefix="\${COMP_WORDS[COMP_CWORD - 2]}="
    words=("\${COMP_WORDS[@]:1:COMP_CWORD - 3}" "\${inline_prefix}\${cur}")
  else
    words=("\${COMP_WORDS[@]:1:COMP_CWORD}")
    # Bash 3 can pass the intact option even when Readline keeps its prefix.
    if [[ "$cur" == -*=* && "\${COMP_WORDBREAKS-}" == *"="* ]]; then
      inline_prefix="\${cur%%=*}="
    fi
  fi
  completion_args=()
  for word in "\${words[@]}"; do
    completion_args+=("--args=$word")
  done
  COMPREPLY=()
  while IFS= read -r suggestion; do
    if [[ -n "\${inline_prefix}" && "\${suggestion}" == "\${inline_prefix}"* ]]; then
      suggestion="\${suggestion#"\${inline_prefix}"}"
    fi
    COMPREPLY+=("$suggestion")
  done < <(${binName} completions __complete "\${completion_args[@]}" 2>/dev/null)
  return 0
}
complete -F _${binName}_complete ${binName}
`;

const renderZshScript: ScriptRenderer = (binName) =>
  `#compdef ${binName}
# ${binName} zsh completion
_${binName}_complete() {
  local -a suggestions trail_words completion_args
  local output
  local trail_word
  trail_words=("\${(@)words[2,CURRENT]}")
  completion_args=()
  for trail_word in "\${trail_words[@]}"; do
    completion_args+=("--args=$trail_word")
  done
  output="$(${binName} completions __complete "\${completion_args[@]}" 2>/dev/null)"
  if [[ -n "$output" ]]; then
    suggestions=("\${(@f)output}")
    if (( \${#suggestions} )); then
      compadd -- "\${suggestions[@]}"
    fi
  fi
}
compdef _${binName}_complete ${binName}
`;

const renderFishScript: ScriptRenderer = (binName) =>
  `# ${binName} fish completion
function __${binName}_complete
  set -l prior_tokens (commandline -opc)
  set -e prior_tokens[1]
  set -l completion_args
  for token in $prior_tokens
    set -a completion_args "--args=$token"
  end
  set -l current_token (commandline -ct)
  if test (count $current_token) -eq 0
    set -a completion_args --args=
  else
    set -a completion_args "--args=$current_token[1]"
  end
  ${binName} completions __complete $completion_args 2>/dev/null
end
complete -c ${binName} -f -a '(__${binName}_complete)'
`;

const SCRIPT_RENDERERS: Readonly<Record<CompletionShell, ScriptRenderer>> = {
  bash: renderBashScript,
  fish: renderFishScript,
  zsh: renderZshScript,
};

/** Pattern that `binName` must match — alphanumerics, underscore, hyphen. */
const BIN_NAME_PATTERN = /^[a-zA-Z0-9_][a-zA-Z0-9_-]*$/;

/**
 * Render a static shell completion script that delegates dynamic completion
 * to `<binName> completions __complete --args=<token>...`.
 *
 * @example
 * ```ts
 * import { renderCompletionScript } from '@ontrails/cli';
 * const script = renderCompletionScript('bash', 'myapp').unwrap();
 * ```
 *
 * @param shell - target shell flavor.
 * @param binName - binary name to register the completion against (typically
 *   `'trails'`). Used both as the registered command and as the prefix for the
 *   shell function name. Must match `/^[a-zA-Z0-9_][a-zA-Z0-9_-]*$/` — the value is
 *   interpolated verbatim into shell source, so any non-trivial input would
 *   be a shell-injection vector. We validate at the boundary per
 *   "validate at the boundary, trust internally" (docs/tenets.md).
 */
export const renderCompletionScript = (
  shell: CompletionShell,
  binName: string
): Result<string, ValidationError> => {
  if (!BIN_NAME_PATTERN.test(binName)) {
    return Result.err(
      new ValidationError(
        `renderCompletionScript: binName must match /^[a-zA-Z0-9_][a-zA-Z0-9_-]*$/ (got: ${JSON.stringify(binName)})`
      )
    );
  }
  if (!Object.hasOwn(SCRIPT_RENDERERS, shell)) {
    return Result.err(
      new ValidationError('Unsupported shell. Use bash, zsh or fish.')
    );
  }
  return Result.ok(SCRIPT_RENDERERS[shell](binName));
};
