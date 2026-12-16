# Social Rise — Server

Express + MongoDB API for the Social Rise social-development event platform.

- Client repo: `D:\projects\next-js-project\social-rise-client`
- Deployed client URL: `https://social-rise-client.vercel.app`

## Local Development

```bash
npm install
npm run dev
```

Create a `.env` file based on `.env.example`:

```env
MONGODB_URI=mongodb://localhost:27017/social-rise
CLIENT_URL=http://localhost:3000
PORT=8000
```

`CLIENT_URL` is used to reach the Next.js BetterAuth JWKS endpoint
(`${CLIENT_URL}/api/auth/jwks`) so bearer JWT tokens can be verified.

## API Endpoints

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Public | Health message |
| `POST` | `/create-event` | Bearer JWT | Create an event owned by the logged-in user |
| `GET` | `/upcoming-events` | Public | Future events sorted by date ascending |
| `GET` | `/recent-upcoming-events` | Public | Six soonest future events (`.limit(6)`) |
| `GET` | `/upcoming-events/:id` | Public | Event details |
| `GET` | `/my-events` | Bearer JWT | Events created by the logged-in user |
| `PATCH` | `/upcoming-events/:id` | Bearer JWT + owner | Update an owned event |
| `DELETE` | `/upcoming-events/:id` | Bearer JWT + owner | Delete an owned event and its joins |
| `POST` | `/upcoming-events/:id/join` | Bearer JWT | Join an event using the session identity |
| `GET` | `/joined-events` | Bearer JWT | Current user's joined events sorted by event date |

Event payloads require `title`, `description`, `eventType`, `thumbnailImageUrl`
(http/https URL), `location`, and a future `eventDate`.

## Deploy on Render

1. Push this folder to a Git repository and create a Render Web Service.
2. Build command: `npm install`
3. Start command: `npm start`
4. Environment variables: `MONGODB_URI`, `CLIENT_URL` (deployed Vercel URL), and optionally `PORT`.
5. Point the client's `NEXT_BACKEND_URL` and `NEXT_PUBLIC_BACKEND_URL` to the Render URL.
