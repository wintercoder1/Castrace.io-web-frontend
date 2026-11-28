# CastTrace web frontend

A client rendered React app built with Vite. Vercel serves the static frontend and runs the API proxy in `api/casttrace/[...path].ts`.

## Run locally

Requires Node.js 20 or newer.

```sh
npm install
cp .env.example .env.local
```

Set `CASTTRACE_API_KEY` in `.env.local`, then run:

```sh
npm run dev
```

Open the URL Vite prints (normally `http://localhost:5173`). Vite proxies `/api/casttrace/*` to the CastTrace API during development and reads the key on the server. Keep the key out of `VITE_*` variables and client code.

## Deploy on Vercel

From this project directory, run `npx vercel` and follow the prompts to sign in and create or link a project. This deploys a preview directly from the local folder; a GitHub repository is not required. In the Vercel dashboard, add `CASTTRACE_API_KEY` as an environment variable for Production and Preview. Then deploy production with `npx vercel --prod`.

Vercel builds the frontend into `dist` and deploys the API proxy as a serverless function. To use a custom domain, add it under **Project Settings → Domains** and enter the DNS records Vercel provides in GoDaddy. `CASTTRACE_API_URL` is optional and defaults to `https://api.casttrace.io`.
# Castrace.io-web-frontend
