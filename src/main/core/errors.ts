/**
 *   ValueError -> BadRequest (400)      PermissionError / PathNotAllowed -> Forbidden (403)
 *   KeyError / FileNotFoundError -> NotFound (404)
 *   RuntimeError -> Conflict (409)      OverflowError -> TooMany (429)
 *   HTTPException(428) -> PreconditionRequired (confirmação ausente/expirada)
 * A resposta tem sempre o formato {"detail": "..."}.
 */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
export class BadRequest extends HttpError { constructor(m: string) { super(400, m); } }
export class Unauthorized extends HttpError { constructor(m: string) { super(401, m); } }
export class Forbidden extends HttpError { constructor(m: string) { super(403, m); } }
export class NotFound extends HttpError { constructor(m = "Não encontrado.") { super(404, m); } }
export class Conflict extends HttpError { constructor(m: string) { super(409, m); } }
export class PreconditionRequired extends HttpError { constructor(m: string) { super(428, m); } }
export class TooMany extends HttpError { constructor(m: string) { super(429, m); } }
export class BadGateway extends HttpError { constructor(m: string) { super(502, m); } }

/** Caminho fora dos diretórios autorizados (PathNotAllowed). */
export class PathNotAllowed extends Forbidden {}

export function toHttpError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  const e = err as NodeJS.ErrnoException;
  if (e && (e.code === "ENOENT" || e.code === "ENOTDIR")) return new NotFound(`Não encontrado: ${e.path || e.message}`);
  if (e && (e.code === "EACCES" || e.code === "EPERM")) return new Forbidden(e.message);
  return new HttpError(500, e?.message || String(err));
}
