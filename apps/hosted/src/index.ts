// Worker entry: workerd treats every named export as a handler, so keep only
// the default export here. Everything else (and its tests) lives in ./core.
import { handle, productionDeps, type Env } from "./core";

export default {
  fetch: (request: Request, env: Env) => handle(request, env, productionDeps(env)),
} satisfies ExportedHandler<Env>;
