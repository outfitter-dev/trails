import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import pino from 'pino';

import type { LogRecord } from '@ontrails/observability';

import { createPinoSink } from '../index.js';

const createRecord = (overrides: Partial<LogRecord> = {}): LogRecord => ({
  category: 'app.http',
  level: 'info',
  message: 'request received',
  metadata: { path: '/greet' },
  timestamp: new Date('2026-07-13T00:00:00.000Z'),
  ...overrides,
});

const createRecordingDestination = () => {
  const lines: string[] = [];
  /* oxlint-disable eslint-plugin-promise/prefer-await-to-callbacks -- Node Writable requires its callback-based write hook. */
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(String(chunk));
      callback();
    },
  });
  /* oxlint-enable eslint-plugin-promise/prefer-await-to-callbacks */
  return { destination, lines };
};

const createFlushResultLogger = (error: Error | null | undefined) => {
  const { destination } = createRecordingDestination();
  /* oxlint-disable eslint-plugin-promise/prefer-await-to-callbacks -- Pino destinations expose callback-only flush completion. */
  const flush = (callback: (flushError?: Error | null) => void) => {
    callback(error);
  };
  /* oxlint-enable eslint-plugin-promise/prefer-await-to-callbacks */
  return pino(
    { base: undefined, level: 'trace' },
    Object.assign(destination, { flush })
  );
};

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe('@ontrails/pino', () => {
  test.each([
    ['trace', 10],
    ['debug', 20],
    ['info', 30],
    ['warn', 40],
    ['error', 50],
    ['fatal', 60],
  ] as const)(
    'forwards %s with Pino metadata and level',
    (level, pinoLevel) => {
      const { destination, lines } = createRecordingDestination();
      const logger = pino({ base: undefined, level: 'trace' }, destination);
      const sink = createPinoSink({ logger });

      sink.write(createRecord({ level }));

      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({
        category: 'app.http',
        level: pinoLevel,
        msg: 'request received',
        path: '/greet',
        timestamp: '2026-07-13T00:00:00.000Z',
      });
    }
  );

  test('constructs a real configured Pino logger when one is not supplied', () => {
    const { destination, lines } = createRecordingDestination();
    const sink = createPinoSink({
      destination,
      pinoOptions: { base: undefined, level: 'info' },
    });

    sink.write(createRecord());

    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({
      category: 'app.http',
      msg: 'request received',
      path: '/greet',
    });
  });

  test('preserves redacted metadata before delivery to Pino', () => {
    const { destination, lines } = createRecordingDestination();
    const sink = createPinoSink({
      logger: pino({ base: undefined, level: 'trace' }, destination),
    });

    sink.write(
      createRecord({
        metadata: { authorization: '[REDACTED]', user: 'matt' },
      })
    );

    expect(lines[0]).toContain('[REDACTED]');
    expect(lines[0]).not.toContain('secret');
  });

  test('drops silent records without writing to Pino', () => {
    const { destination, lines } = createRecordingDestination();
    const sink = createPinoSink({
      logger: pino({ base: undefined, level: 'trace' }, destination),
    });

    sink.write(createRecord({ level: 'silent' }));

    expect(lines).toEqual([]);
  });

  test('preserves JSON keys, escaping, serializers and configured redaction', () => {
    const { destination, lines } = createRecordingDestination();
    const sink = createPinoSink({
      logger: pino(
        {
          base: undefined,
          redact: ['authorization'],
          serializers: { count: (value: number) => `count:${value}` },
        },
        destination
      ),
    });
    const metadata: Record<string, unknown> = JSON.parse(
      '{"__proto__":"ordinary-key","constructor":"ordinary-constructor"}'
    );
    sink.write(
      createRecord({
        message: 'quoted "message"\nnext line',
        metadata: { ...metadata, authorization: 'secret', count: 3 },
      })
    );
    const record = JSON.parse(lines[0] ?? '{}');
    expect(record).toMatchObject({
      authorization: '[Redacted]',
      constructor: 'ordinary-constructor',
      count: 'count:3',
      msg: 'quoted "message"\nnext line',
    });
    expect(Object.hasOwn(record, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(record, '__proto__')?.value).toBe(
      'ordinary-key'
    );
    expect(lines[0]).not.toContain('secret');
  });

  test('loads worker-thread targets and preserves multi-target formatter rejection', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'trails-pino-transport-'));
    temporaryDirectories.push(directory);
    const targets = ['first', 'second'].map((name) => ({
      options: { destination: join(directory, `${name}.ndjson`) },
      target: 'pino/file',
    }));
    expect(() =>
      pino({
        formatters: { level: (label) => ({ level: label }) },
        transport: { targets },
      })
    ).toThrow('do not allow custom level formatters');

    const transport = pino.transport({ targets });
    try {
      await once(transport, 'ready');
      const sink = createPinoSink({
        logger: pino({ base: undefined }, transport),
      });
      sink.write(createRecord());
      await sink.flush();
    } finally {
      const closed = once(transport, 'close');
      transport.end();
      await closed;
    }
    for (const name of ['first', 'second']) {
      const record = JSON.parse(
        await Bun.file(join(directory, `${name}.ndjson`)).text()
      );
      expect(record.msg).toBe('request received');
    }
  });

  test.each([
    ['null', null],
    ['undefined', undefined],
  ] as const)(
    'accepts an absent Pino flush error (%s)',
    async (_label, error) => {
      const sink = createPinoSink({ logger: createFlushResultLogger(error) });

      await expect(sink.flush()).resolves.toBeUndefined();
    }
  );

  test('rejects a failed Pino flush', async () => {
    const error = new Error('flush failed');
    const sink = createPinoSink({ logger: createFlushResultLogger(error) });

    await expect(sink.flush()).rejects.toBe(error);
  });

  test('keeps each logger in memory until its last flush has finished', async () => {
    // Only the logger holds its callbacks, as with Pino's worker transport.
    const callbacks = new WeakMap<object, (() => void)[]>();
    let finished = 0;
    const startTwoFlushes = () => {
      const logger = pino({ enabled: false });
      const waiting: (() => void)[] = [];
      callbacks.set(logger, waiting);
      logger.flush = (done) => {
        waiting.push(() => done?.());
      };
      const sink = createPinoSink({ logger });
      const flushAndCount = async () => {
        await sink.flush();
        finished += 1;
      };
      void flushAndCount();
      void flushAndCount();
      return new WeakRef(logger);
    };
    // The collector may keep any one object by chance, so start many.
    const loggers = Array.from({ length: 50 }, startTwoFlushes);
    const collectThenFinishOne = async () => {
      await Bun.sleep(5);
      Bun.gc(true);
      for (const logger of loggers) {
        const held = logger.deref();
        if (held !== undefined) {
          callbacks.get(held)?.shift()?.();
        }
      }
      await Bun.sleep(1);
      return finished;
    };

    expect(await collectThenFinishOne()).toBe(50);
    expect(await collectThenFinishOne()).toBe(100);
  });

  test('flushes an asynchronous Pino destination before resolving', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'trails-pino-flush-'));
    temporaryDirectories.push(directory);
    const destination = pino.destination({
      dest: join(directory, 'pino.ndjson'),
      minLength: 4096,
      sync: false,
    });
    await once(destination, 'ready');
    const sink = createPinoSink({
      logger: pino({ base: undefined, level: 'trace' }, destination),
    });

    sink.write(createRecord());
    await sink.flush();

    expect(await Bun.file(join(directory, 'pino.ndjson')).text()).toContain(
      'request received'
    );
    destination.end();
  });
});
