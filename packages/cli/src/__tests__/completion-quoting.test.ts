import { expect, test } from 'bun:test';
import { renderCompletionScript } from '../index.js';

test.skipIf(Bun.which('fish') === null)(
  'Fish completes open quotes in separate and inline values',
  () => {
    const script = renderCompletionScript('fish', 'acme').unwrap();
    const child = Bun.spawnSync([
      'fish',
      '--no-config',
      '-c',
      `${script}
function acme
  if test "$argv[-1]" = --args=wi
    echo wide
  else if test "$argv[-1]" = --args=--format=wi
    echo --format=wide
  end
end
complete -C 'acme list --format "wi'
complete -C "acme list --format='wi"
`,
    ]);
    expect(child.exitCode, child.stderr.toString()).toBe(0);
    expect(child.stdout.toString().trim().split('\n')).toEqual([
      'wide',
      '--format=wide',
    ]);
  }
);

test.skipIf(Bun.which('zsh') === null)(
  'Zsh removes prior quoting and matches only the prefix up to the cursor',
  () => {
    const script = renderCompletionScript('zsh', 'acme').unwrap();
    const child = Bun.spawnSync([
      'zsh',
      '-f',
      '-c',
      `compdef() { :; }
compadd() { print -rl -- "$@"; }
acme() { print -rl -- "$@"; }
${script}
words=(acme '"w"' ls --format '"wi')
CURRENT=5 PREFIX=wi QISUFFIX=''
_acme_complete
words[5]='"wi"'
QISUFFIX='"'
_acme_complete
`,
    ]);
    expect(child.exitCode, child.stderr.toString()).toBe(0);
    const args = [
      'completions',
      '__complete',
      '--args=w',
      '--args=ls',
      '--args=--format',
      '--args=wi',
    ];
    expect(child.stdout.toString().trim().split('\n')).toEqual([
      '--',
      ...args,
      '-S',
      '',
      '--',
      ...args,
    ]);
  }
);
