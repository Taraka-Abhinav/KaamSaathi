import { handleVoice } from "./handler.ts";

Deno.serve((request) => handleVoice(request, {
  fetch: globalThis.fetch,
  env: (name) => Deno.env.get(name),
}));
