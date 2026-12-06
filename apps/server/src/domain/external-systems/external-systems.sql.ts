import {
  ApiKeyRecord,
  ExternalUserRecord,
  ExternalSystemConflict,
  ExternalSystemRecord,
  ExternalSystemRepoError,
  ExternalUserLinkConflict,
  ExternalUserLinkRecord,
  makeMapSqlError,
  normalizePagination,
  type ExternalSystemRepoOperation,
} from "@repo/schema";
import { Effect } from "effect";
import type { SqlClient } from "effect/unstable/sql/SqlClient";
import type { ExternalSystemRepoService } from "./external-systems.types";

const { toRepoError: toExternalSystemRepoError, mapSqlError } =
  makeMapSqlError<ExternalSystemRepoOperation, ExternalSystemRepoError>(
    (fields) => new ExternalSystemRepoError(fields),
    "Failed to query external systems",
  );

export function makeSqlExternalSystemsRepo(
  sql: SqlClient,
): ExternalSystemRepoService {
  // ---------- external_systems ----------

  // with a few counts, so the systems list says something useful
  const SYSTEM_COLUMNS = sql.literal(`
    id, name, created_at, updated_at, deleted_at,
    (SELECT count(*)::int FROM external_system_api_keys k
      WHERE k.external_system_id = external_systems.id AND k.revoked_at IS NULL
        AND (k.expires_at IS NULL OR k.expires_at > now()))                                   AS active_key_count,
    (SELECT count(*)::int FROM notification_templates t
      WHERE t.external_system_id = external_systems.id AND t.deleted_at IS NULL)              AS template_count,
    (SELECT count(*)::int FROM external_user_links l
      WHERE l.external_system_id = external_systems.id AND l.deleted_at IS NULL)              AS user_count,
    (SELECT count(*)::int FROM notifications n
      WHERE n.external_system_id = external_systems.id AND n.deleted_at IS NULL
        AND n.created_at >= now() - interval '30 days')                                       AS notifications_30d,
    (SELECT max(n.created_at) FROM notifications n
      WHERE n.external_system_id = external_systems.id AND n.deleted_at IS NULL)              AS last_notification_at
  `);

  const addExternalSystem: ExternalSystemRepoService["addExternalSystem"] =
    Effect.fn("ExternalSystemsRepo.addExternalSystem")(function* (input) {
      const rows = yield* sql<ExternalSystemRecord>`
        INSERT INTO external_systems (name)
        VALUES (${input.name})
        RETURNING ${SYSTEM_COLUMNS}
      `.pipe(
        Effect.catchReason(
          "SqlError",
          "UniqueViolation",
          () =>
            new ExternalSystemConflict({
              message: `A system named "${input.name}" already exists`,
            }),
          (_reasons, error) =>
            Effect.fail(toExternalSystemRepoError("addExternalSystem", error)),
        ),
      );

      return new ExternalSystemRecord(rows[0]!);
    });

  const findExternalSystemById: ExternalSystemRepoService["findExternalSystemById"] =
    Effect.fn("ExternalSystemsRepo.findExternalSystemById")(function* (id) {
      const rows = yield* sql<ExternalSystemRecord>`
        SELECT ${SYSTEM_COLUMNS}
        FROM external_systems
        WHERE id = ${id} AND deleted_at IS NULL
      `.pipe(mapSqlError("findExternalSystemById"));

      return rows[0] ? new ExternalSystemRecord(rows[0]) : null;
    });

  const listExternalSystems: ExternalSystemRepoService["listExternalSystems"] =
    Effect.fn("ExternalSystemsRepo.listExternalSystems")(function* (input) {
      const { skip, limit } = normalizePagination(input);
      const namePattern = input.name ? `%${input.name}%` : null;

      const rows = yield* sql<
        ExternalSystemRecord & { readonly total_count: number }
      >`
        SELECT ${SYSTEM_COLUMNS},
               COUNT(*) OVER()::int AS total_count
        FROM external_systems
        WHERE deleted_at IS NULL
          AND (${namePattern}::text IS NULL OR name ILIKE ${namePattern})
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${skip}
      `.pipe(mapSqlError("listExternalSystems"));

      return {
        items: rows.map((row) => new ExternalSystemRecord(row)),
        total: rows[0]?.total_count ?? 0,
        skip,
        limit,
      };
    });

  const updateExternalSystem: ExternalSystemRepoService["updateExternalSystem"] =
    Effect.fn("ExternalSystemsRepo.updateExternalSystem")(function* (
      id,
      input,
    ) {
      const rows = yield* sql<ExternalSystemRecord>`
        UPDATE external_systems
        SET
          name = COALESCE(${input.name ?? null}, name),
          updated_at = now()
        WHERE id = ${id} AND deleted_at IS NULL
        RETURNING ${SYSTEM_COLUMNS}
      `.pipe(
        Effect.catchReason(
          "SqlError",
          "UniqueViolation",
          () =>
            new ExternalSystemConflict({
              message: `A system named "${input.name}" already exists`,
            }),
          (_reasons, error) =>
            Effect.fail(
              toExternalSystemRepoError("updateExternalSystem", error),
            ),
        ),
      );

      return rows[0] ? new ExternalSystemRecord(rows[0]) : null;
    });

  const deleteExternalSystem: ExternalSystemRepoService["deleteExternalSystem"] =
    Effect.fn("ExternalSystemsRepo.deleteExternalSystem")(function* (id) {
      const rows = yield* sql<{ id: string }>`
        UPDATE external_systems
        SET deleted_at = now()
        WHERE id = ${id} AND deleted_at IS NULL
        RETURNING id
      `.pipe(mapSqlError("deleteExternalSystem"));

      return rows.length > 0;
    });

  // ---------- external_system_api_keys ----------

  const API_KEY_COLUMNS = sql.literal(
    "id, external_system_id, name, prefix, created_at, expires_at, last_used_at, revoked_at",
  );

  const insertApiKey: ExternalSystemRepoService["insertApiKey"] =
    Effect.fn("ExternalSystemsRepo.insertApiKey")(function* (input) {
      const rows = yield* sql<ApiKeyRecord>`
        INSERT INTO external_system_api_keys (external_system_id, name, prefix, key_hash, expires_at)
        VALUES (${input.external_system_id}, ${input.name}, ${input.prefix}, ${input.key_hash}, ${input.expires_at ?? null})
        RETURNING ${API_KEY_COLUMNS}
      `.pipe(
        Effect.catchReason(
          "SqlError",
          "UniqueViolation",
          // 256 random bits colliding: practically never, but don't 500 on it
          () => new ExternalSystemConflict({ message: "Generated key collided; try again" }),
          (_reasons, error) => Effect.fail(toExternalSystemRepoError("addApiKey", error)),
        ),
      );

      return new ApiKeyRecord(rows[0]!);
    });

  const listApiKeys: ExternalSystemRepoService["listApiKeys"] =
    Effect.fn("ExternalSystemsRepo.listApiKeys")(function* (externalSystemId) {
      const rows = yield* sql<ApiKeyRecord>`
        SELECT ${API_KEY_COLUMNS}
        FROM external_system_api_keys
        WHERE external_system_id = ${externalSystemId}
        ORDER BY (revoked_at IS NULL) DESC, created_at DESC
      `.pipe(mapSqlError("listApiKeys"));

      return rows.map((row) => new ApiKeyRecord(row));
    });

  const revokeApiKey: ExternalSystemRepoService["revokeApiKey"] =
    Effect.fn("ExternalSystemsRepo.revokeApiKey")(function* (externalSystemId, keyId) {
      // revoking twice keeps the first time
      const rows = yield* sql<ApiKeyRecord>`
        UPDATE external_system_api_keys
        SET revoked_at = COALESCE(revoked_at, now())
        WHERE id = ${keyId} AND external_system_id = ${externalSystemId}
        RETURNING ${API_KEY_COLUMNS}
      `.pipe(mapSqlError("revokeApiKey"));

      return rows[0] ? new ApiKeyRecord(rows[0]) : null;
    });

  const resolveApiKey: ExternalSystemRepoService["resolveApiKey"] =
    Effect.fn("ExternalSystemsRepo.resolveApiKey")(function* (keyHash) {
      // last_used_at is written at most once a minute per key, not on every send
      const rows = yield* sql<{ key_id: string; external_system_id: string }>`
        WITH found AS (
          SELECT k.id, k.external_system_id, k.last_used_at
          FROM external_system_api_keys k
          JOIN external_systems s ON s.id = k.external_system_id AND s.deleted_at IS NULL
          WHERE k.key_hash = ${keyHash}
            AND k.revoked_at IS NULL
            AND (k.expires_at IS NULL OR k.expires_at > now())
        ), touched AS (
          UPDATE external_system_api_keys k
          SET last_used_at = now()
          FROM found f
          WHERE k.id = f.id AND (f.last_used_at IS NULL OR f.last_used_at < now() - interval '1 minute')
        )
        SELECT id AS key_id, external_system_id FROM found
      `.pipe(mapSqlError("resolveApiKey"));

      return rows[0] ?? null;
    });

  // ---------- external users ----------

  // the contact fields an external system sends, per channel
  const CONTACT_FIELDS = [
    ["email",    "email"],
    ["sms",      "phone"],
    ["telegram", "telegram_chat_id"],
  ] as const;

  const upsertExternalUser: ExternalSystemRepoService["upsertExternalUser"] =
    Effect.fn("ExternalSystemsRepo.upsertExternalUser")(function* (externalSystemId, externalUserId, input) {
      const work = Effect.gen(function* () {
        // serialize concurrent first sends for the same external user
        yield* sql`SELECT pg_advisory_xact_lock(hashtext(${`${externalSystemId}:${externalUserId}`}))`;

        const [link] = yield* sql<{ user_id: string }>`
          SELECT user_id FROM external_user_links
          WHERE external_system_id = ${externalSystemId} AND external_user_id = ${externalUserId}
            AND deleted_at IS NULL
        `;

        let userId: string;
        let created = false;
        if (link) {
          userId = link.user_id;
        } else {
          const [user] = yield* sql<{ id: string }>`
            INSERT INTO users (name) VALUES (${input.name ?? null}) RETURNING id
          `;
          userId  = user!.id;
          created = true;
          yield* sql`
            INSERT INTO external_user_links (external_system_id, external_user_id, user_id)
            VALUES (${externalSystemId}, ${externalUserId}, ${userId})
          `;
        }

        if (!created && input.name !== undefined) {
          yield* sql`UPDATE users SET name = ${input.name}, updated_at = now() WHERE id = ${userId}`;
        }

        for (const [channel, field] of CONTACT_FIELDS) {
          const value = input[field];
          if (value === undefined) continue;
          if (value === null) {
            yield* sql`
              UPDATE user_contacts SET deleted_at = now(), updated_at = now()
              WHERE user_id = ${userId} AND channel = ${channel}::channel_type AND deleted_at IS NULL
            `;
            continue;
          }
          // the external system vouches for the address; a Telegram chat id
          // only exists once the user has started the bot, so it counts as linked
          const updated = yield* sql<{ id: string }>`
            UPDATE user_contacts SET address = ${value}, linked = TRUE, updated_at = now()
            WHERE user_id = ${userId} AND channel = ${channel}::channel_type AND deleted_at IS NULL
            RETURNING id
          `;
          if (updated.length === 0) {
            yield* sql`
              INSERT INTO user_contacts (user_id, channel, address, linked, verified)
              VALUES (${userId}, ${channel}::channel_type, ${value}, TRUE, FALSE)
            `;
          }
        }

        const [row] = yield* sql<{
          name: string | null; email: string | null; phone: string | null; telegram_chat_id: string | null;
        }>`
          SELECT u.name,
                 (SELECT address FROM user_contacts WHERE user_id = u.id AND channel = 'email'    AND deleted_at IS NULL) AS email,
                 (SELECT address FROM user_contacts WHERE user_id = u.id AND channel = 'sms'      AND deleted_at IS NULL) AS phone,
                 (SELECT address FROM user_contacts WHERE user_id = u.id AND channel = 'telegram' AND deleted_at IS NULL) AS telegram_chat_id
          FROM users u WHERE u.id = ${userId}
        `;

        return new ExternalUserRecord({
          user_id:            userId,
          external_system_id: externalSystemId,
          external_user_id:   externalUserId,
          name:               row?.name ?? null,
          email:              row?.email ?? null,
          phone:              row?.phone ?? null,
          telegram_chat_id:   row?.telegram_chat_id ?? null,
          created,
        });
      });

      return yield* sql.withTransaction(work).pipe(mapSqlError("upsertExternalUser"));
    });

  const isUserLinked: ExternalSystemRepoService["isUserLinked"] =
    Effect.fn("ExternalSystemsRepo.isUserLinked")(function* (externalSystemId, userId) {
      const rows = yield* sql<{ one: number }>`
        SELECT 1 AS one FROM external_user_links
        WHERE external_system_id = ${externalSystemId} AND user_id = ${userId} AND deleted_at IS NULL
        LIMIT 1
      `.pipe(mapSqlError("isUserLinked"));
      return rows.length > 0;
    });

  // ---------- external_user_links ----------

  const addExternalUserLink: ExternalSystemRepoService["addExternalUserLink"] =
    Effect.fn("ExternalSystemsRepo.addExternalUserLink")(function* (input) {
      const rows = yield* sql<ExternalUserLinkRecord>`
        WITH inserted AS (
          INSERT INTO external_user_links (external_system_id, external_user_id, user_id)
          VALUES (${input.external_system_id}, ${input.external_user_id}, ${input.user_id})
          RETURNING id, external_system_id, external_user_id, user_id, created_at, updated_at, deleted_at
        )
        SELECT i.*, s.name AS system_name,
               COALESCE(NULLIF(btrim(u.name), ''), i.external_user_id) AS user_display_name
        FROM inserted i
        JOIN external_systems s ON s.id = i.external_system_id
        JOIN users u            ON u.id = i.user_id
      `.pipe(
        Effect.catchReason(
          "SqlError",
          "UniqueViolation",
          () =>
            new ExternalUserLinkConflict({
              message: `External user "${input.external_user_id}" is already linked for this system`,
            }),
          (_reasons, error) =>
            Effect.fail(
              toExternalSystemRepoError("addExternalUserLink", error),
            ),
        ),
      );

      return new ExternalUserLinkRecord(rows[0]!);
    });

  const listExternalUserLinksByUser: ExternalSystemRepoService["listExternalUserLinksByUser"] =
    Effect.fn("ExternalSystemsRepo.listExternalUserLinksByUser")(function* (
      userId,
      input,
    ) {
      const { skip, limit } = normalizePagination(input);

      const rows = yield* sql<
        ExternalUserLinkRecord & { readonly total_count: number }
      >`
        SELECT l.id, l.external_system_id, l.external_user_id, l.user_id, l.created_at, l.updated_at, l.deleted_at,
               s.name AS system_name, ul.display_name AS user_display_name,
               COUNT(*) OVER()::int AS total_count
        FROM external_user_links l
        JOIN external_systems s ON s.id = l.external_system_id
        JOIN user_labels ul     ON ul.id = l.user_id
        WHERE l.user_id = ${userId} AND l.deleted_at IS NULL
        ORDER BY l.created_at DESC
        LIMIT ${limit} OFFSET ${skip}
      `.pipe(mapSqlError("listExternalUserLinksByUser"));

      return {
        items: rows.map((row) => new ExternalUserLinkRecord(row)),
        total: rows[0]?.total_count ?? 0,
        skip,
        limit,
      };
    });

  const listExternalUserLinksBySystem: ExternalSystemRepoService["listExternalUserLinksBySystem"] =
    Effect.fn("ExternalSystemsRepo.listExternalUserLinksBySystem")(function* (
      externalSystemId,
      input,
    ) {
      const { skip, limit } = normalizePagination(input);

      const rows = yield* sql<
        ExternalUserLinkRecord & { readonly total_count: number }
      >`
        SELECT l.id, l.external_system_id, l.external_user_id, l.user_id, l.created_at, l.updated_at, l.deleted_at,
               s.name AS system_name, ul.display_name AS user_display_name,
               COUNT(*) OVER()::int AS total_count
        FROM external_user_links l
        JOIN external_systems s ON s.id = l.external_system_id
        JOIN user_labels ul     ON ul.id = l.user_id
        WHERE l.external_system_id = ${externalSystemId} AND l.deleted_at IS NULL
        ORDER BY l.created_at DESC
        LIMIT ${limit} OFFSET ${skip}
      `.pipe(mapSqlError("listExternalUserLinksBySystem"));

      return {
        items: rows.map((row) => new ExternalUserLinkRecord(row)),
        total: rows[0]?.total_count ?? 0,
        skip,
        limit,
      };
    });

  const deleteExternalUserLink: ExternalSystemRepoService["deleteExternalUserLink"] =
    Effect.fn("ExternalSystemsRepo.deleteExternalUserLink")(function* (id) {
      const rows = yield* sql<{ id: string }>`
        UPDATE external_user_links
        SET deleted_at = now()
        WHERE id = ${id} AND deleted_at IS NULL
        RETURNING id
      `.pipe(mapSqlError("deleteExternalUserLink"));

      return rows.length > 0;
    });

  return {
    addExternalSystem,
    findExternalSystemById,
    listExternalSystems,
    updateExternalSystem,
    deleteExternalSystem,
    insertApiKey,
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
}
