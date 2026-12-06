import { Schema } from "effect";

export class ExternalSystemRecord extends Schema.Class<ExternalSystemRecord>(
  "ExternalSystemRecord",
)({
  id: Schema.String,
  name: Schema.String,
  // keys that work right now (not revoked, not expired)
  active_key_count: Schema.Int,
  // activity, for the list
  template_count: Schema.Int,
  user_count: Schema.Int,
  notifications_30d: Schema.Int,
  last_notification_at: Schema.NullOr(Schema.Date),
  created_at: Schema.Date,
  updated_at: Schema.NullOr(Schema.Date),
  deleted_at: Schema.NullOr(Schema.Date),
}) {}

export class ExternalUserLinkRecord extends Schema.Class<ExternalUserLinkRecord>(
  "ExternalUserLinkRecord",
)({
  id: Schema.String,
  external_system_id: Schema.String,
  external_user_id: Schema.String,
  user_id: Schema.String,
  // readable labels for the dashboard
  system_name: Schema.String,
  user_display_name: Schema.String,
  created_at: Schema.Date,
  updated_at: Schema.NullOr(Schema.Date),
  deleted_at: Schema.NullOr(Schema.Date),
}) {}

/** An API key as admins see it: never the key itself, only its prefix. */
export class ApiKeyRecord extends Schema.Class<ApiKeyRecord>("ApiKeyRecord")({
  id: Schema.String,
  external_system_id: Schema.String,
  name: Schema.String,
  prefix: Schema.String,
  created_at: Schema.Date,
  expires_at: Schema.NullOr(Schema.Date),
  last_used_at: Schema.NullOr(Schema.Date),
  revoked_at: Schema.NullOr(Schema.Date),
}) {}

/** A key just created: the only time the full key is returned. */
export class CreatedApiKey extends Schema.Class<CreatedApiKey>("CreatedApiKey")({
  key: Schema.String,
  api_key: ApiKeyRecord,
}) {}

/**
 * A user as an external system knows them: its own id for them, plus the
 * contacts to reach them on. Absent fields are left as they are; null
 * removes a contact.
 */
export const ExternalUserInput = Schema.Struct({
  name: Schema.optional(Schema.NullOr(Schema.String)),
  email: Schema.optional(Schema.NullOr(Schema.String)),
  phone: Schema.optional(Schema.NullOr(Schema.String)),
  telegram_chat_id: Schema.optional(Schema.NullOr(Schema.String)),
});

export type ExternalUserInput = typeof ExternalUserInput.Type;

/** A notification's recipient, named by the external system's own user id. */
export const ExternalRecipient = Schema.Struct({
  external_user_id: Schema.String,
  ...ExternalUserInput.fields,
});

export type ExternalRecipient = typeof ExternalRecipient.Type;

export class ExternalUserRecord extends Schema.Class<ExternalUserRecord>("ExternalUserRecord")({
  user_id: Schema.String,
  external_system_id: Schema.String,
  external_user_id: Schema.String,
  name: Schema.NullOr(Schema.String),
  email: Schema.NullOr(Schema.String),
  phone: Schema.NullOr(Schema.String),
  telegram_chat_id: Schema.NullOr(Schema.String),
  // true when this call created the user
  created: Schema.Boolean,
}) {}
