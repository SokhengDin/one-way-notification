// The external system behind a request's X-Api-Key header.

import { Unauthorized } from "@repo/schema";
import { Effect } from "effect";
import { HttpServerRequest } from "effect/unstable/http";
import { ExternalSystems } from "./external-systems";

/** The raw X-Api-Key header, if the request sent one. */
export const apiKeyHeader = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  return (request.headers as Readonly<Record<string, string | undefined>>)["x-api-key"];
});

/** The calling system's id; fails with Unauthorized when the key is missing, revoked, expired or unknown. */
export const requireApiKeySystem = Effect.fn("requireApiKeySystem")(function* (apiKey: string | undefined) {
  if (apiKey === undefined || apiKey.trim() === "") {
    return yield* new Unauthorized({ message: "Send your system's API key in the X-Api-Key header" });
  }
  const externalSystems = yield* ExternalSystems;
  const resolved        = yield* externalSystems.resolveApiKey(apiKey);
  if (resolved === null) {
    return yield* new Unauthorized({ message: "X-Api-Key is not valid (unknown, revoked or expired)" });
  }
  return resolved.external_system_id;
});
