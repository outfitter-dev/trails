import { Pool } from 'pg';

/** Where a Postgres server for tests listens. CI sets it for the Test job. */
const serverUrl = process.env['TRAILS_TEST_POSTGRES_URL'] ?? '';

export const hasServer = serverUrl !== '';

/** Say in the test name why the tests that need a server did not run. */
export const serverSuiteName = (name: string): string =>
  hasServer ? name : `${name} (skipped: set TRAILS_TEST_POSTGRES_URL to run)`;

/** What `resource.create` takes. A Postgres store uses none of it. */
export const createContext = {
  config: undefined,
  cwd: '.',
  env: {},
  workspaceRoot: '.',
};

let schemaCount = 0;

export interface TestSchema {
  readonly name: string;
  /** A connection string whose unqualified table names stay in this schema. */
  readonly url: string;
  /** A connection string with more server settings. */
  readonly urlWith: (settings: Readonly<Record<string, string>>) => string;
  readonly drop: () => Promise<void>;
}

const runOnServer = async (statement: string): Promise<void> => {
  const pool = new Pool({ connectionString: serverUrl, max: 1 });
  try {
    await pool.query(statement);
  } finally {
    await pool.end();
  }
};

/** Give one test a schema of its own, so tests can share a server. */
export const createTestSchema = async (): Promise<TestSchema> => {
  schemaCount += 1;
  const name = `trails_test_${process.pid}_${schemaCount}`;
  await runOnServer(`CREATE SCHEMA ${name}`);
  const urlWith = (settings: Readonly<Record<string, string>>): string => {
    const url = new URL(serverUrl);
    url.searchParams.set(
      'options',
      Object.entries({ search_path: name, ...settings })
        .map(([key, value]) => `-c ${key}=${value}`)
        .join(' ')
    );
    return url.toString();
  };
  return {
    drop: () => runOnServer(`DROP SCHEMA ${name} CASCADE`),
    name,
    url: urlWith({}),
    urlWith,
  };
};
