import worker from "../telegram-worker.mjs";

export function onRequest({ request, env }) {
  return worker.fetch(request, env);
}
