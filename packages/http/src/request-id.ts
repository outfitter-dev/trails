/** The header that carries a caller's request ID in and back out. */
export const REQUEST_ID_HEADER = 'X-Request-ID';

/**
 * Return the caller's own request ID, so a client can match a response to the
 * request it sent. A request without one gets no header.
 */
export const echoRequestId = (
  request: Request,
  response: Response
): Response => {
  const requestId = request.headers.get(REQUEST_ID_HEADER);
  if (requestId !== null) {
    response.headers.set(REQUEST_ID_HEADER, requestId);
  }
  return response;
};
