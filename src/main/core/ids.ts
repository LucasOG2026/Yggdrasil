/** Identificadores e datas. */
import crypto from "node:crypto";
import { BadRequest } from "./errors";

export function nowIso(): string {
  // Mesmo formato: 2026-11-23T12:34:56Z (sem milissegundos).
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function newId(): string {
  return crypto.randomUUID();
}

const ID_RE = /^[A-Za-z0-9-]{8,64}$/;

export function checkId(value: unknown): string {
  if (typeof value !== "string" || !ID_RE.test(value)) throw new BadRequest("Identificador inválido.");
  return value;
}

/** secrets.token_urlsafe(n): n bytes aleatórios em base64url. */
export function tokenUrlsafe(nbytes = 32): string {
  return crypto.randomBytes(nbytes).toString("base64url");
}

export function deepCopy<T>(v: T): T {
  return structuredClone(v);
}
