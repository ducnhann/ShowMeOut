// No parameter properties: the retailer adapter runs on plain Node.js, which only strips types.
export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status = 400) { super(code); this.code = code; this.status = status; }
}
