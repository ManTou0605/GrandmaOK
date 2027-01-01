import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const HEADER = 'X-Request-Id';

/** 一律由伺服器產生，不採用外部傳入的值，避免偽造或注入日誌。 */
export function assignRequestId(
  _request: Request,
  response: Response,
  next: NextFunction,
): void {
  response.setHeader(HEADER, randomUUID());
  next();
}

export function getRequestId(response: Response): string {
  const value = response.getHeader(HEADER);
  return typeof value === 'string' ? value : 'none';
}
