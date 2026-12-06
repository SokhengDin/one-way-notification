import {
  ApiKeyNotFound,
  CreatedApiKey,
  ExternalSystemNotFound,
  ExternalUserInvalid,
  ExternalUserLinkNotFound,
  type ChannelType,
  type ExternalUserInput,
} from "@repo/schema";
import { validateRecipient } from "../delivery/recipients";
import { generateApiKey, hashApiKey } from "./api-key";
import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/unstable/sql/SqlClient";
import { makeSqlExternalSystemsRepo } from "./external-systems.sql";
import type {
  ExternalSystemRepoService as ExternalSystemRepoServiceShape,
  ExternalSystemsService,
} from "./external-systems.types";

/** Trimmed; blank strings count as null (remove). */
const clean = (value: string | null | undefined) =>
  value === undefined ? undefined : value === null || value.trim() === "" ? null : value.trim();

/** Normalized input, or the list of problems with it. */
export function normalizeExternalUser(
  externalUserId: string,
  input: ExternalUserInput,
): { readonly id: string; readonly input: ExternalUserInput } | { readonly issues: ReadonlyArray<string> } {
  const issues = [] as Array<string>;
  const id     = externalUserId.trim();
  if (id === "") issues.push("external_user_id: is required");
  if (id.length > 200) issues.push("external_user_id: must be at most 200 characters");

  const normalized = {
    name:             clean(input.name),
    email:            clean(input.email)?.toLowerCase() ?? clean(input.email),
    phone:            clean(input.phone)?.replace(/[\s().-]/g, "") ?? clean(input.phone),
    telegram_chat_id: clean(input.telegram_chat_id),
  };

  const checks: ReadonlyArray<readonly [ChannelType, "email" | "phone" | "telegram_chat_id"]> = [
    ["email", "email"], ["sms", "phone"], ["telegram", "telegram_chat_id"],
  ];
  for (const [channel, field] of checks) {
    const value = normalized[field];
    if (typeof value !== "string") continue;
    const problem = validateRecipient(channel, value);
    if (problem) issues.push(`${field}: ${problem}`);
  }

  return issues.length > 0 ? { issues } : { id, input: normalized };
}

export class ExternalSystemsRepo extends Context.Service<
  ExternalSystemsRepo,
  ExternalSystemRepoServiceShape
>()("app/domain/external-systems/ExternalSystemsRepo") {
  static readonly layer = Layer.effect(
    ExternalSystemsRepo,
    Effect.gen(function* () {
      const sql = yield* SqlClient;
      return makeSqlExternalSystemsRepo(sql);
    }),
  );
}

export class ExternalSystems extends Context.Service<
  ExternalSystems,
  ExternalSystemsService
>()("app/domain/external-systems/ExternalSystems") {
  static readonly layer = Layer.effect(
    ExternalSystems,
    Effect.gen(function* () {
      const repo = yield* ExternalSystemsRepo;

      // ---------- external_systems ----------

      const addExternalSystem: ExternalSystemsService["addExternalSystem"] =
        Effect.fn("ExternalSystems.addExternalSystem")(function* (input) {
          return yield* repo.addExternalSystem(input);
        });

      const getExternalSystemById: ExternalSystemsService["getExternalSystemById"] =
        Effect.fn("ExternalSystems.getExternalSystemById")(function* (id) {
          const system = yield* repo.findExternalSystemById(id);
          if (system === null) {
            return yield* new ExternalSystemNotFound({ id });
          }
          return system;
        });

      const listExternalSystems: ExternalSystemsService["listExternalSystems"] =
        Effect.fn("ExternalSystems.listExternalSystems")(function* (input) {
          return yield* repo.listExternalSystems(input);
        });

      const updateExternalSystem: ExternalSystemsService["updateExternalSystem"] =
        Effect.fn("ExternalSystems.updateExternalSystem")(function* (
          id,
          input,
        ) {
          const system = yield* repo.updateExternalSystem(id, input);
          if (system === null) {
            return yield* new ExternalSystemNotFound({ id });
          }
          return system;
        });

      const deleteExternalSystem: ExternalSystemsService["deleteExternalSystem"] =
        Effect.fn("ExternalSystems.deleteExternalSystem")(function* (id) {
          const deleted = yield* repo.deleteExternalSystem(id);
          if (!deleted) {
            return yield* new ExternalSystemNotFound({ id });
          }
        });

      // ---------- external_system_api_keys ----------

      const createApiKey: ExternalSystemsService["createApiKey"] =
        Effect.fn("ExternalSystems.createApiKey")(function* (input) {
          yield* getExternalSystemById(input.external_system_id);
          const generated = generateApiKey();
          const record    = yield* repo.insertApiKey({
            external_system_id: input.external_system_id,
            name:               input.name.trim() || "API key",
            expires_at:         input.expires_at ?? null,
            prefix:             generated.prefix,
            key_hash:           generated.hash,
          });
          return new CreatedApiKey({ key: generated.key, api_key: record });
        });

      const listApiKeys: ExternalSystemsService["listApiKeys"] =
        Effect.fn("ExternalSystems.listApiKeys")(function* (externalSystemId) {
          yield* getExternalSystemById(externalSystemId);
          return yield* repo.listApiKeys(externalSystemId);
        });

      const revokeApiKey: ExternalSystemsService["revokeApiKey"] =
        Effect.fn("ExternalSystems.revokeApiKey")(function* (externalSystemId, keyId) {
          const record = yield* repo.revokeApiKey(externalSystemId, keyId);
          if (record === null) {
            return yield* new ApiKeyNotFound({ id: keyId });
          }
          return record;
        });

      const resolveApiKey: ExternalSystemsService["resolveApiKey"] =
        Effect.fn("ExternalSystems.resolveApiKey")(function* (key) {
          const trimmed = key.trim();
          if (trimmed === "") return null;
          return yield* repo.resolveApiKey(hashApiKey(trimmed));
        });

      // ---------- external users ----------

      const upsertExternalUser: ExternalSystemsService["upsertExternalUser"] =
        Effect.fn("ExternalSystems.upsertExternalUser")(function* (externalSystemId, externalUserId, input) {
          const result = normalizeExternalUser(externalUserId, input);
          if ("issues" in result) {
            return yield* new ExternalUserInvalid({
              message: result.issues.length === 1 ? result.issues[0]! : `${result.issues.length} problems with this user`,
              issues:  [...result.issues],
            });
          }
          return yield* repo.upsertExternalUser(externalSystemId, result.id, result.input);
        });

      const isUserLinked: ExternalSystemsService["isUserLinked"] = (externalSystemId, userId) =>
        repo.isUserLinked(externalSystemId, userId);

      // ---------- external_user_links ----------

      const addExternalUserLink: ExternalSystemsService["addExternalUserLink"] =
        Effect.fn("ExternalSystems.addExternalUserLink")(function* (input) {
          return yield* repo.addExternalUserLink(input);
        });

      const listExternalUserLinksByUser: ExternalSystemsService["listExternalUserLinksByUser"] =
        Effect.fn("ExternalSystems.listExternalUserLinksByUser")(function* (
          userId,
          input,
        ) {
          return yield* repo.listExternalUserLinksByUser(userId, input);
        });

      const listExternalUserLinksBySystem: ExternalSystemsService["listExternalUserLinksBySystem"] =
        Effect.fn("ExternalSystems.listExternalUserLinksBySystem")(function* (
          externalSystemId,
          input,
        ) {
          return yield* repo.listExternalUserLinksBySystem(
            externalSystemId,
            input,
          );
        });

      const deleteExternalUserLink: ExternalSystemsService["deleteExternalUserLink"] =
        Effect.fn("ExternalSystems.deleteExternalUserLink")(function* (id) {
          const deleted = yield* repo.deleteExternalUserLink(id);
          if (!deleted) {
            return yield* new ExternalUserLinkNotFound({ id });
          }
        });

      return {
        addExternalSystem,
        getExternalSystemById,
        listExternalSystems,
        updateExternalSystem,
        deleteExternalSystem,
        createApiKey,
        listApiKeys,
        revokeApiKey,
        resolveApiKey,
        upsertExternalUser,
        isUserLinked,
        addExternalUserLink,
        listExternalUserLinksByUser,
        listExternalUserLinksBySystem,
        deleteExternalUserLink,
      };
    }),
  ).pipe(Layer.provide(ExternalSystemsRepo.layer));
}
