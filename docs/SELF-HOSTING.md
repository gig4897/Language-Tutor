# Run your own server

Continuo has no central service. Nobody holds your learning data but you.

Without a server the app already works fully: everything stays on the device, and you can export
your data to a file and import it elsewhere. A server of your own adds three things:

- **Sign-in for your household**, so each person has their own progress.
- **Sync** between a person's devices (phone, tablet, laptop).
- **One address for everything**: the app, the sync and your own AI model are all reached at the
  same address, so a phone that can open the app can also use the model running at home.

The server is one small package: the app, an API and a PostgreSQL database. It runs on any
computer that stays switched on — a desktop, a mini PC, a NAS, a recent Raspberry Pi.

This guide assumes no server experience. Each step says what to type and what you should see.

---

## 1. What you need

- A computer that stays on, running Linux, macOS or Windows.
- **Docker** with Docker Compose. On macOS and Windows install
  [Docker Desktop](https://docs.docker.com/get-started/get-docker/); on Linux install
  [Docker Engine](https://docs.docker.com/engine/install/) (it includes `docker compose`).
- About 2 GB of free disk space.
- To use it away from that computer: a free [Tailscale](https://tailscale.com) account (step 3).
- For the tutor: an AI model. Either an API key from a cloud provider, entered in the app on each
  device, or a model server on your own computer such as [Ollama](https://ollama.com) or
  [LM Studio](https://lmstudio.ai) (step 5). Which models teach well in which language:
  [`docs/models/`](models/).

## 2. Start it

Get the code and start the server:

```sh
git clone https://github.com/gig4897/Language-Tutor.git
cd Language-Tutor
docker compose up -d
```

The first start takes a few minutes: it builds the app. When it finishes, open
**<http://localhost:8080>** on the same computer. You should see the app. Create your account
there: open Settings and choose **Sign in or create an account**.

**The first account is the only one that can be created this way.** As soon as it exists the
server stops taking new accounts, so a stranger who finds your address cannot make one. Adding
the rest of your household is step 6.

Check that everything is healthy at any time with:

```sh
docker compose ps          # both "app" and "db" should say "healthy"
docker compose logs app    # what the server is doing; it also explains refused sign-ins
```

Nothing else is needed to use it on this one computer. The database and a generated sign-in
secret live in Docker volumes and survive restarts and updates.

### Settings

Settings live in a file called `.env` in the same folder as `docker-compose.yml`. Create it when
you need to change something; every line is optional.

```sh
# .env — all optional

# Every address people open the app at, separated by commas. Sign-in only works from these.
APP_ORIGIN=https://homebox.tail1234.ts.net,http://localhost:8080

# Your own model server (step 5).
MODEL_UPSTREAM=http://host.docker.internal:11434

# Leave this out. Set it to true only while adding someone to your household (step 6).
# ALLOW_SIGNUP=true

# The port on this computer (default 8080).
PORT=8080
```

After editing `.env`, apply it with `docker compose up -d`.

## 3. Use it from your phone (Tailscale)

Phones only install web apps, and only allow the camera and microphone, on addresses that start
with `https://`. Tailscale gives your server such an address that works only for your own
devices — wherever they are, with nothing exposed to the internet.

1. Install [Tailscale](https://tailscale.com/download) on the server computer **and** on each
   phone, tablet or laptop, signing in to the same Tailscale account on all of them.
2. On the server computer, publish the app to your devices:

   ```sh
   tailscale serve --bg 8080
   ```

   The first time, Tailscale may print a link asking you to turn on HTTPS certificates for your
   account — open it and agree, then run the command again. It then prints your address, which
   looks like `https://homebox.tail1234.ts.net`. (`tailscale serve status` shows it again;
   `tailscale serve reset` stops publishing. `--bg` keeps it running across restarts.)

3. Tell the server about that address. Put it in `.env`, keeping `localhost` too:

   ```sh
   APP_ORIGIN=https://homebox.tail1234.ts.net,http://localhost:8080
   ```

   and run `docker compose up -d`.

4. On your phone, with Tailscale switched on, open `https://homebox.tail1234.ts.net`.

If sign-in says _"This server isn't set up for this address yet"_, the address in your browser
is not in `APP_ORIGIN` exactly as shown (check `https` vs `http`, and no trailing slash).

> **Why not just use the computer's network address** (like `http://192.168.1.20:8080`)? You can —
> set `BIND=0.0.0.0` in `.env` and add that address to `APP_ORIGIN` — and reading and reviewing
> will work on your home Wi-Fi. But without `https` the phone will not install the app, the
> camera and microphone stay off, and passwords and sign-in sessions cross your network
> unencrypted, where anyone on it can read them and act as you. Tailscale costs
> nothing and avoids all three.

## 4. Install the app on a phone or tablet

Open your `https://…ts.net` address, sign in, then:

- **iPhone / iPad** — in **Safari**: tap the Share button, then **Add to Home Screen**, then
  **Add**. Open Continuo from the new icon from then on.
- **Android** — in **Chrome**: tap the ⋮ menu, then **Add to Home screen** (or **Install app**),
  then **Install**.
- **Computer** — in Chrome or Edge: the install icon at the right of the address bar.

Tailscale has to be connected on the device when you use the app away from home. Without a
connection the app still opens and you can keep studying; it syncs the next time it can reach
your server.

## 5. Connect your own model

Each person can always connect a model themselves inside the app (a cloud key stays on their
device and is never sent to your server, with one exception: Cloudflare, below). If you run a model server at home, your Continuo
server can pass requests through to it, so every signed-in device can use it with no further
setup — including phones away from home.

Set `MODEL_UPSTREAM` in `.env` to where your model server listens, then `docker compose up -d`.
`docker compose logs app` should then say `model server: connected`, and when you connect a
model in the app the first choice is **This server’s model** — no key, nothing to type. (Behind
it is an OpenAI-compatible address, `https://<your address>/api/model/v1`, which only answers
signed-in people.)

**Ollama on the same computer**

```sh
MODEL_UPSTREAM=http://host.docker.internal:11434
```

Ollama listens only to the computer itself by default (`127.0.0.1:11434`), which a Docker
container on Linux cannot reach. Let it listen on all interfaces: run
`sudo systemctl edit ollama.service`, add

```ini
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
```

then `sudo systemctl daemon-reload` and `sudo systemctl restart ollama`. On macOS and Windows
with Docker Desktop this is usually not needed; if the server still cannot reach Ollama, on
macOS run `launchctl setenv OLLAMA_HOST "0.0.0.0:11434"` and restart Ollama, on Windows set the
`OLLAMA_HOST` environment variable for your account to `0.0.0.0:11434` and restart Ollama.
Download a model once, for example `ollama pull gemma3:4b`.

**Ollama inside Docker, next to the server**

```sh
# .env
MODEL_UPSTREAM=http://ollama:11434
```

```sh
docker compose --profile ollama up -d
docker compose exec ollama ollama pull gemma3:4b
```

**LM Studio**

In LM Studio open the **Developer** tab, load a model and switch on **Start server** (port 1234
unless you changed it). If the Continuo server cannot reach it, also turn on LM Studio's
**Serve on Local Network** setting.

```sh
MODEL_UPSTREAM=http://host.docker.internal:1234
```

**Anything else** that speaks the OpenAI API (llama.cpp's `llama-server`, vLLM, a remote box):
give its address the same way. If it wants a key, add `MODEL_UPSTREAM_KEY=…`; the key stays on
the server and is never shown to the app. A self-hosted OpenAI-compatible **speech** server
(text-to-speech / transcription) is connected the same way with `SPEECH_UPSTREAM` and
`SPEECH_UPSTREAM_KEY`.

**Cloudflare Workers AI** needs no setting on the server. Each person connects their own
Cloudflare account in the app: **Paste a key → Cloudflare Workers AI**, which asks for the
account ID and a Workers AI token and says where to find both. Cloudflare does not accept
requests from a web page, so your server passes them on, with that person's own token, to
`api.cloudflare.com` and nowhere else; it does not store or log them. The server therefore needs
to reach that address. A free Cloudflare account includes an allowance that renews every day.

A slow computer can take a while to answer. The server waits up to five minutes for a model to
start replying.

## 6. Add the rest of your household

Your server takes one account by itself: the first. After that it is closed, so that nobody who
merely reaches the address can create an account and use your model and your disk.

To add another person:

1. Put `ALLOW_SIGNUP=true` in `.env` and run `docker compose up -d`.
2. Have them open the app and create their account (Settings → **Sign in or create an
   account**). Add everyone you want now.
3. Take the line out of `.env` again (or set `ALLOW_SIGNUP=false`) and run
   `docker compose up -d`.

While the door is open, anyone who can reach the address can walk in, so keep that window short.
`docker compose logs app` says at each start whether sign-up is open. `ALLOW_SIGNUP=false`
closes it even for the first account. A value the server does not recognise (a typo such as
`ture`) stops it at start with a message, rather than leaving the door in a state you did not
intend.

Signing in is protected against guessing: after 8 wrong passwords for one account, that account
cannot sign in for 15 minutes, whichever device or address the tries come from. Devices that are
already signed in keep working. There is no password reset by email yet, so keep passwords
somewhere safe.

## Before you open it beyond your own devices

With Tailscale Serve only devices signed in to your Tailscale account can reach the server.
That is what it is built for. If you want other people or other networks to reach it, first:

- **Keep sign-up closed.** Leave `ALLOW_SIGNUP` unset. Accounts are not confirmed by email, so
  an open door is open to anyone who can load the page.
- **HTTPS only.** Do not list a plain `http://` address in `APP_ORIGIN` other than `localhost`.
  Over plain http, passwords and sign-in sessions can be read by anyone on that network, who can
  then act as that person. The server warns about this at start.
- **Decide who can connect.** Use Tailscale's access controls (or share the machine with
  specific people) rather than Tailscale Funnel or a forwarded router port, and keep a firewall
  in front of the computer. Outside Docker the server listens only on the computer itself
  (`127.0.0.1`) unless you set `HOST`; in Docker it is published only to the computer itself
  unless you set `BIND`.
- **Know what an account can do.** Everyone signed in can send requests to your model server
  through `/api/model/v1/…` — that is your GPU's time, or your money if `MODEL_UPSTREAM` points
  at a paid service — and can store up to the sync quota. Each account is limited to a few
  model requests at once (`UPSTREAM_MAX_CONCURRENT`), but not in how many it makes over time.
  Only give accounts to people you would lend the computer to.
- **Back up** before you change anything (step 7).

**What the server stores, and who can read it.** Each person's learning record is synced to the
server so their devices agree: what they studied and when, their answers, and the mistakes the
tutor logged (in their own words). It is stored in the database as it is, not encrypted.
Whoever administers the server — anyone with access to the computer, the database or a backup
file — can read all of it, for every account. Passwords are different: only a salted hash is
stored. Model keys typed into the app never leave the device. If someone should not be able to
read your learning record, do not use their server; the app works without one.

## 7. Back up and restore

Everything the server knows is in its database. Back it up to a file:

```sh
docker compose exec -T db pg_dump -U continuo -d continuo --format=custom --no-owner > continuo-backup.dump
```

Keep that file somewhere else (another disk, your cloud storage). Doing it once a week is plenty;
put the line in a scheduled task if you like.

Restore a backup — on the same computer or a new one, after `docker compose up -d`:

```sh
docker compose exec -T db pg_restore -U continuo -d continuo --clean --if-exists --no-owner < continuo-backup.dump
docker compose restart app
```

Restoring replaces what is in the database with what is in the file. On a new computer everyone
signs in again once (their passwords are in the backup; the old sign-in sessions are not valid
there).

Two more safety nets. In the app's Settings each person can **Export** their whole learning
record to a file and **Import** it again on any device or server. And every device keeps its
own full copy of that person's record, so a lost server loses nothing that a device still has.

## 8. Update

```sh
git pull
docker compose up -d --build
```

The server updates its own database on start. Your data, accounts and settings are kept. The
app on each device offers the new version the next time it is opened with a connection.

To stop the server: `docker compose down` (data is kept). To remove it **and delete all its
data**: `docker compose down --volumes`.

## 9. Without Docker

You need [Node.js](https://nodejs.org) 22 or newer, [pnpm](https://pnpm.io/installation) and
PostgreSQL 14 or newer.

```sh
git clone https://github.com/gig4897/Language-Tutor.git
cd Language-Tutor
pnpm install
pnpm build

# A database and a user for it (run once)
sudo -u postgres psql -c "CREATE USER continuo PASSWORD 'choose-a-password'" -c "CREATE DATABASE continuo OWNER continuo"

export DATABASE_URL=postgres://continuo:choose-a-password@localhost:5432/continuo
export APP_ORIGIN=https://homebox.tail1234.ts.net,http://localhost:8080
export MODEL_UPSTREAM=http://localhost:11434      # optional
pnpm exec tsx server/selfhost.ts
```

It prints `listening on http://127.0.0.1:8080` and the addresses it accepts sign-ins from. It
listens only on the computer itself; Tailscale Serve (step 3) or a reverse proxy on the same
machine publishes it. (Set `HOST=0.0.0.0` only if other machines must reach the port directly,
and put a firewall in front.) The database is created and updated on start. A sign-in secret is generated on first start and kept
in `~/.continuo/`; set `BETTER_AUTH_SECRET` yourself if you prefer. Then continue from step 3
(`tailscale serve --bg 8080`).

To keep it running on Linux, a systemd unit such as `/etc/systemd/system/continuo.service`:

```ini
[Unit]
Description=Continuo
After=network-online.target postgresql.service

[Service]
User=continuo
WorkingDirectory=/opt/Language-Tutor
EnvironmentFile=/etc/continuo.env
ExecStart=/usr/bin/env pnpm exec tsx server/selfhost.ts
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

with the `export` lines above (minus the word `export`) in `/etc/continuo.env`, readable only by
root: `sudo chmod 600 /etc/continuo.env`. Back up with `pg_dump` as in step 7, without the
`docker compose exec -T db` prefix.

## 10. When something is wrong

| What you see                                                                          | What to do                                                                                                                                                  |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The app opens but says it has no server                                               | You opened the public site or a copy without a server. Open your own address.                                                                               |
| "This server isn't set up for this address yet"                                       | Add the exact address from the browser's address bar to `APP_ORIGIN`, then `docker compose up -d`.                                                          |
| "This server is not taking new accounts"                                              | Expected once the first account exists. To add someone: set `ALLOW_SIGNUP=true`, create the account, set it back (step 6).                                  |
| "Too many wrong passwords"                                                            | That account is locked for 15 minutes after 8 wrong passwords in a row (5 when deleting an account or changing the password). Wait, then use the right one. |
| The server stops at start with `ALLOW_SIGNUP must be "true" or "false"`               | A typo in `.env`. Use `true`, `false`, or remove the line.                                                                                                  |
| The phone will not offer to install the app, or the camera and microphone do not work | You are on an `http://` address. Use the `https://…ts.net` address (step 3).                                                                                |
| The tutor says it cannot reach the model                                              | `docker compose logs app`. Check `MODEL_UPSTREAM`, that the model server is running, and on Linux that Ollama listens on all interfaces (step 5).           |
| The address does not open on the phone                                                | Is Tailscale connected on the phone and on the server? Does `tailscale serve status` show the address?                                                      |
| `docker compose ps` shows the app restarting                                          | `docker compose logs app` says why in its last lines (most often a typo in `.env`).                                                                         |

## Reference: every setting

| Setting                                  | Default                                       | Meaning                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_ORIGIN`                             | `http://localhost:8080`                       | Every address the app is opened at, comma-separated. Requests that change anything are only accepted from these.                                                                                                                                                                                                                                          |
| `ALLOW_SIGNUP`                           | unset                                         | Unset: only the first account can be created. `true`: anyone who can reach the server can create one, until you set it back. `false`: nobody, not even the first. Anything else stops the server at start.                                                                                                                                                |
| `MODEL_UPSTREAM`                         | —                                             | Your OpenAI-compatible model server. Signed-in people reach it at `/api/model/v1/…`.                                                                                                                                                                                                                                                                      |
| `MODEL_UPSTREAM_KEY`                     | —                                             | Sent to the model server as a bearer token. Never leaves the server.                                                                                                                                                                                                                                                                                      |
| `SPEECH_UPSTREAM`, `SPEECH_UPSTREAM_KEY` | —                                             | The same for a self-hosted speech server, at `/api/speech/v1/…`.                                                                                                                                                                                                                                                                                          |
| `UPSTREAM_TIMEOUT_SECONDS`               | `300`                                         | How long to wait for a model to start answering (300 is the most).                                                                                                                                                                                                                                                                                        |
| `UPSTREAM_IDLE_SECONDS`                  | `120`                                         | How long an answer that is being streamed may go quiet before it is cut off (at most 300).                                                                                                                                                                                                                                                                |
| `UPSTREAM_MAX_CONCURRENT`                | `4`                                           | Requests one account may have running on the model (or speech) server at once.                                                                                                                                                                                                                                                                            |
| `UPSTREAM_MAX_BODY_MB`                   | `32`                                          | Largest request passed through to the model or speech server, in MiB (at most 32).                                                                                                                                                                                                                                                                        |
| `PORT`                                   | `8080`                                        | The port on your computer.                                                                                                                                                                                                                                                                                                                                |
| `HOST`                                   | `127.0.0.1` (the Docker image sets `0.0.0.0`) | Without Docker: the address the server listens on. The default is the computer itself only.                                                                                                                                                                                                                                                               |
| `BIND`                                   | `127.0.0.1`                                   | Docker only. `0.0.0.0` opens the port to your local network (plain http).                                                                                                                                                                                                                                                                                 |
| `POSTGRES_PASSWORD`                      | `continuo`                                    | Docker only. The database is not reachable from outside its container either way.                                                                                                                                                                                                                                                                         |
| `BETTER_AUTH_SECRET`                     | generated                                     | Signs the sign-in cookies. Generated on first start and kept in the `appdata` volume (or `~/.continuo/`); set it only if you want to manage it yourself. Changing it signs everyone out.                                                                                                                                                                  |
| `DATA_DIR`                               | `/data` in Docker, `~/.continuo` otherwise    | Where the generated secret is kept.                                                                                                                                                                                                                                                                                                                       |
| `DATABASE_URL`                           | set by Docker Compose                         | Without Docker: `postgres://user:password@host:5432/database`. Add `?sslmode=require` for a database on another machine.                                                                                                                                                                                                                                  |
| `SYNC_QUOTA_EVENTS`, `SYNC_QUOTA_BYTES`  | `1000000`, `268435456`                        | Per-account limits on synced data.                                                                                                                                                                                                                                                                                                                        |
| `CLIENT_IP_HEADER`                       | —                                             | Only behind your own reverse proxy (nginx, Caddy) on the same machine or a private network: the header it sets to the visitor's address, e.g. `x-real-ip`. Believed only when the connection comes from a loopback or private address. Used for the per-address flood limit; guessing is stopped per account regardless. Not needed with Tailscale Serve. |
| `HSTS`                                   | off                                           | `1` adds `Strict-Transport-Security`. Only if nothing else on this hostname is served over plain http.                                                                                                                                                                                                                                                    |

For developers: the server's routes and internals are described in
[`server/README.md`](../server/README.md).

Licence: [AGPL-3.0](../LICENSE). If you change the server and let other people use your copy,
the licence asks you to offer them your changed source.
