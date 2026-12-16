# DPCIST website

The website runs on Node.js (22.13 or newer). Its built-in SQLite module is currently experimental in Node 22 and may print a warning. The site uses plain HTML, CSS and browser JavaScript, and Nodemailer for notifications. Run `npm install` after obtaining the project or updating dependencies.

## Start locally

In Terminal:

```sh
cd ~/Desktop/DPCIST-Website
npm start
```

Open http://localhost:8000 and sign in at http://localhost:8000/admin. Stop the server with Ctrl+C. Restart it after changing `server.js`. If an older Python server is already using port 8000, stop that server before starting Node.

Existing SQLite accounts, posts, messages, sessions and uploaded files are used as they are. To create the *first* superadmin only on a fresh installation, run `npm run create-superadmin`; enter an email and a password of at least 12 characters. The program will refuse to create another superadmin if one already exists. Password input is hidden. Do not use this command as a password reset.

## Architecture

- `server.js`: Node HTTP server, JSON API, sessions, roles and validation; `db-adapter.js` provides SQLite locally and MySQL for hosting.
- `public/`: separate pages, styles and browser scripts; `site.js` renders public content and shared navigation; `admin.js` drives the admin portal.
- `data/trust.db`: SQLite database containing users, sessions, posts, contact messages and background-photo records.
- `uploads/`: image files. Records contain the corresponding `/uploads/` paths. These files are publicly accessible; do not upload sensitive photos.
- `server.py`: retained only as a legacy rollback copy; `npm start` does not use it. Do not run the old and new server together against the same database.

Admins can publish updates and gallery photos, manage home backgrounds, and read contact messages. Superadmins can also manage admin accounts. JPEG, PNG and WebP images up to 20,000,000 bytes are accepted. Removing a photo record does not delete its file.

For a consistent local backup, stop the server and copy both `data/` and `uploads/` together to protected, encrypted storage. Test restoring backups separately. Never publish the database, session data, passwords or contact messages. `npm test` runs isolated tests without touching real data.

## Contact message notifications

Each new contact submission is saved in the admin Messages tab. The server also queues one notification for each valid email address belonging to an admin or superadmin at submission time. The email contains no visitor details; recipients sign in to read the message. An admin added later does not receive notifications for earlier messages. Deleting a message also removes its queued notifications.

To enable Gmail delivery, choose a Gmail account to send from, enable 2-Step Verification and create an app password for it in your Google account. Never share the app password in chat, store it in the repository, or use the account's regular password. In zsh, after stopping the server, enter the following and type the values at the prompts (the app password is hidden):

```sh
cd ~/Desktop/DPCIST-Website
read 'GMAIL_USER?Gmail sender address: '
read -s 'GMAIL_APP_PASSWORD?Gmail app password: '
export GMAIL_USER GMAIL_APP_PASSWORD
npm start
```

Keep the Terminal open; after stopping the server run `unset GMAIL_USER GMAIL_APP_PASSWORD`. For a hosted deployment use the hosting provider's secret manager instead. If credentials are absent, messages and their notifications remain queued; the server warns at startup. Failed delivery is retried with backoff while the server runs. Check server logs and the admin Messages tab. SMTP acceptance is not a guarantee of inbox delivery; spam filters and quotas can still affect it. Crash recovery can cause an occasional duplicate. This local queue and in-memory controls are not a production-grade notification service.

## Before publishing online

The app has been adapted for GoDaddy Node.js Hosting, but is not yet verified on your account or approved for public launch. Your existing SQLite database and photos remain on this computer until deliberately migrated. Never commit them to GitHub.

### GoDaddy deployment checklist

1. Back up the current live site, its database and photos independently, and verify that they can be restored. Keep the current domain and site unchanged while preparing the new app.
2. Create a **private GitHub repository** containing the project code (never `.env`, `data/`, `uploads/`, databases, credentials or runtime photos). GoDaddy's Connect GitHub option can deploy from the selected repository and branch. Confirm its redeployment behavior in the dashboard; a Git push is not a database or photo backup.
3. Select a supported Node version at least 22.13, with build `npm run build` and start `npm start` if requested. Set `DPCIST_HOSTING=godaddy`, `DPCIST_DB=mysql`, `NODE_ENV=production`, and `SECURE_COOKIE=1` in the hosting environment. GoDaddy supplies `PORT`; do not hard-code it. Set `DPCIST_EMAIL_ENABLED=0` initially. Provision a new, dedicated empty GoDaddy-managed MySQL database: the app creates its own tables at startup. GoDaddy's `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` are read from the private environment. Never paste credentials into GitHub or chat. Optional `DB_SSL=1` requires a server certificate trusted by Node. Alternatively a private `MYSQL_URL` may be used for controlled tests.
4. Photos uploaded on GoDaddy are stored in `public/assets/uploads/` and served at `/uploads/`; they are public, not secrets. GoDaddy documents `public/assets` as persistent, but confirm persistence and backup/restore in your particular plan before launch. MySQL stores content, accounts, messages and photo references, not photo files. Back up both MySQL and photos separately, and test restoring both. GitHub holds code, not these changing records.
5. Deploy to the temporary address, then test login, permissions, content edits, photos, contact forms and HTTPS. GoDaddy warns preview and production can share one database: a preview is **not** necessarily a safe isolated test. Use dedicated test data or a separate database and confirm exactly which database the app uses. Do not migrate or delete the current site's data while testing.
6. The local migration utility checks a SQLite backup and referenced photos with `node scripts/migrate-sqlite-to-mysql.js` (dry run). Its `--apply` mode requires `DPCIST_DB=mysql` and `DPCIST_MIGRATION_CONFIRM=empty-database` and refuses a target containing application records. It copies records, not image files or sessions. Arrange a secure private transfer of the matching image files to the persistent uploads folder, and verify them. The target database must be empty; use a maintenance window and restore-tested backups. GoDaddy may not allow external MySQL connections, so confirm a secure supported migration method first. Migrated queued notifications can be sent once delivery is enabled.
7. GoDaddy Node hosting uses its email gateway rather than direct Gmail SMTP. Once ready to send real notifications, set `DPCIST_EMAIL_ENABLED=1`; this can deliver previously queued messages to admin/superadmin addresses. Test with permission and check logs and inboxes. The platform determines the sender; it will not necessarily be the Gmail address previously discussed. Local development can still use Gmail as described above.
8. Complete security review, account recovery, shared rate limiting, monitoring, backups and restore tests. Only after the new site works and you approve the change should the domain be connected/switched. Preserve existing DNS mail records and plan for rollback.

Run `npm run check:deploy` for the current launch blockers. The nonzero exit status is intentional until those blockers have been resolved and the checker has been updated. For experiments, `DPCIST_DATA_DIR` and `DPCIST_UPLOADS_DIR` can point to absolute directories; the database directory must be private and outside `public/`. Changing either setting does not migrate existing data or confirm that the new location is persistent. Never place the database or secrets in a public assets directory. The defaults remain `data/` and `uploads/` so existing local content is not moved.

Public hosting requires HTTPS, production-grade operations, account recovery, stronger shared rate limiting, monitoring and a security review. The site has no payment gateway. Confirm the contact details and organizational content with the trust before launch.
