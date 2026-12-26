# DPCIST website

Website and content-management application for the Donyi Polo Centre for Indigenous Sustainable Trust, supporting its work in cultural heritage, education and community in Arunachal Pradesh, India.

The project combines a public-facing website with an admin portal for managing content, images and contact messages.

## Features

- Pages covering the trust, its Gurukul, updates, gallery and ways to get involved.
- Admin and superadmin accounts with role-based permissions.
- Publishing tools for updates, gallery images and homepage backgrounds.
- A contact form with queued notifications for administrators.
- Local SQLite development and MySQL support for hosted deployments.

## Tech stack

- **Frontend:** HTML, CSS and browser JavaScript.
- **Backend:** Node.js HTTP server and JavaScript.
- **Database:** SQLite for local development; MySQL for hosted deployments.
- **Images:** Cloudinary for hosted uploads and local files for development, validated and processed with Sharp.
- **Notifications:** Nodemailer with Gmail for local use; GoDaddy's email gateway when configured for GoDaddy hosting.

## Getting started

Requirements: Node.js 22.13 or newer and npm. Node 22 may show an experimental warning for its built-in SQLite module.

```sh
git clone <repository-url>
cd DPCIST-Website
npm install
npm start
```

Visit [http://localhost:8000](http://localhost:8000); the admin portal is at [http://localhost:8000/admin](http://localhost:8000/admin). Stop the server with `Ctrl+C`.

For a fresh local installation, create the first superadmin interactively:

```sh
npm run create-superadmin
```

This command is not a password-reset tool and refuses to create another superadmin when one already exists. Never commit credentials, database contents or uploaded private data.

## Project structure

```text
public/                  Website pages, styles, images and browser scripts
  index.html             Homepage
  site.js                Shared navigation, footer and public-site behavior
  admin.html, admin.js   Admin portal
server.js                Node.js HTTP server and API
db-adapter.js            SQLite/MySQL database access
email-gateway.js         GoDaddy-hosted notification delivery
scripts/                 Deployment checks and migration utility
tests/                   Automated tests
data/                    Local SQLite data (not committed)
uploads/                 Local uploaded images (not committed)
```

`server.py` is a legacy rollback copy; it is not used by `npm start`.

## Testing

```sh
npm test
```

Tests use isolated temporary data. MySQL integration and migration tests require an explicitly configured disposable local test database and are skipped otherwise; see the test files for the safety checks and environment variable.

## Data and notifications

Locally, the default database is `data/trust.db` and images are stored in `uploads/` unless Cloudinary is configured. GoDaddy uses MySQL for records and requires Cloudinary for new photos. Existing `/uploads/` links still read from `DPCIST_UPLOADS_DIR` (default on GoDaddy: `public/assets/uploads/`). Nothing automatically transfers or deletes old photos.

### Hosted photo setup

1. Back up existing photos and database records before a redeploy. Create an Image and Video API account and a dedicated key in Cloudinary Console → Settings → API Keys.
2. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` as separate server-side secrets in GoDaddy. Keep them out of source control and browser code. No unsigned preset is needed. Keep the same cloud for any environments sharing image records.
3. Check the startup diagnostic for `"newUploads":"cloudinary"`. This checks configuration presence, not authentication. Test a public, non-sensitive image through Admin and check the Media Library and the website before bulk uploads. Missing or rejected credentials block new hosted photos rather than falling back to local storage.
4. The website stores public HTTPS image URLs. Sharp makes a WebP copy up to 2400 px on the longest side before uploading. Keep original photos and database backups separately. Removing a website entry does **not** delete the public Cloudinary asset; remove it from the Media Library separately if necessary after checking other references.

Contact messages are saved in the database, and notifications are queued for valid admin and superadmin email addresses. Local Gmail delivery requires `GMAIL_USER` and `GMAIL_APP_PASSWORD` in the environment. On GoDaddy, `DPCIST_EMAIL_ENABLED=1` enables the platform's email gateway instead of Gmail SMTP; enabling it can send previously queued notifications. The gateway determines the sender. Keep credentials out of source control and use a secret manager for hosting.

## Deployment

The application has GoDaddy Node.js hosting support but has **not been verified as production-ready**. Before publishing, confirm HTTPS, security controls, account recovery, monitoring, persistent storage and independently tested backups. Preview and production may share a database; verify the actual isolation before testing.

For GoDaddy, provide a dedicated MySQL database and configure `DPCIST_HOSTING=godaddy`, `DPCIST_DB=mysql`, `NODE_ENV=production` and `SECURE_COOKIE=1`. The app reads the managed `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD` environment variables; `MYSQL_URL` is also supported. GoDaddy provides `PORT`. Start with notifications disabled, and verify them separately before enabling delivery.

`npm run check:deploy` lists outstanding launch checks. `node scripts/migrate-sqlite-to-mysql.js` performs a read-only migration dry run; applying the migration requires explicit confirmation and an empty target. It does not transfer image files or sessions. Back up and verify data before any migration.

## License

No license has been specified for this project. Contact the repository owner before reusing or redistributing its contents.
