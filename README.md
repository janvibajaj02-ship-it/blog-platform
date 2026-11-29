# The Thought Journal

The Thought Journal is a MERN blog and reading platform built with React, Express, MongoDB, and Mongoose.

## Features

- Reader, author, and administrator accounts with role-based access.
- In-app notifications for admin review requests, author approval/rejection results, and newly approved stories from followed authors; unread counts and read-state controls appear in the navbar.
- Story discovery with search, built-in and author-defined blog types, homepage and Explore filters, pagination, and popular/latest sorting.
- Public category and tag pages, durable story slugs, featured-story sorting, publish timestamps, reading-time estimates, and article table of contents.
- Author dashboard for drafts, Markdown editing/preview, automatic draft saving, cover images, engagement statistics, approval submissions, and scheduled publication after administrator approval.
- Bulk author actions for submitting or deleting selected stories; administrators can approve/reject stories and comments, and feature approved stories.
- Authors can choose a suggested category or enter their own blog type; published types become available in Explore filters.
- Google sign-in and sign-up use verified OAuth accounts; public Google sign-up can create Reader or Author accounts, never Admin accounts.
- Story likes, bookmarks, reading history, related stories, comments, replies, and comment editing/deletion.
- Reader dashboard with followed-author management, public author profiles with follow controls, and editable member profiles with profile-image uploads.
- Signed-in users see their profile image (or a profile icon) and a private notification inbox in the navbar.
- Administrator dashboard for platform statistics, searchable users, role/status management, user deletion, stories, comments, categories, and contact messages.
- Session revocation across devices and password-confirmed account deactivation.
- Password reset emails when SMTP seettings are configured.
- Article title, canonical URL, description, Open Graph, and Twitter metadata update for public stories. Markdown is rendered without enabling raw HTML; code blocks are highlighted.
- `/sitemap.xml`, `/robots.txt`, and `/api/seo/sitemap.xml` expose crawl metadata. Public feed, tags, categories, comments, and sitemap responses have cache headers; Express response compression is enabled.

## Requirements

- Node.js 20 or newer
- npm
- MongoDB connection string (local MongoDB or MongoDB Atlas)

## Run locally

1. From the project root, install both applications:

   ```sh
   npm run install:all
   ```

2. Copy `backend/.env.example` to `backend/.env`. Set `MONGODB_URI` and replace `JWT_SECRET` with a long, random value. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to seed the first administrator.

3. Optional integrations:
   - Configure `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, and `EMAIL_PASSWORD` to send password-reset links.
   - Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_CALLBACK_URL` for Google sign-in. Create a Google OAuth Web application and register the exact callback URL in Google Cloud Console. For local Vite development, set it to the frontend origin plus `/api/auth/google/callback` and keep `CLIENT_URL` on that same origin. In production, use the backend API origin for the callback and set `CLIENT_URL` to the frontend origin. New Google accounts can set a local password later from Profile.
   - Configure the Cloudinary fields to enable cover/profile image uploads. `CLOUDINARY_URL` can be used instead of the three split Cloudinary values.
   - In production, set `PUBLIC_SITE_URL` to the canonical frontend origin. For a separate Vercel frontend and Render/Railway API, route `/sitemap.xml` and `/robots.txt` from the frontend host to the backend's matching endpoints, or use a same-origin reverse proxy for `/api`.

4. Copy `frontend/.env.example` to `frontend/.env`. During local development, Vite proxies `/api` to the backend on port `5000`, so the frontend and API share an origin and authentication cookies work reliably. For deployment, set `VITE_API_URL` to the deployed backend API URL.

5. In one terminal, start the backend:

   ```sh
   npm run dev:backend
   ```

6. In another terminal, start the frontend:

   ```sh
   npm run dev:frontend
   ```

   Open the Vite URL shown in the terminal. If port 5173 is already in use, Vite may select another port. Set `CLIENT_URL` in `backend/.env` to the frontend's exact origin so password-reset links return to the correct app. Restart the backend after changing environment variables.

The API health check is `http://localhost:5000/api/health`.

## API testing and learning guide

- Import [the Postman collection](./postman/The-Thought-Journal.postman_collection.json) and follow its registration → login steps. Requests can create or delete persistent test data; use a development database, not production.
- [Hinglish project guide](./docs/PROJECT_GUIDE_HINGLISH.md) explains the architecture, data flow, models, API routes, local testing, security behavior, and viva basics.
- See [CONTRIBUTING.md](./CONTRIBUTING.md) for branch, Pull Request, and collaboration guidance.

## Useful commands

- `npm run build` — create the frontend production build.
- `npm run test` — run focused backend validation and API access tests.
- `npm run lint --prefix frontend` — lint the frontend.

## Notes

- Contact-form messages are stored in MongoDB and can be reviewed in the administrator dashboard; they are not automatically emailed.
- Registration does not require email verification. Google sign-in still requires Google to provide a verified email address. SMTP is needed only for password-reset emails.
- The admin seed creates an account only if `ADMIN_EMAIL` does not already exist. Existing accounts are not automatically promoted.
- This source repository is public on GitHub, but the application has not been deployed. Do not treat the local development setup as production-ready.
- Production deployment, domain-specific Vercel/Render rewrites, staging automation, and performance/Lighthouse scores still require a real deployment URL and provider configuration. Do not deploy until the production environment variables and MongoDB/Cloudinary access rules are reviewed.
- Never commit `.env` files, API keys, database credentials, or SMTP passwords.
