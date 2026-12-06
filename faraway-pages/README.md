# FARAWAY

A quiet first-person exploration game set on a grassy summit above a sea of clouds. The game,
interface, and progress saves run locally in the browser; no account or game server is required.

## Run locally

Requires Node.js 22+ and pnpm 10.

```sh
pnpm install
pnpm dev
pnpm build
pnpm test
pnpm smoke
```

## GitHub Pages

The workflow in `.github/workflows/pages.yml` builds and deploys the site on pushes to `main` or
`master`. In the repository's **Settings → Pages**, set the source to **GitHub Actions**.
Vite uses a relative asset base so the build works both at a project-page URL and a user-page URL.

## Controls

WASD moves, mouse looks, E interacts, Space jumps, F dashes, and Esc pauses. Touch controls and
gamepads are supported.
