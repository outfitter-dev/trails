import { basename } from 'node:path';

/** File name prefix that marks a whole file as draft state. */
export const DRAFT_FILE_PREFIX = '_draft.';
/**
 * File name segment that marks an otherwise normal file as holding draft state.
 */
export const DRAFT_FILE_SEGMENT = '.draft.';

const DRAFT_TRAILING_SEGMENT = /\.draft(?=\.[^.]+$)/;

/** Check whether a file name carries a draft marker. */
export const isDraftMarkedFile = (filePath: string): boolean => {
  const fileName = basename(filePath);
  return (
    fileName.startsWith(DRAFT_FILE_PREFIX) ||
    fileName.includes(DRAFT_FILE_SEGMENT)
  );
};

/**
 * Return a file name without its draft marker.
 *
 * Expects a bare file name, not a path.
 */
export const stripDraftFileMarkers = (fileName: string): string => {
  if (fileName.startsWith(DRAFT_FILE_PREFIX)) {
    return fileName.slice(DRAFT_FILE_PREFIX.length);
  }

  return fileName.replace(DRAFT_TRAILING_SEGMENT, '');
};
