/**
 * Public app origin for server-generated links and canonical URLs.
 * Shared by the SEO handlers (sitemap/robots) and route head() functions —
 * a plain module so BOTH the client route graph and the server entry can
 * import it without pulling .server files into the client bundle.
 */
export function appOrigin(): string {
  return (process.env.PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}
