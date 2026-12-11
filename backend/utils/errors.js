/* Small error type with an HTTP status. The app error handler reads status. */
class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'error';
  }
}

const badRequest = (message) => new ApiError(400, message, 'bad_request');
const unauthorized = (message) => new ApiError(401, message || 'You must sign in to continue.', 'unauthorized');
const forbidden = (message) => new ApiError(403, message || 'You do not have permission to do this.', 'forbidden');
const notFound = (message) => new ApiError(404, message || 'Not found.', 'not_found');
const conflict = (message) => new ApiError(409, message, 'conflict');
const tooMany = (message) => new ApiError(429, message, 'too_many_requests');

module.exports = { ApiError, badRequest, unauthorized, forbidden, notFound, conflict, tooMany };
