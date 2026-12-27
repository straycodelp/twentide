# Running Twentide on your own server

The service is Twentide without the DM's PC: many campaigns behind one address, the DM in a browser, the players from anywhere.
It is the same program as on the PC, in one container. Nothing in it is paid for or locked: accounts have no limits unless you set them.

If your table plays in one room, you do not need it: the program on the DM's PC is enough.

**Before you start**, know that whoever runs the service can read every campaign on it, and holds the email addresses of its accounts,
their browsers and, for 90 days, the addresses they connect from (longer in your old backups). An account can be deleted, with
the campaigns it is the DM of, and so can one campaign, by its DM. Tell those you invite. [SECURITY.md](../SECURITY.md) says what is protected.

## What you need

- A Linux machine, x86 or ARM, with Docker, its Compose and Buildx plugins, and Git, and a user with `sudo` who can run
  `docker`. An open campaign takes about 45 MB of memory, and about 200 MB while
  it opens. The container takes 4 GB at most.
- A name for it, such as `play.example.com`, served over HTTPS: by a proxy on the machine, or by a Cloudflare Tunnel.
- To send the emails that sign people in, an account on an SMTP server that takes a user name and a password. Without one you can
  still try the service: the codes are written in its log.

## Set it up

No image is published: you build it from the source.

```sh
git clone --recurse-submodules https://github.com/straycodelp/twentide.git
cd twentide
IMAGE=twentide:$(git rev-parse --short HEAD)
docker build -t $IMAGE .
echo $IMAGE    # the name of the image, for .env
cd deploy
```

Every command below is run from the `deploy` folder. Some use `$IMAGE`: in a new shell, set it again with the third line.

### The secrets

The service key seals the keys of every campaign. Make one, and, if you send emails, write the password of the email server in
`secrets/smtp.password`. The files must end up readable by user 1000, which the container runs as, and by nobody else. Your group
may list the folder, without reading what is in it: building a new version needs that. Keep the order of the commands, since once the
files are given away you can no longer change them.

```sh
mkdir secrets
(umask 077 && docker run --rm $IMAGE key > secrets/service.keys)
nano secrets/smtp.password
chmod 400 secrets/*
chmod 750 secrets
sudo chown -R 1000:$(id -g) secrets
```

### The settings

Write them in `deploy/.env`:

```sh
TWENTIDE_IMAGE=twentide:1a2b3c4    # an example: write here the name that echo printed
TWENTIDE_HOST=play.example.com

TWENTIDE_MAIL=smtp
TWENTIDE_SMTP_HOST=smtp.example.com
TWENTIDE_SMTP_PORT=587
TWENTIDE_SMTP_USER=your-user
TWENTIDE_MAIL_FROM=noreply@example.com
```

`TWENTIDE_HOST` is the name alone, without `https://`. **Choose it once:** the players' devices keep their keys under that address,
and on another one they are admitted again. To try without an email server, set `TWENTIDE_MAIL=console` and leave the rest out. On a
machine with one processor, add `TWENTIDE_CPUS=1`.

### HTTPS

The service listens on `127.0.0.1:8788`, in clear, for a proxy on the same machine. **Do not publish that port to others:** the
service believes what comes through it on who is connecting.

With [Caddy](https://caddyserver.com), which gets the certificate by itself, this is the whole `Caddyfile`:

```
play.example.com {
  reverse_proxy 127.0.0.1:8788
}
```

With nginx, the certificate is yours to set up. Inside `http`:

```nginx
map $http_upgrade $connection_upgrade {
  default upgrade;
  ''      close;
}

server {
  listen 443 ssl;
  server_name play.example.com;
  ssl_certificate     /path/to/fullchain.pem;
  ssl_certificate_key /path/to/privkey.pem;

  # A backup sent by a DM may be up to 95 MB.
  client_max_body_size 100m;

  location / {
    proxy_pass http://127.0.0.1:8788;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    # Written here, never passed on: whoever visits could otherwise choose the address they are counted by.
    proxy_set_header X-Forwarded-For $remote_addr;
  }
}
```

Any other proxy does the same two things: passes WebSockets, and writes `X-Forwarded-For` itself. If the proxy runs in a container,
it cannot reach that port: connect it to the network `twentide-edge` with a fixed address, such as `172.31.250.4`, say that address in `TWENTIDE_PROXIES`,
and send it to `service:8788`.

#### Or a Cloudflare Tunnel

No port of the machine is opened. It takes Docker Compose 2.24 or later.

1. In Cloudflare, make a tunnel, and give it a public hostname, the one in `TWENTIDE_HOST`, that goes to `http://service:8788`.
2. Write the tunnel's token in `secrets/tunnel.token`, readable by user 1000 like the other secrets:
   `sudo nano secrets/tunnel.token`, then `sudo chown 1000:1000 secrets/tunnel.token && sudo chmod 400 secrets/tunnel.token`.
3. Add to `.env`: `COMPOSE_FILE=compose.yaml:compose.cloudflare.yaml`
4. Run `docker compose config` and check that there is a `tunnel` service and that no port is `published`. Without the line of step 3
   the tunnel does not start; and if one was left running from before, every visitor is counted as one, and a few of them can keep
   all the others out.

Cloudflare then sees what passes. It takes requests up to 100 MB, above the largest backup a DM can send.

If instead you keep your own proxy and Cloudflare's stands before it (the orange cloud), turn it off for that name, or have your
proxy take the visitor's address from Cloudflare: otherwise visitors share the limits of Cloudflare's addresses.

### Start it

```sh
docker compose up -d --wait
docker compose logs service
```

`https://play.example.com/health` now answers `"data":"ok"`.

## The first DM

Accounts are made by invitation. Invite yourself, then open your address and sign in:

```sh
docker compose exec service node /app/packages/server/dist/service.mjs invite you@example.com
docker compose exec service node /app/packages/server/dist/service.mjs mail you@example.com    # a trial email
```

With `TWENTIDE_MAIL=console`, the code to type is in `docker compose logs service`.

Signed in, make a campaign in **Your campaigns** and send the players its link. They need no account: you admit each device, as on
the PC. To bring a campaign from the PC program, choose **Move to a server** there, then **Import from a backup** here.

Who has an account can ask to delete it from its page: it goes after 14 days, and until then they can change their mind. A DM does the
same with a campaign in **Your campaigns**, and there can also have it go at once. To delete an account at once, use `delete` among the [operator's commands](#look-after-it).

## Back it up

The data are all on this machine. Set up backups before anybody depends on them.

**1. Make the pair of keys, once.** The public one encrypts the backups. The private one opens them: move it off the server, and keep
two copies. Without it a backup cannot be opened, and nobody can make you another.

```sh
(umask 077 && docker run --rm $IMAGE backup-key > twentide-backup.key)
```

**2. Give the service the public key.** Add the `age1...` of the first line to `.env` as `TWENTIDE_BACKUP_TO`, and run
`docker compose up -d --wait` again.

**3. Take a backup.** It holds every campaign, the accounts and the service keys, and is made while the service runs.

```sh
docker compose exec -T service node /app/packages/server/dist/service.mjs backup > twentide-$(date +%F-%H%M).tar.age
```

It ends with status 3 when the backup is whole but a campaign in it could not be read. **With any other status but 0 there is no
backup:** delete the file.

**4. Keep copies somewhere else,** and with them one of `.env`, of `secrets/smtp.password`, of
`secrets/health.secret` if you made it and, with Cloudflare, of the tunnel's token: a backup does not hold them.
[fetch-backup.sh](fetch-backup.sh) is for another machine: it takes a backup over SSH every time it runs, keeps the last ones, and can tell a monitoring service that it did. Its first lines say how to set it up; the SSH key it uses
may only ask for a backup. The container it names is `twentide-service-1`.

### Restore

On a machine with no service yet: clone the source, build the image, and write the same `.env` as before, with the name of the new
image. Make the `secrets` folder and put in it `smtp.password`, `health.secret` if you had it and, with Cloudflare, `tunnel.token`, but
**no** `service.keys`: they come from the backup. Copy the private key and the backup into `deploy`, then (with no file in `secrets`, skip the first
command):

```sh
chmod 400 secrets/*
chmod 750 secrets
sudo chown -R 1000:$(id -g) secrets
sudo install -m 400 -o 1000 -g 1000 twentide-backup.key secrets/backup.key
docker compose run --rm -T --no-deps -v "$PWD/secrets:/keys" -e TWENTIDE_KEY_FILE=/keys/service.keys service restore /keys/backup.key < twentide-<date>.tar.age
sudo rm secrets/backup.key
rm twentide-backup.key    # your two copies are elsewhere
docker compose up -d --wait
```

A backup is restored only where there is nothing: it never writes over a service. The players' devices go on as they were, and
everybody with an account signs in again. What happened after the backup is lost, a device revoked since then included: revoke it again. An
account deleted since then is back too: delete it again.

**To move a service to another machine,** stop it before the last backup, so that nothing is played on it afterwards:

```sh
docker compose down
docker compose run --rm -T --no-deps service backup > twentide-$(date +%F-%H%M).tar.age
```

## Look after it

**Update.** Take a backup, then:

```sh
git pull && git submodule update
docker build -t twentide:$(git rev-parse --short HEAD) ..
# put the new name in .env as TWENTIDE_IMAGE
docker compose up -d --wait
```

Tables are cut for as long as the restart takes, so choose a quiet hour. Keep the old image and the backup.

**Go back.** Set the name of the old image in `.env` and run `docker compose up -d --wait`. If the new version changed the format of
the data, that is not enough: restore the backup taken before the update, into an empty folder, so that the current data stay where
they are.

```sh
docker compose down
sudo install -d -m 700 -o 1000 -g 1000 /srv/twentide-restored
# in .env: TWENTIDE_STORE=/srv/twentide-restored
```

Copy the private key and the backup into `deploy`, then run the commands of [Restore](#restore) from `sudo install` on; the `secrets` folder stays as it is.

**Watch it.** `/health` answers 503 when the data cannot be read. To whoever sends a secret it also says `"mail":"failing"` when
emails do not go out and `"disk":"low"` when space is short, which do not change the status. Make the secret:

```sh
(umask 077 && docker run --rm $IMAGE key > health.secret)    # move it, at the end, to where you watch from
sudo install -m 400 -o 1000 -g 1000 health.secret secrets/health.secret
```

Write `TWENTIDE_HEALTH_SECRET_FILE=/secrets/health.secret` in `.env`, run `docker compose up -d --wait`, and ask, from where the
copy is:

```sh
printf 'Authorization: Bearer %s\n' "$(cat health.secret)" | curl -H @- https://play.example.com/health
```

**The operator's commands** are run beside the service, as
`docker compose exec service node /app/packages/server/dist/service.mjs <command>`:

| Command | What it does |
|---|---|
| `invite <email>` | lets that address have an account |
| `link <email>` | the same, and writes a link that signs it in, for a day: for when emails do not arrive |
| `delete <email>` | says what goes with that account: the campaigns it is the only DM of, for everybody in them. `delete <email> yes` deletes it at once |
| `plan` | every account, its limits and what it uses |
| `plan <email> campaigns=3 players=6 space=500MB until=2027-12-31` | limits an account; `plan <email> default` removes the limits given |
| `log [account=<email>] [campaign=<id>] [action=refused] [days=7]` | who came in, and what was refused and why |
| `mail <email>` | sends a trial email |

## Settings

In `deploy/.env`. Only the first two are required, and the emails'.

| Variable | Default | What |
|---|---|---|
| `TWENTIDE_IMAGE` | | the image you built |
| `TWENTIDE_HOST` | | the name the service is reached at |
| `TWENTIDE_MAIL` | `smtp` | `smtp`, or `console` to write codes and links in the log |
| `TWENTIDE_SMTP_HOST`, `_USER`, `TWENTIDE_MAIL_FROM` | | the email server, and the address emails come from |
| `TWENTIDE_SMTP_PORT` | `587` | 465 for TLS from the start; on others the server must offer STARTTLS |
| `TWENTIDE_EMAILS_PER_DAY` | `90` | keep it under what your provider allows |
| `TWENTIDE_REGISTRATION` | `invite` | `open` lets anybody make an account, and then `TWENTIDE_PLAN` is required |
| `TWENTIDE_PLAN` | no limits | what an account may do unless given otherwise, as `campaigns=1 players=6 space=200MB`, or `none` |
| `TWENTIDE_OPEN` | `12` | campaigns open at once |
| `TWENTIDE_OPEN_PER_ACCOUNT` | `3` | of these, those made by one account |
| `TWENTIDE_CPUS` | `1.5` | processors the service may use |
| `TWENTIDE_STORE` | a Docker volume | a folder for the data instead, owned by user 1000 |
| `TWENTIDE_SECRETS` | `./secrets` | the folder of the secrets |
| `TWENTIDE_BACKUP_TO` | | the public key of the backups; without it there are none |
| `TWENTIDE_DISK_FREE_MB` | `5120` | free space under which `/health` says the disk is low |
| `TWENTIDE_HEALTH_SECRET_FILE` | | the secret that has `/health` tell of emails and the disk, such as `/secrets/health.secret` |
| `TWENTIDE_AT` | `127.0.0.1:8788` | where the proxy finds the service; keep it on `127.0.0.1` |
| `TWENTIDE_PROXIES` | the machine itself | the addresses believed on who connects |
| `TWENTIDE_CLIENT_HEADER` | `x-forwarded-for` | the header in which they say it, or `cf-connecting-ip` |

If you change the program and let others use your service, the [licence](../LICENSE) requires you to offer them your source. The "Source
code" link in the app's settings leads to this repository: set `SOURCE_URL`, in
[bridge.ts](../packages/server/src/bridge.ts), to where yours is, and build the image again.
