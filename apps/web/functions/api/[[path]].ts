/**
 * Forwards /api/* to the API Worker over a service binding. The browser only
 * ever talks to this origin: first-party cookies, no CORS. Auth requires the
 * website origin to match the API's APP_URL (previews share the production API).
 */
export const onRequest: PagesFunction<Env> = ({ request, env }) => env.API.fetch(request);
