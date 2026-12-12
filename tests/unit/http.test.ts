import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AuthenticationError,
  ConflictError,
  ForbiddenError,
  InvalidCredentialsError,
  NotFoundError,
  UnprocessableError,
  ValidationError,
} from "@/shared/errors";
import { errorResponse, handleRoute, parseJsonBody, validate } from "@/shared/http";

const schema = z.strictObject({ name: z.string().min(1), qty: z.int().min(1) });

/** Builds a JSON POST request with optional extra headers. */
function post(body: string, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3000/api/x", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3000", ...headers },
    body,
  });
}

describe("errorResponse", () => {
  it.each([
    [new ValidationError([{ path: "a", message: "m" }]), 422, "VALIDATION_FAILED"],
    [new AuthenticationError(), 401, "UNAUTHENTICATED"],
    [new InvalidCredentialsError(), 401, "INVALID_CREDENTIALS"],
    [new ForbiddenError(), 403, "FORBIDDEN"],
    [new NotFoundError("x"), 404, "NOT_FOUND"],
    [new ConflictError("PRICE_CHANGED", "x"), 409, "PRICE_CHANGED"],
    [new UnprocessableError("IDEMPOTENCY_KEY_REUSED", "x"), 422, "IDEMPOTENCY_KEY_REUSED"],
  ])("maps %s to a uniform body", async (error, status, code) => {
    const res = errorResponse(error);
    expect(res.status).toBe(status);
    const body = await res.json();
    expect(body.error.code).toBe(code);
    expect(typeof body.error.message).toBe("string");
  });
});

describe("validation", () => {
  it("rejects unknown fields instead of ignoring them", () => {
    expect(() => validate(schema, { name: "a", qty: 1, extra: true })).toThrow(ValidationError);
  });

  it("reports each issue with a dotted path", () => {
    try {
      validate(schema, { name: "", qty: 0 });
      expect.unreachable();
    } catch (e) {
      const issues = (e as ValidationError).issues.map((i) => i.path).sort();
      expect(issues).toEqual(["name", "qty"]);
    }
  });

  it("parses a valid JSON body", async () => {
    await expect(parseJsonBody(post('{"name":"a","qty":2}'), schema)).resolves.toEqual({
      name: "a",
      qty: 2,
    });
  });
});

describe("handleRoute", () => {
  const route = handleRoute(async (req) => {
    const body = await parseJsonBody(req, schema);
    return Response.json(body);
  });

  it("returns 400 for malformed JSON and 422 for an invalid shape", async () => {
    expect((await route(post("{not json"), undefined)).status).toBe(400);
    const res = await route(post('{"name":1}'), undefined);
    expect(res.status).toBe(422);
    expect((await res.json()).error.issues.length).toBeGreaterThan(0);
  });

  it("hides unexpected errors behind an opaque 500", async () => {
    const failing = handleRoute(async () => {
      throw new Error("SQLITE_CONSTRAINT: secret detail");
    });
    const original = console.error;
    console.error = () => {};
    try {
      const res = await failing(post("{}"), undefined);
      expect(res.status).toBe(500);
      expect(JSON.stringify(await res.json())).not.toContain("secret");
    } finally {
      console.error = original;
    }
  });

  it.each(["HANGING_PROMISE_REJECTION", "DYNAMIC_SERVER_USAGE", "NEXT_REDIRECT;replace;/login;307;"])(
    "hands Next's own %s error back to Next without logging it as unexpected",
    async (digest) => {
      const control = Object.assign(new Error("next control flow"), { digest });
      const route = handleRoute(async () => {
        throw control;
      });
      const original = console.error;
      const logged: unknown[] = [];
      console.error = (...args: unknown[]) => logged.push(args);
      try {
        await expect(route(new Request("http://localhost/x"), undefined)).rejects.toBe(control);
        expect(logged).toEqual([]);
      } finally {
        console.error = original;
      }
    },
  );

  it("rejects cross-origin POSTs and accepts same-origin or Origin-less ones", async () => {
    const body = '{"name":"a","qty":1}';
    expect((await route(post(body, { origin: "https://evil.example" }), undefined)).status).toBe(403);
    expect((await route(post(body, { origin: "http://localhost:3000" }), undefined)).status).toBe(200);
    expect((await route(post(body), undefined)).status).toBe(200);
  });
});
