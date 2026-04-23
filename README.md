# sv

Everything you need to build a Svelte project, powered by [`sv`](https://github.com/sveltejs/cli).

## Creating a project

If you're seeing this, you've probably already done this step. Congrats!

```sh
# create a new project
npx sv create my-app
```

To recreate this project with the same configuration:

```sh
# recreate this project
pnpm dlx sv@0.13.1 create --template minimal --types ts --add prettier eslint tailwindcss="plugins:forms" --install pnpm SystemSide
```

## Developing

Once you've created a project and installed dependencies with `npm install` (or `pnpm install` or `yarn`), start a development server:

```sh
npm run dev

# or start the server and open the app in a new browser tab
npm run dev -- --open
```

## Building

To create a production version of your app:

```sh
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://svelte.dev/docs/kit/adapters) for your target environment.

## MongoDB setup

Add these environment variables before running the app:

```sh
MONGODB_URI=mongodb://127.0.0.1:27017
MONGODB_DB_NAME=test
MONGODB_USERS_COLLECTION=users
```

`MONGODB_URI` is required. `MONGODB_DB_NAME` defaults to `test`, and `MONGODB_USERS_COLLECTION` defaults to `users`.

## Upstash Redis setup

Queue storage now uses Upstash Redis over the REST API.

```sh
UPSTASH_REDIS_REST_URL=https://your-database.upstash.io
UPSTASH_REDIS_REST_TOKEN=your-rest-token
```

Both variables are required for queue endpoints.

### User API

The project now includes `GET /api/users` for loading user information from MongoDB.

Examples:

```sh
# list users (defaults to limit=50)
GET /api/users?limit=20

# lookup by email
GET /api/users?email=student@example.com

# lookup by MongoDB ObjectId
GET /api/users?id=664d4f1b577f22e94b3fbc6a
```

### Queue profile enrichment

`/api/queue` now enriches queue users with MongoDB data from the `users` collection.

- `GET /api/queue?email=someone@example.com` returns `scannedUser` for that email.
- Queue items return `email`, `joinedAt`, `name`, and `image`.

The Enqueue page uses this automatically after scanning an email QR code.
