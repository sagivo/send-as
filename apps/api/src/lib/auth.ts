import { waitUntil } from "cloudflare:workers";
import { createAuth, type Auth } from "../auth";

// Bindings are stable for the lifetime of an isolate, so build Better Auth
// once per isolate instead of on every request.
const instances = new WeakMap<CloudflareBindings, Auth>();

export function getAuth(env: CloudflareBindings): Auth {
  let auth = instances.get(env);
  if (!auth) {
    auth = createAuth(env, waitUntil);
    instances.set(env, auth);
  }
  return auth;
}
