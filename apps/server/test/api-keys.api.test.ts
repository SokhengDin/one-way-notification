// API keys (generated, shown once, hashed, expiring, revocable) and what an
// external system can do with one: sync its users and send to them by its
// own user id.
import { beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { addContact, api, createApiKey, createSystem, createTemplate, createUser, linkUser, resetDb, testSql } from "./support";

beforeEach(resetDb);

const withKey = (key: string) => ({ token: null, headers: { "x-api-key": key } });

describe("API keys", () => {
  test("a new key is strong, shown once, and stored only as a hash", async () => {
    const system = await createSystem();
    const res    = await createApiKey(system.id, { name: "production" });

    expect(res.key).toMatch(/^ownk_[A-Za-z0-9_-]{43}$/);
    expect(res.api_key).toMatchObject({ name: "production", external_system_id: system.id, revoked_at: null, expires_at: null });
    expect(res.key.startsWith(res.api_key.prefix as string)).toBe(true);

    const [row] = await testSql`SELECT key_hash FROM external_system_api_keys WHERE id = ${res.api_key.id}`;
    expect(row.key_hash).toBe(createHash("sha256").update(res.key).digest("hex"));
    expect(JSON.stringify(await testSql`SELECT * FROM external_system_api_keys`)).not.toContain(res.key);

    // listing never returns the key again
    const listed = await api("GET", `/api/external-system/${system.id}/api-key`);
    expect(listed.status).toBe(200);
    expect(JSON.stringify(listed.json.data)).not.toContain(res.key);
    expect(listed.json.data).toHaveLength(2);
  });

  test("the system counts its working keys", async () => {
    const system = await createSystem();
    await createApiKey(system.id);
    expect((await api("GET", `/api/external-system/${system.id}`)).json.data.active_key_count).toBe(2);
    await api("POST", `/api/external-system/${system.id}/api-key/${system.keyId}/revoke`);
    expect((await api("GET", `/api/external-system/${system.id}`)).json.data.active_key_count).toBe(1);
  });

  test("a revoked key stops working at once; revoking again keeps the first time", async () => {
    const system = await createSystem();
    const sync   = () => api("PUT", "/api/external-user/u-1", {}, withKey(system.key));
    expect([200]).toContain((await sync()).status);

    const revoked = await api("POST", `/api/external-system/${system.id}/api-key/${system.keyId}/revoke`);
    expect(revoked.status).toBe(200);
    expect(revoked.json.data.revoked_at).not.toBeNull();
    expect((await sync()).status).toBe(401);

    const again = await api("POST", `/api/external-system/${system.id}/api-key/${system.keyId}/revoke`);
    expect(again.json.data.revoked_at).toBe(revoked.json.data.revoked_at);
  });

  test("an expired key is refused; a future expiry still works", async () => {
    const system  = await createSystem();
    const expired = await createApiKey(system.id, { expires_at: new Date(Date.now() - 60_000).toISOString() });
    const future  = await createApiKey(system.id, { expires_at: new Date(Date.now() + 86_400_000).toISOString() });
    expect((await api("PUT", "/api/external-user/u-1", {}, withKey(expired.key))).status).toBe(401);
    expect([200]).toContain((await api("PUT", "/api/external-user/u-1", {}, withKey(future.key))).status);
  });

  test("using a key records when it was last used", async () => {
    const system = await createSystem();
    const before = await testSql`SELECT last_used_at FROM external_system_api_keys WHERE id = ${system.keyId}`;
    expect(before[0].last_used_at).toBeNull();
    await api("PUT", "/api/external-user/u-1", {}, withKey(system.key));
    const after = await testSql`SELECT last_used_at FROM external_system_api_keys WHERE id = ${system.keyId}`;
    expect(after[0].last_used_at).not.toBeNull();
  });

  test("a deleted system's keys stop working", async () => {
    const system = await createSystem();
    await api("DELETE", `/api/external-system/${system.id}`);
    expect((await api("PUT", "/api/external-user/u-1", {}, withKey(system.key))).status).toBe(401);
  });

  test("revoking another system's key is a 404", async () => {
    const a = await createSystem();
    const b = await createSystem();
    expect((await api("POST", `/api/external-system/${b.id}/api-key/${a.keyId}/revoke`)).status).toBe(404);
  });

  test("keys for an unknown system → 404", async () => {
    const missing = "00000000-0000-4000-8000-000000000000";
    expect((await api("GET", `/api/external-system/${missing}/api-key`)).status).toBe(404);
    expect((await api("POST", `/api/external-system/${missing}/api-key`, { name: "x" })).status).toBe(404);
  });

  test("key management needs an admin session, not a key", async () => {
    const system = await createSystem();
    expect((await api("GET", `/api/external-system/${system.id}/api-key`, undefined, withKey(system.key))).status).toBe(401);
    expect((await api("POST", `/api/external-system/${system.id}/api-key`, { name: "x" }, withKey(system.key))).status).toBe(401);
  });
});

describe("external systems sync their users", () => {
  test("PUT creates the user, links it and saves the contacts; a second PUT updates", async () => {
    const system  = await createSystem();
    const created = await api("PUT", "/api/external-user/shop-42", {
      name: "Dara Sok", email: " Dara@Example.com ", phone: "+33 6 12 34 56 78", telegram_chat_id: "123456789",
    }, withKey(system.key));
    expect(created.status).toBe(200);
    expect(created.json).toMatchObject({ status: 201, message: "Created" });
    expect(created.json.data).toMatchObject({
      external_system_id: system.id, external_user_id: "shop-42", name: "Dara Sok",
      email: "dara@example.com", phone: "+33612345678", telegram_chat_id: "123456789", created: true,
    });

    const updated = await api("PUT", "/api/external-user/shop-42", { email: "new@example.com", phone: null }, withKey(system.key));
    expect(updated.json).toMatchObject({ status: 200, message: "Updated" });
    expect(updated.json.data).toMatchObject({
      user_id: created.json.data.user_id, name: "Dara Sok", email: "new@example.com", phone: null, created: false,
    });

    const links = await api("GET", `/api/external-system/${system.id}/link`);
    expect(links.json.data.items).toHaveLength(1);
    expect(links.json.data.items[0]).toMatchObject({ external_user_id: "shop-42", user_id: created.json.data.user_id });
  });

  test("the same external id in two systems is two users", async () => {
    const a = await createSystem();
    const b = await createSystem();
    const ua = await api("PUT", "/api/external-user/1", {}, withKey(a.key));
    const ub = await api("PUT", "/api/external-user/1", {}, withKey(b.key));
    expect(ua.json.data.user_id).not.toBe(ub.json.data.user_id);
  });

  test("bad contacts → 422 with every problem", async () => {
    const system = await createSystem();
    const res    = await api("PUT", "/api/external-user/x", { email: "nope", phone: "0612" }, withKey(system.key));
    expect(res.status).toBe(422);
    expect(res.json.issues.join(" ")).toContain("email:");
    expect(res.json.issues.join(" ")).toContain("phone:");
  });

  test("needs a key: no key → 401, an admin session alone → 401", async () => {
    expect((await api("PUT", "/api/external-user/x", {}, { token: null })).status).toBe(401);
    expect((await api("PUT", "/api/external-user/x", {})).status).toBe(401);
  });
});

describe("sending with a key", () => {
  async function setup() {
    const system = await createSystem();
    await createTemplate({ external_system_id: system.id, event_type: "order.shipped" });
    return system;
  }

  test("by the system's own user id: the user is created with its email and the delivery goes out to it", async () => {
    const system = await setup();
    const res = await api("POST", "/api/notification", {
      recipient:  { external_user_id: "shop-7", name: "Vanna", email: "vanna@example.com" },
      event_type: "order.shipped",
      payload:    { name: "Vanna" },
    }, withKey(system.key));
    expect(res.status).toBe(200);
    expect(res.json.data.external_system_id).toBe(system.id);

    const deliveries = await api("GET", `/api/delivery?notification_id=${res.json.data.id}`);
    expect(deliveries.json.data.items).toHaveLength(1);
    expect(deliveries.json.data.items[0]).toMatchObject({ channel: "email", recipient: "vanna@example.com", status: "pending" });

    // the next send finds the same user
    const again = await api("POST", "/api/notification", {
      recipient: { external_user_id: "shop-7" }, event_type: "order.shipped", payload: {},
    }, withKey(system.key));
    expect(again.json.data.user_id).toBe(res.json.data.user_id);
  });

  test("external_system_id is optional with a key, and must match it when sent", async () => {
    const system = await setup();
    const other  = await createSystem();
    const body   = { recipient: { external_user_id: "u", email: "u@example.com" }, event_type: "order.shipped", payload: {} };
    expect((await api("POST", "/api/notification", { ...body, external_system_id: system.id }, withKey(system.key))).status).toBe(200);
    expect((await api("POST", "/api/notification", { ...body, external_system_id: other.id }, withKey(system.key))).status).toBe(401);
  });

  test("by user_id, only for users linked to the calling system", async () => {
    const system = await setup();
    const user   = await createUser("Lina");
    await addContact(user.id, "email", "lina@example.com");
    const body = { user_id: user.id, event_type: "order.shipped", payload: {} };

    const refused = await api("POST", "/api/notification", body, withKey(system.key));
    expect(refused.status).toBe(422);
    expect(refused.json.message).toContain("isn't linked to your system");

    await linkUser(system.id, user.id);
    expect((await api("POST", "/api/notification", body, withKey(system.key))).status).toBe(200);
  });

  test("user_id and recipient together, or neither → 422", async () => {
    const system = await setup();
    const user   = await createUser();
    const base   = { event_type: "order.shipped", payload: {} };
    expect((await api("POST", "/api/notification", base, withKey(system.key))).status).toBe(422);
    expect((await api("POST", "/api/notification", { ...base, user_id: user.id, recipient: { external_user_id: "x" } }, withKey(system.key))).status).toBe(422);
  });

  test("an admin still sends by naming the system, and may use recipient too", async () => {
    const system = await setup();
    const noSystem = await api("POST", "/api/notification", { recipient: { external_user_id: "a" }, event_type: "order.shipped", payload: {} });
    expect(noSystem.status).toBe(422);
    const res = await api("POST", "/api/notification", {
      external_system_id: system.id, recipient: { external_user_id: "a", email: "a@example.com" }, event_type: "order.shipped", payload: {},
    });
    expect(res.status).toBe(200);
  });
});

describe("keys carried over from before", () => {
  test("the migration's hash matches the server's, so an old plain-text key keeps working", async () => {
    const system = await createSystem();
    // a pre-008 key, as admins used to type them in
    const legacy = ["legacy", "shop", "secret"].join("-");
    // what 008_api_keys.sql does with an existing external_systems.api_key
    await testSql`
      INSERT INTO external_system_api_keys (external_system_id, name, prefix, key_hash)
      VALUES (${system.id}, 'Original key', left(${legacy}, 6), encode(sha256(convert_to(${legacy}, 'UTF8')), 'hex'))
    `;
    expect([200]).toContain((await api("PUT", "/api/external-user/u", {}, withKey(legacy))).status);
  });
});

describe("users of one system", () => {
  test("the users list filters by external system", async () => {
    const a = await createSystem();
    const b = await createSystem();
    await api("PUT", "/api/external-user/a-1", { name: "Only A" }, withKey(a.key));
    await api("PUT", "/api/external-user/b-1", { name: "Only B" }, withKey(b.key));

    const listA = await api("GET", `/api/user?external_system_id=${a.id}`);
    expect(listA.json.data.items.map((user: { display_name: string }) => user.display_name)).toEqual(["Only A"]);
    expect((await api("GET", "/api/user")).json.data.total).toBe(2);
  });
});
