// The homepage at "/" in a SITE_ONLY build (GitHub Pages). In the full build, signed-out visitors get it from the
// middleware, and "/" is Mission control for everyone signed in. This file is a route only when "site.tsx" is a page
// extension (next.config.ts).
export { default, metadata } from './welcome/page';
