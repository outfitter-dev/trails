import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { extractArchive, readArchiveFiles } from '../release/archive.js';
import { createDeterministicTarGzip } from '../release/cli-bundle.js';

interface TarEntry {
  readonly body?: string;
  readonly link?: string;
  readonly path: string;
  readonly type?: '0' | '1' | '2';
}

// `createDeterministicTarGzip` refuses links and cannot write unsafe paths, so
// the malicious cases write their own headers.
const tarEntry = ({ body = '', link = '', path, type = '0' }: TarEntry) => {
  const header = Buffer.alloc(512);
  const octal = (value: number, length: number) =>
    value.toString(8).padStart(length, '0');
  header.write(path, 0);
  header.write(octal(0o644, 7), 100);
  header.write(octal(0, 7), 108);
  header.write(octal(0, 7), 116);
  header.write(octal(Buffer.byteLength(body), 11), 124);
  header.write(octal(0, 11), 136);
  header.fill(0x20, 148, 156);
  header.write(type, 156);
  header.write(link, 157);
  header.write('ustar', 257);
  header.write('00', 263);
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(`${octal(checksum, 6)}\0 `, 148);
  const content = Buffer.alloc(Math.ceil(Buffer.byteLength(body) / 512) * 512);
  content.write(body);
  return Buffer.concat([header, content]);
};

describe('release archives', () => {
  let root = '';
  let archivePath = '';
  let target = '';

  const writeEntries = (...entries: readonly TarEntry[]) => {
    writeFileSync(
      archivePath,
      Bun.gzipSync(
        Buffer.concat([...entries.map(tarEntry), Buffer.alloc(1024)])
      )
    );
  };

  const writeBundle = () => {
    const source = join(root, 'source');
    mkdirSync(join(source, 'bin'), { recursive: true });
    mkdirSync(join(source, 'lib/é ü'), { recursive: true });
    writeFileSync(join(source, 'bin/trails'), '#!/bin/sh\necho started\n');
    writeFileSync(join(source, 'lib/é ü/日本.txt'), 'nested');
    writeFileSync(archivePath, createDeterministicTarGzip(source, 'bundle'));
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'trails-archive-test-'));
    archivePath = join(root, 'archive.tar.gz');
    target = join(root, 'out/target');
  });

  afterEach(() => {
    rmSync(root, { force: true, recursive: true });
  });

  test('reads nested and Unicode paths', async () => {
    writeBundle();
    const files = await readArchiveFiles(archivePath);
    expect([...files.keys()]).toEqual([
      'bundle/bin/trails',
      'bundle/lib/é ü/日本.txt',
    ]);
    expect(await files.get('bundle/lib/é ü/日本.txt')?.text()).toBe('nested');
    expect(files.get('bundle/missing')).toBeUndefined();
  });

  test('extracts a launcher that still runs', async () => {
    writeBundle();
    await extractArchive(archivePath, target);
    const launcher = join(target, 'bundle/bin/trails');
    expect(Bun.spawnSync([launcher]).stdout.toString()).toBe('started\n');
    const nested = join(target, 'bundle/lib/é ü/日本.txt');
    expect(readFileSync(nested, 'utf8')).toBe('nested');
    expect(statSync(nested).mode.toString(8)).toMatch(/[0246]{3}$/u);
  });

  test.each([
    '../escape.txt',
    'bundle/../../escape.txt',
    '/escape.txt',
    String.raw`..\escape.txt`,
    String.raw`C:\escape.txt`,
  ])('refuses the path %s before writing', async (path) => {
    writeEntries({ body: 'safe', path: 'bundle/ok.txt' }, { body: 'x', path });
    await expect(extractArchive(archivePath, target)).rejects.toThrow(
      'has paths outside its root'
    );
    expect(existsSync(join(root, 'out'))).toBe(false);
  });

  test('refuses links and writes nothing through them', async () => {
    const outside = join(root, 'outside');
    mkdirSync(outside);
    writeEntries(
      { link: '../../../outside', path: 'bundle/link', type: '2' },
      { body: 'x', path: 'bundle/link/file.txt' },
      { link: 'missing.txt', path: 'bundle/other', type: '2' }
    );
    await expect(extractArchive(archivePath, target)).rejects.toThrow(
      'contains links'
    );
    expect(readdirSync(outside)).toEqual([]);
  });

  test('names a damaged archive and the reason', async () => {
    writeBundle();
    const bytes = readFileSync(archivePath);
    writeFileSync(archivePath, bytes.subarray(0, -20));
    await expect(extractArchive(archivePath, target)).rejects.toThrow(
      `Could not read archive ${archivePath}: truncated gzip input`
    );
    writeFileSync(archivePath, 'not an archive');
    await expect(readArchiveFiles(archivePath)).rejects.toThrow(
      'Unrecognized archive format'
    );
  });
});
