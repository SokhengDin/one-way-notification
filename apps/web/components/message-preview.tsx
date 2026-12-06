"use client";

// What a notification's message looks like on each channel: its templates
// rendered with the payload the external system sent.

import type { ChannelType, NotificationTemplateRecord } from "@repo/schema";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { renderNotificationTemplate } from "../lib/api/notifications";
import { errorMessage } from "../lib/errors";
import { Card } from "./card";
import { Segmented } from "./segmented";

const CHANNEL_LABEL: Record<ChannelType, string> = { email: "Email", sms: "SMS", telegram: "Telegram" };

interface MessagePreviewProps {
  readonly templates: ReadonlyArray<NotificationTemplateRecord>;
  readonly payload:   Record<string, unknown>;
}

export function MessagePreview({ templates, payload }: MessagePreviewProps) {
  const [picked, setPicked] = useState<string | undefined>();
  const templateId = picked ?? templates[0]?.id;

  const renderQuery = useQuery({
    queryKey: ["notification-message", templateId, payload],
    queryFn:  () => renderNotificationTemplate(templateId!, payload),
    enabled:  !!templateId,
  });
  const result = renderQuery.data?.data;

  if (templates.length === 0) return null;

  return (
    <Card
      title="Message"
      actions={
        templates.length > 1 && (
          <Segmented
            label="Channel"
            value={templateId!}
            onChange={setPicked}
            options={templates.map((template) => ({ value: template.id, label: CHANNEL_LABEL[template.channel] }))}
          />
        )
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          Rendered from the template as it is now, with the payload this notification carried.
        </p>

        {renderQuery.isLoading && <div className="h-40 animate-pulse rounded-md bg-muted" />}

        {renderQuery.isError && (
          <p className="text-sm text-destructive" role="alert">
            {errorMessage(renderQuery.error, "Could not render this message.")}
          </p>
        )}

        {result && (
          <>
            {result.subject !== null && (
              <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
                <span className="text-muted-foreground">Subject: </span>
                <span className="font-medium" data-testid="message-subject">{result.subject}</span>
              </div>
            )}

            {result.channel === "email" ? (
              // sandbox="" — no scripts, no forms, no top navigation; images still load
              <iframe
                title="Email message"
                sandbox=""
                srcDoc={result.body}
                className="h-[480px] w-full rounded-md border bg-white"
                data-testid="message-frame"
              />
            ) : (
              <div className="flex">
                <div
                  className="max-w-md whitespace-pre-wrap break-words rounded-2xl rounded-bl-sm bg-muted px-4 py-2.5 text-sm"
                  data-testid="message-text"
                >
                  {result.body}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
