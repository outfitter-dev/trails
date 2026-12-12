import {
  InternalError,
  NotFoundError,
  PermissionError,
  ValidationError,
} from '@ontrails/core';
import { describe, expect, test } from 'bun:test';

import { decodeRemoteError } from '../errors.js';

describe('decodeRemoteError', () => {
  test('constructs a matching fixed core error class', () => {
    const error = decodeRemoteError({
      category: 'permission',
      code: 403,
      message: 'denied',
      name: 'PermissionError',
      retryable: false,
      surface: 'http',
    });

    expect(error).toBeInstanceOf(PermissionError);
    expect(error.context).toEqual({
      remote: {
        category: 'permission',
        code: 403,
        name: 'PermissionError',
        retryable: false,
        retryableEvidence: 'wire',
        surface: 'http',
      },
    });
  });

  test('falls back through the core category owner for an unknown name', () => {
    const error = decodeRemoteError({
      category: 'not_found',
      code: -32_001,
      message: 'gone',
      name: 'ApplicationMissingError',
      retryable: false,
      surface: 'jsonRpc',
    });

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.context?.['remote']).toMatchObject({
      name: 'ApplicationMissingError',
    });
  });

  test('keeps RetryExhaustedError conservative without invented metadata', () => {
    const error = decodeRemoteError({
      category: 'timeout',
      code: -32_603,
      message: 'retries exhausted',
      name: 'RetryExhaustedError',
      retryable: true,
      surface: 'jsonRpc',
    });

    expect(error).toBeInstanceOf(InternalError);
    expect(error.retryable).toBe(false);
    expect(error.context?.['remote']).toMatchObject({
      category: 'timeout',
      name: 'RetryExhaustedError',
      retryable: true,
    });
  });

  test('uses category retryability when HTTP omits wire evidence', () => {
    const error = decodeRemoteError({
      category: 'timeout',
      code: 504,
      message: 'late',
      name: 'TimeoutError',
      surface: 'http',
    });

    expect(error.retryable).toBe(true);
    expect(error.context?.['remote']).toMatchObject({
      retryable: true,
      retryableEvidence: 'category-default',
    });
  });

  test('refuses contradictory taxonomy and treats inherited names as unrecognized', () => {
    const remote = {
      category: 'permission',
      code: 403,
      message: 'denied',
      surface: 'http' as const,
    };
    for (const name of ['PermissionError', 'CustomPermissionError']) {
      expect(
        decodeRemoteError({ ...remote, name, retryable: true })
      ).toBeInstanceOf(ValidationError);
    }
    expect(
      decodeRemoteError({ ...remote, name: 'NetworkError' })
    ).toBeInstanceOf(ValidationError);
    expect(
      decodeRemoteError({ ...remote, name: 'constructor' })
    ).toBeInstanceOf(PermissionError);
    expect(decodeRemoteError({ ...remote, name: '__proto__' })).toBeInstanceOf(
      PermissionError
    );
  });

  test('does not accept 413 for unrelated categories or JSON-RPC errors', () => {
    for (const fields of [
      { category: 'permission', name: 'PermissionError', surface: 'http' },
      { category: 'validation', name: 'ValidationError', surface: 'jsonRpc' },
    ] as const) {
      const error = decodeRemoteError({
        ...fields,
        code: 413,
        message: 'mismatched',
      });
      expect(error.context?.['reason']).toBe('remote_error_code_mismatch');
    }
  });

  test('returns ValidationError for malformed taxonomy data', () => {
    const error = decodeRemoteError({
      category: 'mystery',
      code: 500,
      message: 'bad',
      name: 'MysteryError',
      surface: 'http',
    });

    expect(error).toBeInstanceOf(ValidationError);
    expect(error.context?.['reason']).toBe('invalid_remote_error');
  });
});
