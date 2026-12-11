/** The copy-paste prompt for installing DeskAuto with an AI coding agent (homepage and /get-started show the same text). */
export const INSTALL_PROMPT = `Install DeskAuto (self-hosted computer-use agents) on this Linux machine.

1. Check that Docker (\`docker info\`), Node 22 or newer (\`node -v\`) and pnpm (\`pnpm -v\`; if it's missing, run \`corepack enable\`) are available. If Docker or Node is missing, tell me how to install them for this OS and stop.
2. Clone https://github.com/hny287/deskAuto.git into ./deskauto and go into that folder.
3. Ask me whether I already have PostgreSQL 16 with pgvector. If not, start one: \`docker run -d --name deskauto-db --restart unless-stopped -e POSTGRES_USER=deskauto -e POSTGRES_PASSWORD=<generated> -e POSTGRES_DB=deskauto -p 127.0.0.1:5432:5432 pgvector/pgvector:pg16\` (use another host port if 5432 is taken), then run \`CREATE EXTENSION IF NOT EXISTS vector;\` in that database.
4. Copy .env.example to .env. Generate APP_SECRET and APP_PASSWORD with \`openssl rand -hex 32\` and \`openssl rand -hex 12\`, and set DATABASE_URL. Never print the secrets, except APP_PASSWORD at the very end: it is my one-time setup code.
5. Ask me whether DeskAuto should be reachable from other machines. If yes, ask for my domain or this server's public IP, then set HOST=0.0.0.0, PORT (3000 unless it is taken), ALLOWED_HOSTS and PUBLIC_URL, and remind me to put it behind an HTTPS reverse proxy. If not, leave it on 127.0.0.1.
6. Run \`pnpm install\`, \`pnpm image\` (builds the desktop image, about 4 minutes) and \`pnpm build\`.
7. Start it so it keeps running: \`pm2 start "pnpm start" --name deskauto && pm2 save\` if pm2 is installed, otherwise ask me how I want it run. Check that http://127.0.0.1:<port>/login answers 200.
8. Tell me to back up .env (APP_SECRET seals stored keys), to open <address>/setup, enter APP_PASSWORD as the setup code to create the owner account, then add a model on the Models page.

If anything differs from this, follow the README in the repository.`;
