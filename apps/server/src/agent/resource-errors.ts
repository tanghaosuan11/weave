export type ExternalResourceErrorCode =
  | "NOT_FOUND"
  | "ACCESS_DENIED"
  | "INVALID_RESPONSE"
  | "NOT_A_FILE"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_CONTENT"
  | "HTTP_ERROR"
  | "RESPONSE_TRUNCATED"
  | "UNSUPPORTED_CONTENT_TYPE"
  | "INVALID_REPOSITORY"
  | "INVALID_PATH"
  | "INVALID_REF"
  | "INVALID_QUERY";

export class ExternalResourceError extends Error {
  readonly code: ExternalResourceErrorCode;

  constructor(code: ExternalResourceErrorCode, message: string) {
    super(message);
    this.name = "ExternalResourceError";
    this.code = code;
  }
}
