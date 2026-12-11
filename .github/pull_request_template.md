## What and why

<!-- What does this change, and why? Link the issue: Fixes #123 -->

## How I tested it

- [ ] `npx tsc --noEmit -p .` and `pnpm lint` pass
- [ ] `pnpm test` passes (and `DOCKER_TESTS=1 pnpm test` if desktops, browsers or runs changed)
- [ ] `pnpm build` passes
- [ ] A real task, if agent behaviour changed: <!-- which model -->

## Checklist

- [ ] Docs (`components/site/docs-content.tsx`) and README updated if behaviour or configuration changed
- [ ] Nothing new is sent off the user's server except to services they connect with their own keys
- [ ] No keys, `.env` files, Vault values or secret-showing screenshots in the diff

<!-- Screenshots for UI changes -->
