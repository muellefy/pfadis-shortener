# pfadis-shortener

A link shortener + QR codes for `s.pfadis.ch`: Node/Express + SQLite in `server/`, plain JS in `public/`, run with Docker Compose behind Nginx Proxy Manager. See [README.md](README.md) for setup.

## Code organization

Keep the app small and readable for a beginner.

- **Backend goes in `server/`.** `index.js` holds the routes, `db.js` opens the database. If a file grows past ~300 lines or does two jobs, split it (e.g. `server/auth.js`).
- **Frontend goes in `public/`**: plain HTML, CSS and JS, with no build step and no framework. The design is a Swiss hiking signpost: a grey pole, a white location plate, and a yellow arrow plate for each link (see the comment at the top of `style.css`). Keep new UI in that language.
- **Never put code in `data/`.** The running app keeps the live `db.sqlite` there, and Git and Docker both ignore it. Never delete or overwrite that file.
- **Check before you add a dependency.** Prefer what Express, Node or the existing packages already do.
- Build text in the frontend with `textContent` and DOM elements, never by putting user or database values into `innerHTML`.

## Running locally

npm isn't installed on the host, and the machine sits behind a Zscaler proxy. Build and run with Docker:

```bash
docker compose run --rm -p 3000:3000 -e BASE_URL=http://localhost:3000 app
```

Run the tests (`server/index.test.js`, plain `node:test`) inside the built image, as the Plan check does:

```bash
docker build -t pfadis-shortener:test . && docker run --rm pfadis-shortener:test node --test
```

Behind the Zscaler proxy, add `--network=host`, the `*_PROXY` build args, and `--secret id=ca,src=/etc/ssl/certs/ca-certificates.crt` to `docker build`.

## Pull requests

- Never push to `main` directly; branch off `origin/main` and open a PR.
- **Before opening a PR, go through the quick checks in [SECURITY.md](SECURITY.md) (section 0)** for every new route, page or setting, and say in the PR body that you did.
- Write commit messages and PR titles as Conventional Commits: `type(scope): summary`, lowercase, imperative, no trailing period.
- Confirm merges, tags, releases and Docker Hub pushes with the user first.
