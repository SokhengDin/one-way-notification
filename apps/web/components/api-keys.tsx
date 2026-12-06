"use client";

// An external system's API keys: create (shown once), see when each was last
// used, revoke. Plus a ready-to-copy example of calling the API with one.

import type { ApiKeyRecord } from "@repo/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Copy, KeyRound, Plus } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { createApiKey, listApiKeys, revokeApiKey } from "../lib/api/external-systems";
import { errorMessage } from "../lib/errors";
import { formatDateTime, timeAgo } from "../lib/format";
import { Button } from "./button";
import { Card } from "./card";
import { ConfirmButton } from "./confirm-button";
import { DataTable, type DataTableColumn } from "./data-table";
import { SelectField, TextField } from "./form-field";

const EXPIRY_OPTIONS = [
  { value: "never", label: "Never" },
  { value: "30",    label: "In 30 days" },
  { value: "90",    label: "In 90 days" },
  { value: "365",   label: "In 1 year" },
] as const;

type KeyState = "active" | "expired" | "revoked";

const keyState = (key: ApiKeyRecord): KeyState =>
  key.revoked_at ? "revoked" : key.expires_at && new Date(key.expires_at).getTime() <= Date.now() ? "expired" : "active";

const STATE_CLASSES: Record<KeyState, string> = {
  active:  "bg-success/15 text-success",
  expired: "bg-warning/20 text-warning-foreground",
  revoked: "bg-muted text-muted-foreground",
};

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      {copied ? "Copied" : label}
    </Button>
  );
}

export function ApiKeys({ systemId }: { systemId: string }) {
  const queryClient = useQueryClient();
  const keysQuery = useQuery({
    queryKey: ["api-keys", systemId],
    queryFn:  () => listApiKeys(systemId),
  });
  const keys = keysQuery.data?.data ?? [];

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["api-keys", systemId] });
    void queryClient.invalidateQueries({ queryKey: ["external-system", systemId] });
  };

  const [open, setOpen]       = useState(false);
  const [name, setName]       = useState("");
  const [expiry, setExpiry]   = useState<string>("never");
  const [created, setCreated] = useState<string | null>(null);

  const create = useMutation({
    meta: { inline: true },
    mutationFn: () =>
      createApiKey(systemId, {
        name:       name.trim() || "API key",
        expires_at: expiry === "never" ? null : new Date(Date.now() + Number(expiry) * 86_400_000),
      }),
    onSuccess: (response) => {
      setCreated(response.data.key);
      refresh();
    },
  });

  const revoke = useMutation({
    meta: { success: "Key revoked: it stops working right away", error: "Could not revoke the key" },
    mutationFn: (keyId: string) => revokeApiKey(systemId, keyId),
    onSuccess:  refresh,
  });

  const openDialog = () => {
    setName("");
    setExpiry("never");
    setCreated(null);
    create.reset();
    setOpen(true);
  };

  const columns: ReadonlyArray<DataTableColumn<ApiKeyRecord>> = [
    {
      header: "Name",
      cell: (row) => (
        <div className="flex flex-col">
          <span className="font-medium">{row.name}</span>
          <span className="font-mono text-xs text-muted-foreground">{row.prefix}…</span>
        </div>
      ),
    },
    {
      header: "Status",
      cell: (row) => {
        const state = keyState(row);
        return (
          <Badge variant="outline" className={cn("border-transparent capitalize", STATE_CLASSES[state])}>
            {state}
          </Badge>
        );
      },
    },
    {
      header: "Created",
      className: "whitespace-nowrap text-muted-foreground",
      cell: (row) => <span title={formatDateTime(row.created_at)}>{timeAgo(row.created_at)}</span>,
    },
    {
      header: "Expires",
      className: "whitespace-nowrap text-muted-foreground",
      cell: (row) => (row.expires_at ? formatDateTime(row.expires_at) : "Never"),
    },
    {
      header: "Last used",
      className: "whitespace-nowrap text-muted-foreground",
      cell: (row) => (row.last_used_at ? <span title={formatDateTime(row.last_used_at)}>{timeAgo(row.last_used_at)}</span> : "Not yet"),
    },
    {
      header: "",
      className: "text-right",
      stickyEnd: true,
      cell: (row) =>
        keyState(row) === "revoked" ? null : (
          <ConfirmButton
            label="Revoke"
            title={`Revoke "${row.name}"?`}
            description="Requests with this key are refused from now on. Create a new key first if the system still needs to send."
            confirmLabel="Revoke key"
            pendingLabel="Revoking…"
            variant="outline"
            size="sm"
            isPending={revoke.isPending && revoke.variables === row.id}
            onConfirm={() => revoke.mutate(row.id)}
          />
        ),
    },
  ];

  return (
    <Card
      title="API keys"
      actions={
        <Button type="button" onClick={openDialog}>
          <Plus className="size-4" />
          Create key
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          Your system sends its key in the <code className="rounded bg-muted px-1 font-mono text-xs">X-Api-Key</code> header.
          Keep one key per environment, and revoke a key the moment it may have leaked.
        </p>
        <DataTable
          columns={columns}
          data={keysQuery.data ? { items: keys, total: keys.length, skip: 0, limit: Math.max(keys.length, 1) } : undefined}
          rowKey={(row) => row.id}
          isLoading={keysQuery.isLoading}
          error={keysQuery.error}
          emptyMessage="No API keys yet, so this system can't send. Create one to connect it."
          emptyAction={
            <Button type="button" onClick={openDialog}>
              <KeyRound className="size-4" />
              Create the first key
            </Button>
          }
        />
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {created === null ? (
            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                create.mutate();
              }}
            >
              <DialogHeader>
                <DialogTitle>Create an API key</DialogTitle>
                <DialogDescription>The key is shown once, right after you create it.</DialogDescription>
              </DialogHeader>
              {create.isError && (
                <p className="text-sm text-destructive" role="alert">{errorMessage(create.error, "Could not create the key.")}</p>
              )}
              <TextField
                label="Name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. production"
                hint="Where this key is used, so you know which one to revoke."
                autoFocus
              />
              <SelectField
                label="Expires"
                value={expiry}
                onValueChange={setExpiry}
                options={EXPIRY_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
              />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={create.isPending}>{create.isPending ? "Creating…" : "Create key"}</Button>
              </DialogFooter>
            </form>
          ) : (
            <div className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>Copy your new key</DialogTitle>
                <DialogDescription>Store it in your system&apos;s secrets now.</DialogDescription>
              </DialogHeader>
              <p className="flex items-start gap-2 rounded-md bg-warning/15 p-3 text-sm text-warning-foreground">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                This is the only time the key is shown. If you lose it, revoke it and create a new one.
              </p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-md border bg-muted px-3 py-2 font-mono text-xs" data-testid="new-api-key">
                  {created}
                </code>
                <CopyButton text={created} />
              </div>
              <DialogFooter>
                <Button type="button" onClick={() => setOpen(false)}>Done</Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/** How an external system calls the API, ready to copy. */
export function ConnectGuide({ systemName }: { systemName: string }) {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "https://<your API URL>";

  const send = `curl -X POST ${apiUrl}/api/notification \\
  -H "X-Api-Key: $NOTIFY_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "event_type": "order.shipped",
    "recipient": {
      "external_user_id": "user-1001",
      "name": "Dara Sok",
      "email": "dara@example.com",
      "phone": "+33612345678"
    },
    "payload": { "name": "Dara", "order_id": "A-1042" },
    "idempotency_key": "A1042"
  }'`;

  const sync = `curl -X PUT ${apiUrl}/api/external-user/user-1001 \\
  -H "X-Api-Key: $NOTIFY_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{ "name": "Dara Sok", "email": "dara@example.com", "telegram_chat_id": "123456789" }'`;

  return (
    <Card title="Connect">
      <div className="flex flex-col gap-5 text-sm">
        <p className="text-muted-foreground">
          {systemName} sends with one of its API keys. Name the recipient by your own user id: the first send creates
          the user here, later sends update their contacts. Template variables come from <code className="font-mono text-xs">payload</code>.
        </p>
        <Snippet title="Send a notification" code={send} />
        <Snippet title="Create or update a user ahead of time (optional)" code={sync} />
        <p className="text-xs text-muted-foreground">
          Send <code className="font-mono">null</code> for a contact to remove it. Reusing an <code className="font-mono">idempotency_key</code>{" "}
          returns the first notification instead of sending twice.
        </p>
      </div>
    </Card>
  );
}

function Snippet({ title, code }: { title: string; code: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{title}</span>
        <CopyButton text={code} />
      </div>
      <pre className="overflow-x-auto rounded-md border bg-muted/40 p-3 font-mono text-xs leading-relaxed">{code}</pre>
    </div>
  );
}
