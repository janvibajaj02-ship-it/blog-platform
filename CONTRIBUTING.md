# Contributing to The Thought Journal

Thanks for considering a contribution.

## Before you start

- Open an issue describing the bug or proposed change.
- For a large change, discuss the approach before coding.
- Never include `.env` files, passwords, database URIs, tokens, or service credentials.
- Keep changes focused and add/update tests for behavior you change.

## Local setup

1. Install Node.js 20+ and npm.
2. Follow the local setup instructions in `README.md`.
3. Run the backend and frontend in separate terminals.
4. For shared development data, copy the MongoDB Atlas connection details privately from the repository maintainer. Do not paste database credentials into commits, issues, chat screenshots, or Pull Requests.
5. Copy `backend/.env.example` to `backend/.env` and set a separate local `JWT_SECRET`. Shared MongoDB data is real persisted application data, so test destructive operations against an isolated database or confirm with the team before deleting records.

## Git identity

Configure Git with the email address connected to your GitHub account so your commits are attributed to you:

```sh
git config user.name "Your GitHub Name"
git config user.email "your-github-email@example.com"
```

## Branch and change workflow

1. Fork the public repository, or ask the owner for collaborator access.
2. Clone your fork and create a descriptive branch:

   ```sh
   git clone <your-fork-url>
   git switch -c fix/short-description
   ```

3. Make a focused change. Do not commit generated `node_modules`, build output, or secrets.
4. Run checks before committing:

   ```sh
   npm run test
   npm run build
   npm run lint --prefix frontend
   ```

5. Commit with a clear message, push your branch, and open a Pull Request against `main`.
6. Describe the reason for the change, list the checks run, and attach screenshots for UI changes.
7. Wait for review. Only the repository owner/maintainer merges approved changes.

## Pull requests and conflicts

- Prefer small Pull Requests with one purpose.
- Do not force-push to shared branches.
- To update a branch, fetch the latest `main` and merge or rebase it locally. Resolve conflicts carefully, run tests again, and push the updated branch.
- Do not merge your own change if repository protection or review rules require another reviewer.

## Access and repository safety

Public visibility allows reading/forking; it does not grant direct push access. The owner can invite trusted collaborators with Write access in GitHub repository settings and remove access there at any time. Protect `main` with required Pull Request review and passing checks before public collaboration.
