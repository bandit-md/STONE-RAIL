import { createApp } from "./app";
import type { Env } from "./env";

const handle = createApp();
export default { fetch: (request: Request, env: Env) => handle(request, env) };
