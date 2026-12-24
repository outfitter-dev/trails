import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';

/** Program state to report with OSC 7501. */
export type Osc7501State =
  | 'blocked'
  | 'clear'
  | 'done'
  | 'error'
  | 'idle'
  | 'working';
/** Why a blocked program needs the user's attention. */
export type Osc7501AttentionKind = 'auth' | 'permission' | 'question';

/** Program status to report to the terminal with OSC 7501. */
export interface Osc7501Record {
  readonly app?: string | undefined;
  readonly id?: string | undefined;
  readonly kind?: Osc7501AttentionKind | undefined;
  readonly message?: string | undefined;
  readonly progress?: number | undefined;
  readonly state: Osc7501State;
  readonly title?: string | undefined;
}

/** Status of a child task to report under a program with OSC 7501. */
export interface Osc7501Child extends Omit<Osc7501Record, 'app' | 'state'> {
  readonly id: string;
  readonly state: Exclude<Osc7501State, 'clear'>;
}

/** Output that `writeOsc` sends terminal sequences to. */
export interface OscWriter {
  readonly write: (sequence: string) => void | Promise<void>;
}

/** Resume command, process and token for `formatOsc7577Resume` to sign. */
export interface Osc7577ResumeInput {
  readonly argv: readonly string[];
  readonly cwd?: string | undefined;
  readonly pid: number;
  readonly timeSeconds?: number | undefined;
  readonly token?: string | undefined;
}

/** Process and token for `formatOsc7577Clear` to sign. */
export interface Osc7577ClearInput {
  readonly pid: number;
  readonly timeSeconds?: number | undefined;
  readonly token?: string | undefined;
}

/** Signed OSC 7577 sequence, or the reason the input was rejected. */
export interface Osc7577Outcome {
  readonly emitted: boolean;
  readonly reason:
    | 'invalid_argv'
    | 'invalid_cwd'
    | 'invalid_process'
    | 'invalid_token'
    | 'missing_token'
    | 'signed';
  readonly sequence: string | null;
}

const ESC = '\u001B';
const ST = `${ESC}\\`;
const MAX_TEXT_BYTES = 192;
const MAX_ID_LENGTH = 128;
const MAX_SEGMENTS = 8;
const MAX_SEGMENT_LENGTH = 32;
const MAX_ARG_COUNT = 64;
const RESUME_TOKEN = /^[A-Za-z0-9_-]{22,64}$/u;
const MAX_SEQUENCE_BYTES = 2048;

const stripControls = (value: string): string => {
  let output = '';
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    output += code <= 31 || (code >= 127 && code <= 159) ? ' ' : character;
  }
  return output.replaceAll(/\s+/g, ' ').trim();
};

const truncateUtf8 = (value: string, maxBytes: number): string => {
  let output = '';
  let bytes = 0;
  for (const character of value) {
    const size = Buffer.byteLength(character, 'utf-8');
    if (bytes + size > maxBytes) {
      break;
    }
    output += character;
    bytes += size;
  }
  return output;
};

const encodeText = (value: string): string | undefined => {
  const cleaned = truncateUtf8(stripControls(value), MAX_TEXT_BYTES);
  return cleaned.length === 0
    ? undefined
    : Buffer.from(cleaned, 'utf-8').toString('base64');
};

/** Sanitize an OSC 7501 hierarchical identifier without emitting controls. */
export const sanitizeOsc7501Id = (value: string): string => {
  const segments = value
    .split('/')
    .map((segment) =>
      segment
        .replaceAll(/[^A-Za-z0-9_.+-]+/g, '-')
        .replaceAll(/^-+|-+$/g, '')
        .slice(0, MAX_SEGMENT_LENGTH)
    )
    .filter(Boolean)
    .slice(0, MAX_SEGMENTS);
  let id = '';
  for (const segment of segments) {
    const next = id.length === 0 ? segment : `${id}/${segment}`;
    if (next.length > MAX_ID_LENGTH) {
      break;
    }
    id = next;
  }
  return id.length === 0 ? 'agent' : id;
};

const pushEncoded = (pairs: string[], key: string, value?: string): void => {
  if (value !== undefined) {
    const encoded = encodeText(value);
    if (encoded !== undefined) {
      pairs.push(`${key}=${encoded}`);
    }
  }
};

/** Format one OSC 7501 program-status record terminated by ST. */
export const formatOsc7501 = (record: Osc7501Record): string => {
  const pairs: string[] = [];
  if (record.id !== undefined) {
    pairs.push(`id=${sanitizeOsc7501Id(record.id)}`);
  }
  pairs.push(`state=${record.state}`);
  if (record.state === 'blocked' && record.kind !== undefined) {
    pairs.push(`kind=${record.kind}`);
  }
  if (record.app !== undefined && record.id === undefined) {
    const [app] = sanitizeOsc7501Id(record.app).split('/');
    if (app !== undefined) {
      pairs.push(`app=${app.slice(0, 32)}`);
    }
  }
  if (
    record.progress !== undefined &&
    (record.state === 'working' || record.state === 'blocked')
  ) {
    pairs.push(
      `progress=${Math.max(0, Math.min(100, Math.round(record.progress)))}`
    );
  }
  pushEncoded(pairs, 'title', record.title);
  pushEncoded(pairs, 'msg', record.message);
  return `${ESC}]7501;${pairs.join(':')}${ST}`;
};

/** Format a root status followed by renderer-independent child statuses. */
export const formatOsc7501Program = (
  root: Osc7501Record,
  children: readonly Osc7501Child[] = []
): readonly string[] => [formatOsc7501(root), ...children.map(formatOsc7501)];

const hasControl = (value: string): boolean => {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 31 || (code >= 127 && code <= 159)) {
      return true;
    }
  }
  return false;
};

const validExecutable = (value: string): boolean =>
  value.length > 0 &&
  !hasControl(value) &&
  (isAbsolute(value) ||
    (!value.startsWith('-') && !value.includes('/') && !value.includes('\\')));

const validInteger = (value: number): boolean =>
  Number.isSafeInteger(value) && value > 0;

const mac = (body: string, token: string): string =>
  createHash('sha256').update(`${body}:${token}`, 'utf-8').digest('hex');

const outcome = (
  reason: Exclude<Osc7577Outcome['reason'], 'signed'>
): Osc7577Outcome => ({ emitted: false, reason, sequence: null });

/** Format a signed OSC 7577 resume argv sequence, rejecting unsafe inputs. */
export const formatOsc7577Resume = (
  input: Osc7577ResumeInput
): Osc7577Outcome => {
  if (input.token === undefined || input.token.length === 0) {
    return outcome('missing_token');
  }
  if (!RESUME_TOKEN.test(input.token)) {
    return outcome('invalid_token');
  }
  if (!validInteger(input.pid)) {
    return outcome('invalid_process');
  }
  const [executable] = input.argv;
  if (
    executable === undefined ||
    !validExecutable(executable) ||
    input.argv.length > MAX_ARG_COUNT ||
    input.argv.some(hasControl)
  ) {
    return outcome('invalid_argv');
  }
  if (
    input.cwd !== undefined &&
    (!isAbsolute(input.cwd) || hasControl(input.cwd))
  ) {
    return outcome('invalid_cwd');
  }
  const time = input.timeSeconds ?? Math.floor(Date.now() / 1000);
  if (!validInteger(time)) {
    return outcome('invalid_process');
  }
  const parts = [
    `pid=${input.pid}`,
    `time=${time}`,
    `argv=${input.argv.map((argument) => Buffer.from(argument, 'utf-8').toString('base64')).join(',')}`,
  ];
  let body = parts.join(':');
  let sequence = `${ESC}]7577;${body}:mac=${mac(body, input.token)}${ST}`;
  if (Buffer.byteLength(sequence, 'utf-8') > MAX_SEQUENCE_BYTES) {
    return outcome('invalid_argv');
  }
  if (input.cwd !== undefined) {
    parts.push(`cwd=${Buffer.from(input.cwd, 'utf-8').toString('base64')}`);
    body = parts.join(':');
    sequence = `${ESC}]7577;${body}:mac=${mac(body, input.token)}${ST}`;
    if (Buffer.byteLength(sequence, 'utf-8') > MAX_SEQUENCE_BYTES) {
      return outcome('invalid_cwd');
    }
  }
  return {
    emitted: true,
    reason: 'signed',
    sequence,
  };
};

/** Format a signed OSC 7577 clear sequence for clean teardown. */
export const formatOsc7577Clear = (
  input: Osc7577ClearInput
): Osc7577Outcome => {
  if (input.token === undefined || input.token.length === 0) {
    return outcome('missing_token');
  }
  if (!RESUME_TOKEN.test(input.token)) {
    return outcome('invalid_token');
  }
  const time = input.timeSeconds ?? Math.floor(Date.now() / 1000);
  if (!validInteger(input.pid) || !validInteger(time)) {
    return outcome('invalid_process');
  }
  const body = `pid=${input.pid}:time=${time}:clear=1`;
  return {
    emitted: true,
    reason: 'signed',
    sequence: `${ESC}]7577;${body}:mac=${mac(body, input.token)}${ST}`,
  };
};

/** Write a preformatted OSC sequence through a minimal headless-compatible port. */
export const writeOsc = async (
  writer: OscWriter,
  sequence: string
): Promise<void> => {
  await writer.write(sequence);
};
