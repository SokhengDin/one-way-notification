import type { Effect } from "effect";
import type {
  ApiKeyNotFound,
  ApiKeyRecord,
  CreatedApiKey,
  ExternalSystemConflict,
  ExternalSystemNotFound,
  ExternalSystemRecord,
  ExternalSystemRepoError,
  ExternalUserLinkConflict,
  ExternalUserLinkNotFound,
  ExternalUserInput,
  ExternalUserInvalid,
  ExternalUserLinkRecord,
  ExternalUserRecord,
  PaginatedResult,
  PaginationInput,
} from "@repo/schema";

// ---------- external_systems ----------

export interface AddExternalSystem {
  readonly name: string;
}

export interface UpdateExternalSystem {
  readonly name?: string;
}

// ---------- external_system_api_keys ----------

export interface AddApiKey {
  readonly external_system_id: string;
  readonly name: string;
  readonly expires_at?: Date | null;
}

export interface InsertApiKey extends AddApiKey {
  readonly prefix: string;
  readonly key_hash: string;
}

/** Who an incoming X-Api-Key belongs to. */
export interface ResolvedApiKey {
  readonly key_id: string;
  readonly external_system_id: string;
}

export interface ListExternalSystemsInput extends PaginationInput {
  readonly name?: string;
}

// ---------- external_user_links ----------

export interface AddExternalUserLink {
  readonly external_system_id: string;
  readonly external_user_id: string;
  readonly user_id: string;
}

export interface ExternalSystemRepoService {
  // external_systems
  readonly addExternalSystem: (
    input: AddExternalSystem,
  ) => Effect.Effect<
    ExternalSystemRecord,
    ExternalSystemRepoError | ExternalSystemConflict
  >;

  readonly findExternalSystemById: (
    id: string,
  ) => Effect.Effect<ExternalSystemRecord | null, ExternalSystemRepoError>;

  readonly listExternalSystems: (
    input: ListExternalSystemsInput,
  ) => Effect.Effect<
    PaginatedResult<ExternalSystemRecord>,
    ExternalSystemRepoError
  >;

  readonly updateExternalSystem: (
    id: string,
    input: UpdateExternalSystem,
  ) => Effect.Effect<
    ExternalSystemRecord | null,
    ExternalSystemRepoError | ExternalSystemConflict
  >;

  readonly deleteExternalSystem: (
    id: string,
  ) => Effect.Effect<boolean, ExternalSystemRepoError>;

  // external_system_api_keys
  readonly insertApiKey: (
    input: InsertApiKey,
  ) => Effect.Effect<ApiKeyRecord, ExternalSystemRepoError | ExternalSystemConflict>;

  readonly listApiKeys: (
    externalSystemId: string,
  ) => Effect.Effect<ReadonlyArray<ApiKeyRecord>, ExternalSystemRepoError>;

  readonly revokeApiKey: (
    externalSystemId: string,
    keyId: string,
  ) => Effect.Effect<ApiKeyRecord | null, ExternalSystemRepoError>;

  /** A working key (not revoked, not expired, system not deleted) by its hash; marks it used. */
  readonly resolveApiKey: (
    keyHash: string,
  ) => Effect.Effect<ResolvedApiKey | null, ExternalSystemRepoError>;

  // external users
  /** Finds or creates the user behind (system, external user id) and applies the given name and contacts. */
  readonly upsertExternalUser: (
    externalSystemId: string,
    externalUserId: string,
    input: ExternalUserInput,
  ) => Effect.Effect<ExternalUserRecord, ExternalSystemRepoError>;

  readonly isUserLinked: (
    externalSystemId: string,
    userId: string,
  ) => Effect.Effect<boolean, ExternalSystemRepoError>;

  // external_user_links
  readonly addExternalUserLink: (
    input: AddExternalUserLink,
  ) => Effect.Effect<
    ExternalUserLinkRecord,
    ExternalSystemRepoError | ExternalUserLinkConflict
  >;

  readonly listExternalUserLinksByUser: (
    userId: string,
    input: PaginationInput,
  ) => Effect.Effect<
    PaginatedResult<ExternalUserLinkRecord>,
    ExternalSystemRepoError
  >;

  readonly listExternalUserLinksBySystem: (
    externalSystemId: string,
    input: PaginationInput,
  ) => Effect.Effect<
    PaginatedResult<ExternalUserLinkRecord>,
    ExternalSystemRepoError
  >;

  readonly deleteExternalUserLink: (
    id: string,
  ) => Effect.Effect<boolean, ExternalSystemRepoError>;
}

export interface ExternalSystemsService {
  // external_systems
  readonly addExternalSystem: (
    input: AddExternalSystem,
  ) => Effect.Effect<
    ExternalSystemRecord,
    ExternalSystemRepoError | ExternalSystemConflict
  >;

  readonly getExternalSystemById: (
    id: string,
  ) => Effect.Effect<
    ExternalSystemRecord,
    ExternalSystemRepoError | ExternalSystemNotFound
  >;

  readonly listExternalSystems: (
    input: ListExternalSystemsInput,
  ) => Effect.Effect<
    PaginatedResult<ExternalSystemRecord>,
    ExternalSystemRepoError
  >;

  readonly updateExternalSystem: (
    id: string,
    input: UpdateExternalSystem,
  ) => Effect.Effect<
    ExternalSystemRecord,
    ExternalSystemRepoError | ExternalSystemNotFound | ExternalSystemConflict
  >;

  readonly deleteExternalSystem: (
    id: string,
  ) => Effect.Effect<
    void,
    ExternalSystemRepoError | ExternalSystemNotFound
  >;

  // external_system_api_keys
  readonly createApiKey: (
    input: AddApiKey,
  ) => Effect.Effect<
    CreatedApiKey,
    ExternalSystemRepoError | ExternalSystemNotFound | ExternalSystemConflict
  >;

  readonly listApiKeys: (
    externalSystemId: string,
  ) => Effect.Effect<
    ReadonlyArray<ApiKeyRecord>,
    ExternalSystemRepoError | ExternalSystemNotFound
  >;

  readonly revokeApiKey: (
    externalSystemId: string,
    keyId: string,
  ) => Effect.Effect<ApiKeyRecord, ExternalSystemRepoError | ApiKeyNotFound>;

  /** The system an X-Api-Key belongs to, or null when the key doesn't work. */
  readonly resolveApiKey: (
    key: string,
  ) => Effect.Effect<ResolvedApiKey | null, ExternalSystemRepoError>;

  // external users
  /** Validates, then finds or creates the user and applies name and contacts. */
  readonly upsertExternalUser: (
    externalSystemId: string,
    externalUserId: string,
    input: ExternalUserInput,
  ) => Effect.Effect<ExternalUserRecord, ExternalSystemRepoError | ExternalUserInvalid>;

  readonly isUserLinked: (
    externalSystemId: string,
    userId: string,
  ) => Effect.Effect<boolean, ExternalSystemRepoError>;

  // external_user_links
  readonly addExternalUserLink: (
    input: AddExternalUserLink,
  ) => Effect.Effect<
    ExternalUserLinkRecord,
    ExternalSystemRepoError | ExternalUserLinkConflict
  >;

  readonly listExternalUserLinksByUser: (
    userId: string,
    input: PaginationInput,
  ) => Effect.Effect<
    PaginatedResult<ExternalUserLinkRecord>,
    ExternalSystemRepoError
  >;

  readonly listExternalUserLinksBySystem: (
    externalSystemId: string,
    input: PaginationInput,
  ) => Effect.Effect<
    PaginatedResult<ExternalUserLinkRecord>,
    ExternalSystemRepoError
  >;

  readonly deleteExternalUserLink: (
    id: string,
  ) => Effect.Effect<
    void,
    ExternalSystemRepoError | ExternalUserLinkNotFound
  >;
}
