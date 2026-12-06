import { Api, NotificationUndeliverable, ok, Unauthorized } from "@repo/schema";
import { Effect, Layer } from "effect";
import { HttpApiBuilder } from "effect/unstable/httpapi";
import { apiKeyHeader, requireApiKeySystem } from "../external-systems/api-key-auth";
import { ExternalSystems } from "../external-systems/external-systems";
import { Notifications } from "./notifications";

export const NotificationsApiHandlers = HttpApiBuilder.group(
  Api,
  "notifications",
  Effect.fn(function* (handlers) {
    const notifications   = yield* Notifications;
    const externalSystems = yield* ExternalSystems;

    return handlers
      // ---------- notification_templates ----------
      .handle("listNotificationTemplates", ({ query }) =>
        notifications
          .listNotificationTemplates(query)
          .pipe(Effect.map((data) => ok(data))),
      )
      .handle("addNotificationTemplate", ({ payload }) =>
        notifications
          .addNotificationTemplate(payload)
          .pipe(Effect.map((data) => ok(data, 201, "Created"))),
      )
      .handle("getNotificationTemplateById", ({ params }) =>
        notifications
          .getNotificationTemplateById(params.id)
          .pipe(Effect.map((data) => ok(data))),
      )
      .handle("updateNotificationTemplate", ({ params, payload }) =>
        notifications
          .updateNotificationTemplate(params.id, payload)
          .pipe(Effect.map((data) => ok(data))),
      )
      .handle("renderNotificationTemplate", ({ params, payload }) =>
        notifications
          .renderNotificationTemplate(params.id, payload.payload)
          .pipe(Effect.map((data) => ok(data))),
      )
      .handle("previewNotificationTemplate", ({ payload }) =>
        notifications
          .previewNotificationTemplate(payload)
          .pipe(Effect.map((data) => ok(data))),
      )
      .handle("deleteNotificationTemplate", ({ params }) =>
        notifications.deleteNotificationTemplate(params.id),
      )
      // ---------- notifications ----------
      .handle("listNotifications", ({ query }) =>
        notifications
          .listNotifications(query)
          .pipe(Effect.map((data) => ok(data))),
      )
      .handle("addNotification", ({ payload }) =>
        Effect.gen(function* () {
          // External systems authenticate with their API key, which also says
          // who they are; the auth middleware only lets a key-less request
          // through for a signed-in administrator (the dashboard's "New
          // notification"), who names the system.
          const apiKey = yield* apiKeyHeader;
          const viaKey = apiKey !== undefined;

          let systemId: string;
          if (viaKey) {
            systemId = yield* requireApiKeySystem(apiKey);
            if (payload.external_system_id !== undefined && payload.external_system_id !== systemId) {
              return yield* new Unauthorized({ message: "X-Api-Key is not valid for this external system" });
            }
          } else if (payload.external_system_id !== undefined) {
            systemId = payload.external_system_id;
          } else {
            return yield* new NotificationUndeliverable({ message: "external_system_id: is required" });
          }

          if ((payload.user_id === undefined) === (payload.recipient === undefined)) {
            return yield* new NotificationUndeliverable({
              message: "Send either user_id or recipient (with your own external_user_id), not both",
            });
          }

          let userId: string;
          if (payload.recipient !== undefined) {
            const { external_user_id, ...contacts } = payload.recipient;
            userId = (yield* externalSystems.upsertExternalUser(systemId, external_user_id, contacts)).user_id;
          } else {
            userId = payload.user_id!;
            // a system only reaches users it is linked to
            if (viaKey && !(yield* externalSystems.isUserLinked(systemId, userId))) {
              return yield* new NotificationUndeliverable({
                message: "user_id: this user isn't linked to your system; send recipient.external_user_id instead",
              });
            }
          }

          const data = yield* notifications.addNotification({
            external_system_id: systemId,
            user_id:            userId,
            event_type:         payload.event_type,
            payload:            payload.payload,
            idempotency_key:    payload.idempotency_key,
            channels:           payload.channels,
          });
          return ok(data, 201, "Created");
        }).pipe(Effect.provideService(ExternalSystems, externalSystems)),
      )
      .handle("getNotificationById", ({ params }) =>
        notifications
          .getNotificationById(params.id)
          .pipe(Effect.map((data) => ok(data))),
      )
      // ---------- notification_deliveries ----------
      .handle("listNotificationDeliveries", ({ params, query }) =>
        notifications
          .listNotificationDeliveries(params.notificationId, query)
          .pipe(Effect.map((data) => ok(data))),
      )
      .handle("updateNotificationDeliveryStatus", ({ params, payload }) =>
        notifications
          .updateNotificationDeliveryStatus(params.id, payload)
          .pipe(Effect.map((data) => ok(data))),
      );
  }),
).pipe(Layer.provide([Notifications.layer, ExternalSystems.layer]));
