# Repository Guidelines

## Project Structure & Module Organization
This is an npm workspace monorepo with three apps:

- `apps/frontend/`: React 19 + Vite UI
- `apps/backend/`: Express API with Prisma
- `apps/mobile/`: Expo + React Native mobile app

Frontend source lives in `apps/frontend/src/` (`main.jsx`, `App.jsx`, `api.js`, `styles.css`). Backend source lives in `apps/backend/src/` (`server.js`, `auth.js`, `prisma.js`). Mobile source lives in `apps/mobile/`. Database schema and seed logic are in `apps/backend/prisma/`. Dockerfiles are kept next to each app where applicable.

## Build, Test, and Development Commands
Run commands from the repository root:

- `npm install`: install workspace dependencies
- `npm run dev`: start backend and frontend together
- `npm run dev:backend`: run only the API server
- `npm run dev:frontend`: run only the Vite app
- `npm run build`: build the backend and frontend workspaces
- `npm run lint`: run each workspace lint script
- `npm run db:generate`: generate Prisma client
- `npm run db:migrate`: push the Prisma schema to the database
- `npm run db:seed`: load demo data
- `npm run docker:up`: build and start the Docker stack

## Coding Style & Naming Conventions
Use the existing style in each app. Frontend files use ES modules and React function components; backend files use CommonJS. Keep indentation consistent with surrounding code, prefer clear camelCase for variables/functions, and use PascalCase for React components. Name feature files by purpose, such as `InvoiceList.jsx` or `auth.js`.

## Testing Guidelines
Backend and mobile tests are configured with Node's test runner and Jest. If you add tests, place them near the code or in a dedicated `tests/` area and name them by behavior, such as `auth.spec.js` or `server.test.js`. The frontend has no lint script yet; verify UI changes with the build and manual route checks.

## Commit & Pull Request Guidelines
The recent history uses short, imperative commit messages, sometimes in French. Keep that convention. For pull requests, include a brief summary, the scope of the change, setup or migration steps, and screenshots for UI work.

## Security & Configuration Tips
Backend demo credentials are read from `apps/backend/.env`. Do not commit secrets or local database credentials. Update Prisma files together: schema changes, generated client, and seed data should stay in sync.
