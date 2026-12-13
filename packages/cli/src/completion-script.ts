import { Result, ValidationError } from '@ontrails/core';

/** Shells supported by the completion generator. */
export type CompletionShell = 'bash' | 'zsh' | 'fish';

type ScriptRenderer = (binName: string) => string;

const renderBashScript: ScriptRenderer = (binName) =>
  `# ${binName} bash completion
_${binName}_complete() {
  local char i j part quote quote_prefix raw replace_prefix rest suggestion word
  local -a completion_args
  replace_prefix=""
  completion_args=()
  rest="\${COMP_LINE-}"
  for (( i=1; i<=COMP_CWORD; i++ )); do
    raw="\${COMP_WORDS[i]}"
    rest="\${rest#*"$raw"}"
    # Readline can split every assignment, including values that name a child.
    if (( i < COMP_CWORD )) && [[ "$raw" == -* && "\${COMP_WORDS[i+1]}" == "=" ]] &&
      [[ -z "$rest" || "$rest" == "="* ]]; then
      (( i += 1 ))
      raw+="="
      rest="\${rest#=}"
      # A space after '=' starts a new argument, even for an empty value.
      while (( i < COMP_CWORD )) && [[ "$rest" != [[:space:]]* ]]; do
        (( i += 1 ))
        part="\${COMP_WORDS[i]}"
        raw+="$part"
        rest="\${rest#*"$part"}"
        [[ -n "$rest" ]] || break
      done
    fi
    # Decode Bash's literal words after using their original spelling for adjacency.
    word="" quote="" quote_prefix=""
    for (( j=0; j<\${#raw}; j++ )); do
      char="\${raw:j:1}"
      if [[ "$char" == "$quote" ]]; then
        quote=""
      elif [[ -z "$quote" && ( "$char" == '"' || "$char" == "'" ) ]]; then
        quote="$char"
        quote_prefix="$word"
      elif [[ "$char" == '\\' && "$quote" != "'" ]]; then
        (( j += 1 ))
        part="\${raw:j:1}"
        case "$part" in
          $'\\n') continue ;;
          '\\'|'"'|'$'|'\`') ;;
          *) [[ -z "$quote" ]] || word+='\\' ;;
        esac
        word+="$part"
      else
        word+="$char"
      fi
    done
    if (( i == COMP_CWORD )); then
      # Readline keeps the opening quote and everything before it.
      if [[ -n "$quote" ]]; then
        replace_prefix="$quote_prefix"
      elif [[ "$raw" == -*=* && "\${COMP_WORDBREAKS-}" == *"="* ]]; then
        replace_prefix="\${raw%%=*}="
      fi
    fi
    completion_args+=("--args=$word")
  done
  COMPREPLY=()
  while IFS= read -r suggestion; do
    if [[ -n "\${replace_prefix}" && "\${suggestion}" == "\${replace_prefix}"* ]]; then
      suggestion="\${suggestion#"\${replace_prefix}"}"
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
  # Earlier words retain shell quoting. PREFIX is already unquoted at the cursor.
  trail_words=("\${(@Q)words[2,CURRENT-1]}" "$PREFIX")
  completion_args=()
  for trail_word in "\${trail_words[@]}"; do
    completion_args+=("--args=$trail_word")
  done
  output="$(${binName} completions __complete "\${completion_args[@]}" 2>/dev/null)"
  if [[ -n "$output" ]]; then
    suggestions=("\${(@f)output}")
    if (( \${#suggestions} )); then
      # Suppress the default space when it would land inside a closing quote.
      if [[ -n "$QISUFFIX" ]]; then
        compadd -S '' -- "\${suggestions[@]}"
      else
        compadd -- "\${suggestions[@]}"
      fi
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
    # The current token still includes quotes, even when they are unclosed.
    set current_token (string unescape -- "$current_token[1]")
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
