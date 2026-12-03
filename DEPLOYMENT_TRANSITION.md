# ShareCare Deployment Transition: Render

This document describes deploying the ShareCare parenting-plan application to
Render. It reflects the current repository layout and uses separate Render
services for the frontend and API. MongoDB remains an external managed
database, such as MongoDB Atlas.

## 1. Application architecture

| Component | Current implementation | Render target |
| --- | --- | --- |
| Frontend | React, Vite, React Router | Static Site |
| API | Node.js 20, Express | Web Service |
| Database | MongoDB via Mongoose | MongoDB Atlas or another managed MongoDB service |
| Authentication | Firebase Authentication in the browser; Firebase Admin verification in the API | New Firebase project owned by the incoming team |
| Invitation email | Gmail API OAuth, optional | API environment variables |

Render should build the frontend and API separately. The Docker Compose files
are for local development; they are not the production deployment definition.
The current Dockerfiles start development servers, so use Render's native
Node/static service settings below rather than deploying those Dockerfiles.

## 2. Before deploying

### Create provider accounts and resources under the incoming owners

The incoming team should create or use its own organization-managed accounts
for every provider below. Do not depend on the previous team's personal
accounts, billing, credentials, or access. Where a provider supports teams or
organizations, invite individual maintainers instead of sharing one login.

These are **service operator/provider accounts**, not accounts for people using
the ShareCare application.

| Provider | Incoming owner setup |
| --- | --- |
| Git hosting | Ensure the incoming team can access the repository and authorize its own Render account to deploy it. |
| Render | Create the team's Render account/workspace, set billing and service ownership, and connect the repository. |
| MongoDB Atlas | Create the team's Atlas account/organization/project and a new production cluster, database user, and database. |
| Firebase / Google Cloud | Create a new Firebase project, register a web app, configure Authentication, and create a Firebase Admin service-account key. |
| Gmail / Google Cloud (optional) | If the app will send invitation email, create/own the Gmail OAuth credentials and enable the Gmail API for the sender account. |
| Domain registrar / DNS (optional) | Ensure the incoming team controls the domain and DNS records used for the frontend and invitation links. |

Keep a provider ownership register with the organization/team owner, billing
contact, individual administrators, recovery method, and renewal details. Do
not put passwords, recovery codes, API keys, or private keys in this document
or the repository.

#### New Firebase project checklist

1. Create a Firebase project under the incoming team's Google account or
   organization.
2. Register a Web App and copy its web configuration into the frontend
   `VITE_FIREBASE_*` variables described below.
3. Enable the authentication providers the application will offer (for
   example, email/password and any configured OAuth provider).
4. Add the Render frontend hostname and any custom domain to Firebase
   Authentication's authorized domains.
5. Create a Firebase Admin service account/key for the API and store its JSON
   only in the Render API service's `FIREBASE_SERVICE_ACCOUNT_JSON` secret.

Creating a new Firebase project does **not** copy existing Firebase
Authentication users. If an existing production Firebase project or user
accounts need to be retained, agree on a Firebase user migration before
switching projects. Otherwise, plan for application users to register/sign in
under the new project and determine how their existing MongoDB records will be
re-associated. The app stores Firebase UIDs in MongoDB, so changing UIDs without
mapping them can disconnect users from their existing plans.

#### Create a MongoDB Atlas account and production database

1. Go to [MongoDB Atlas](https://cloud.mongodb.com/) and create an account
   controlled by the incoming team. Create an organization and a project for
   this application; do not use the previous team's account or development
   cluster.
2. In the project, create a cluster in a region near the Render API service.
   Choose a tier that meets the production workload, availability, backup, and
   budget requirements. A free cluster is useful for evaluation, but review its
   limits before selecting it for production data.
3. In **Security → Database Access**, add a database user with password
   authentication. Use a unique generated password and grant only `readWrite`
   access to the app database, `parenting_db`. This is a database user, separate
   from the Atlas website account.
4. In **Security → Network Access**, add the Render API service's outbound IP
   ranges after creating the API service. Find the ranges on its Render
   **Connect → Outbound** page. Do not leave the database open to all IP
   addresses. If you need local development access, add the developer's current
   IP separately and remove it when no longer needed.
5. In Atlas, open the cluster's **Connect → Drivers** instructions, select Node,
   and copy the connection string. Replace the username and password
   placeholders, set the database path to `parenting_db`, and URL-encode any
   special characters in the credentials.
6. Add the completed URI as `MONGODB_URI` in the Render API service's
   Environment settings. Treat it as a secret; do not put the live value in
   this document, source control, or deployment logs.
7. After the API service is deployed and its network range is allowed, verify
   `/api/health` reports `"database":"connected"` and exercise a database-backed
   workflow. Configure Atlas backups and test a restore before storing real
   user data.

Create separate projects/clusters and credentials for staging and production.
If data must be transferred from the previous database, get approval and take
and test a backup first; do not assume that creating a new Atlas account copies
any data.

#### Set up Gmail sending with Google Cloud OAuth

Invitation email is optional. The API sends mail through the Gmail API using a
refresh token; it does not use SMTP. Use the Google OAuth Playground browser
interface below to obtain the refresh token; no local commands are needed.

1. Sign in to [Google Cloud Console](https://console.cloud.google.com/) with
   an incoming-team-owned Google or Google Workspace account. Use the new
   Firebase project's associated Google Cloud project, or create a separate
   production mail project if the team wants to isolate its credentials.
2. In **APIs & Services → Library**, find and enable **Gmail API** for that
   project.
3. Configure the OAuth consent screen (in the current console this is under
   **Google Auth Platform**). Set the app name, support email, and audience.
   Choose **Internal** only if every person authorizing the app is in the
   owning Google Workspace organization; otherwise choose **External** and
   configure the required test users while testing.
4. Create an OAuth client ID with application type **Web application** and
   add `https://developers.google.com/oauthplayground` as an **Authorized
   redirect URI**. Google OAuth Playground must use this exact redirect URI.
   Keep the client credentials private.
5. Open the official [Google OAuth 2.0
   Playground](https://developers.google.com/oauthplayground/) in your browser.
   Open its settings (gear icon), enable **Use your own OAuth credentials**, and
   enter the client ID and client secret from the OAuth client you just created.
   Set access type to **Offline** and enable the consent prompt if those options
   are shown. Verify the browser address is `developers.google.com` before
   entering the client secret.
6. In Step 1 of the Playground, enter
   `https://www.googleapis.com/auth/gmail.send` as the scope and select
   **Authorize APIs**. Sign in as the Gmail/Workspace account that will send
   invitations and approve the requested permission.
7. In Step 2, select **Exchange authorization code for tokens**. Copy the
   resulting refresh token and treat it like a password. Do not copy it into
   this document, source control, or chat. Do not use the Playground's default
   OAuth credentials: Google notes that refresh tokens issued to its default
   client are revoked after 24 hours; configure the incoming team's own client
   credentials as described above.
8. Add these values to the Render API service's Environment settings:
   - `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET` from the OAuth client.
   - `GMAIL_REFRESH_TOKEN` from the Playground.
   - `GMAIL_USER` set to the authorized sender's email address.
   - Optionally `GMAIL_FROM_ADDRESS` and `EMAIL_REPLY_TO`.
9. Redeploy the API and send a test invitation to an address you control.
   Check the recipient mailbox and Render logs; do not log OAuth tokens.

The `gmail.send` scope is sensitive. For an External OAuth app left in Testing,
Google can expire refresh tokens after seven days; this is not suitable for
ongoing production sending. Before launch, review Google's current OAuth
verification/publishing requirements for the app's audience and requested
scope. If using a Google Workspace Internal app, confirm that the sender and
any authorizing users are covered by the organization's policies.

### Protect credentials and user data

- The local `docker-compose.override.yml` contains a MongoDB URI and credentials,
  and a Firebase service-account key file is present in the project workspace.
  Use credentials created under the incoming team's provider accounts for the
  new deployment; do not copy these local values into Render or the new repo.
- Store deployment secrets only in the appropriate provider's secret settings,
  such as the Render service's Environment settings.
- If either credential file or its contents have ever been pushed to a remote
  repository, remove it from the repository and its history. Removing a file
  in a later commit does not erase it from earlier Git history.
- Confirm `.env`, private keys, and local override files are not tracked or
  included in a public repository. Keep them out of build artifacts and logs.
- This application can store family and child-related information. Use
  least-privilege database credentials, restrict administrative access, define
  a backup/retention policy, and review the privacy, legal, and security
  requirements that apply before accepting real user data.

### Decide whether to migrate existing data

Choose whether the new Atlas cluster starts empty or receives a copy of the
current `parenting_db`. The owner can provide a one-time encrypted archive so
the incoming team can restore it into their own Atlas cluster:

#### Install MongoDB Database Tools (Ubuntu 24.04 / WSL)

1. Open the [MongoDB Database Tools Download
   Center](https://www.mongodb.com/try/download/database-tools/). Select
   **Ubuntu 24.04**, the **DEB** package, and the architecture matching the
   machine. Download the package.
2. In the Ubuntu/WSL terminal, go to the directory containing the downloaded
   package and install it. For an x86-64 download, run:

   ```bash
   sudo apt install ./mongodb-database-tools_*_amd64.deb
   ```

   If you selected a different architecture, use that package's filename
   instead. If the browser downloaded the package in Windows, access that
   folder from WSL under `/mnt/c/Users/<Windows-user>/Downloads`, or move the
   package into the Linux home directory first.
3. Verify that both required tools are available:

   ```bash
   mongodump --version
   mongorestore --version
   ```

For other operating systems or package formats, follow MongoDB's [official
installation guide](https://www.mongodb.com/docs/database-tools/installation/).

#### Uploading database info (current owner)

1. As the current database owner, confirm the transfer is approved and identify
   the source cluster. The local configuration names the database
   `parenting_db`; verify the live source and database in Atlas.
2. On a trusted machine with MongoDB Database Tools installed, create or use an
   authorized source database user with read-only access to `parenting_db`, and
   allow that machine's IP address in the source Atlas project's Network Access
   list. Do not share an Atlas owner login or application credentials with the
   incoming team.
3. Pause writes to the source during the final export, or schedule a maintenance
   window so changes made during the copy are not lost. Provide the source URI
   and credentials to the export process through a protected temporary
   environment variable named `SOURCE_URI`; do not paste live values into
   source files, this guide, or shell history.
4. Export the source database to a temporary path outside the repository:

   ```bash
   mongodump --uri="$SOURCE_URI" --db=parenting_db \
     --archive=/secure-transfer/sharecare.archive.gz --gzip
   ```

5. `--gzip` compresses the archive but does not encrypt it. Encrypt it with an
   approved method or store it on encrypted storage before sharing. Upload the
   archive to an access-controlled secure file-transfer service, and send any
   decryption key through a separate channel. This is a separate handoff file;
   it is not included in the repository or attached to this guide.
6. After the incoming team confirms the archive is received and restorable,
   remove temporary source access when it is no longer needed.

If you prefer to let incoming operators export directly instead of uploading
an archive, create a dedicated temporary Atlas database user with only `read`
access to `parenting_db`, allow only their known IP addresses, and send its
connection details through a secure channel. Do not grant Atlas project-owner
access or share the existing application database credentials. Remove the
temporary database access after the copy.

#### Downloading database info (incoming team)

1. Create the destination Atlas cluster and a database user with `readWrite`
   access to `parenting_db`. Add the restore machine's IP address to the
   destination Atlas Network Access list. Allow the new Render API service's
   outbound IP ranges in the destination project for normal app access.
2. Download the archive using the secure file-transfer service selected by the
   owner. Obtain any decryption key through the separate channel, decrypt the
   archive, and keep it outside the repository.
3. Provide the destination URI to the restore process through a protected
   temporary environment variable named `TARGET_URI`; do not paste live values
   into source files, this guide, or shell history. On a trusted machine,
   restore into the empty destination database:

   ```bash
   mongorestore --uri="$TARGET_URI" --nsInclude='parenting_db.*' \
     --archive=/secure-transfer/sharecare.archive.gz --gzip
   ```

   Do not add `--drop` unless an authorized operator has confirmed that
   overwriting destination collections is intended.
4. Verify collection/document counts, indexes, representative records, and
   application workflows against the new database. Update Render's `MONGODB_URI`
   to the destination URI and confirm `/api/health` reports
   `"database":"connected"`. Keep the old database unchanged until the new
   deployment is accepted and a rollback plan is agreed.
5. After validation, remove local temporary archive copies. Keep any required
   backup only in approved encrypted backup storage under the incoming team's
   retention policy.

If a maintenance window is not acceptable, ask the source and destination
database owners to evaluate Atlas Live Migration or another managed migration
approach. If no data needs to be retained, create an empty production database
instead. Never put a live database dump in either the old or new source
repository: Git clones and history are not a secure database transfer or backup
mechanism.

Importing MongoDB does not transfer Firebase Authentication users. Because
ShareCare records are associated with Firebase UIDs, preserve the existing
Firebase project or complete an approved UID/account mapping before directing
existing users to a new Firebase project. Otherwise, existing MongoDB records
may no longer be associated with the users who sign in.

After creating the new Atlas cluster as described above, allow the Render
service's outbound IP ranges in the Atlas network access list and put the new
cluster's connection string in Render. Do not reuse the old development URI.

### Confirm source control and ownership

- Push the intended branch to the Git provider connected to Render.
- Confirm the repository contains the project root, `frontend/`, and
  `backend/`.
- The current worktree may contain unrelated uncommitted changes. Review and
  commit only the changes intended for deployment.
- Ensure someone with production ownership can access Render, MongoDB, Firebase,
  and the email provider, and can respond to deployment or data incidents.

## 3. Create the API Web Service

In the Render Dashboard, create a **New + → Web Service**, connect the
repository, and configure:

| Setting | Value |
| --- | --- |
| Name | A service name such as `sharecare-api` |
| Root Directory | `backend` |
| Runtime | Node |
| Build Command | `npm ci` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |

Set `NODE_VERSION` explicitly in Render for reproducible builds. The project
Dockerfiles currently use Node 20, but the frontend uses Vite 7, which requires
Node 20.19+ or 22.12+. Set `NODE_VERSION=24.22.1` on both services (Render's
current default when this guide was prepared), or choose another maintained
version compatible with Vite and pin the same version for both. Verify the
build and tests before release. Do not set a fixed `PORT` on Render: the API
reads Render's injected `PORT` value and Express listens on it.

Add these environment variables to the API service:

| Variable | Required? | Value / purpose |
| --- | --- | --- |
| `NODE_ENV` | Yes | `production` |
| `NODE_VERSION` | Yes | `24.22.1` (or another maintained Vite-compatible version); use the same pinned version on both services. |
| `MONGODB_URI` | Yes | New production MongoDB connection string, with the intended database name and credentials. Encode special characters in the username/password as required by MongoDB URI syntax. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Yes for Firebase-authenticated features | Full JSON contents of the newly generated Firebase Admin service-account key. Set as a secret in Render; do not commit it. The API accepts this variable directly. |
| `APP_BASE_URL` | Yes for invitation links | Public frontend URL, including `https://`, with no trailing slash; update it if the frontend domain changes. |
| `GMAIL_CLIENT_ID` | Only if sending invitation email | Gmail OAuth client ID. |
| `GMAIL_CLIENT_SECRET` | Only if sending invitation email | Gmail OAuth client secret. |
| `GMAIL_REFRESH_TOKEN` | Only if sending invitation email | Gmail OAuth refresh token with the required Gmail API access. |
| `GMAIL_USER` | Only if sending invitation email | Gmail account used to send messages. |
| `GMAIL_FROM_ADDRESS` | Optional for email | Desired sender header. If omitted, the app derives a sender using `GMAIL_USER`. |
| `EMAIL_REPLY_TO` | Optional for email | Reply-to address. |

`FIREBASE_SERVICE_ACCOUNT_PATH` is a file-based alternative supported by the
API, but Render's environment-variable approach using
`FIREBASE_SERVICE_ACCOUNT_JSON` avoids relying on a key file being present in
the service image.

If Gmail is not configured, do not treat invitation-email functionality as
ready. The invitation routes report that Gmail is not configured when those
credentials are missing.

After creating the service, record its public URL, for example
`https://sharecare-api.onrender.com`. Do not add `/api` to the URL: frontend
requests append their own `/api/...` paths.

## 4. Create the frontend Static Site

Create a **New + → Static Site** from the same repository and configure:

| Setting | Value |
| --- | --- |
| Name | A service name such as `sharecare-web` |
| Root Directory | Leave blank (repository root) |
| Build Command | `npm ci --prefix frontend && npm run build --prefix frontend` |
| Publish Directory | `frontend/dist` |

The root directory is intentionally the repository root because the frontend
package manifest refers to the local backend package as `file:../backend`.
Set `SKIP_INSTALL_DEPS=true` for the Static Site so Render does not try to
install dependencies from the repository-root package; the build command
installs the frontend dependencies explicitly.

Add these environment variables to the Static Site. Vite reads them at build
time, so trigger a new deploy after adding or changing them:

| Variable | Required? | Value / purpose |
| --- | --- | --- |
| `NODE_VERSION` | Yes | Same pinned Node version as the API service, e.g. `24.22.1`. |
| `VITE_API_BASE_URL` | Yes | The API service's public origin, e.g. `https://sharecare-api.onrender.com`, without a trailing slash or `/api`. |
| `VITE_FIREBASE_API_KEY` | Yes for Firebase sign-in | Firebase web-app API key. |
| `VITE_FIREBASE_AUTH_DOMAIN` | Yes for Firebase sign-in | Firebase project's auth domain. |
| `VITE_FIREBASE_PROJECT_ID` | Yes for Firebase sign-in | Firebase project ID. |
| `VITE_FIREBASE_STORAGE_BUCKET` | Yes for Firebase features that use it | Firebase storage bucket from the web app configuration. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Yes for Firebase sign-in | Firebase web-app messaging sender ID. |
| `VITE_FIREBASE_APP_ID` | Yes for Firebase sign-in | Firebase web-app app ID. |

The `VITE_` values are included in browser-delivered assets; they are public
client configuration, not a place for private keys or server secrets. Restrict
the Firebase API key in Google Cloud where practical, and configure Firebase
Authentication's authorized domains to include the deployed frontend hostname
and any custom domain.

### React Router fallback

The frontend uses client-side routes, including invitation routes. In the
Static Site's **Redirects/Rewrites** settings add a rewrite:

| Source | Destination | Action |
| --- | --- | --- |
| `/*` | `/index.html` | Rewrite |

This allows refreshes and direct links to application routes to load the SPA.

## 5. Connect the services

Once Render assigns the frontend's public URL:

1. Set the API service's `APP_BASE_URL` to that frontend URL.
2. Confirm the frontend's `VITE_API_BASE_URL` points to the API service origin.
3. Add the frontend hostname to Firebase Authentication's authorized domains.
4. Add the final custom frontend domain to Firebase if using one, and update
   both `APP_BASE_URL` and `VITE_API_BASE_URL` as appropriate.
5. Redeploy the API after changing API environment variables and redeploy the
   static site after changing any `VITE_` value.

The API currently installs permissive CORS middleware. Before opening the
production service broadly, review this and restrict allowed browser origins to
the production frontend domain (and any deliberately supported preview
domains). CORS is not an authentication mechanism.

## 6. Deploy and verify

1. Deploy the API first and inspect its Render build/runtime logs.
2. Open `https://<api-host>/api/health`. A healthy response should contain
   `"server":"running"` and `"database":"connected"`.
3. Deploy the frontend and wait for the static build to finish.
4. Open the public frontend URL and verify:
   - The initial page loads and direct navigation/refresh works on a nested
     route.
   - Firebase sign-up/sign-in completes and the API synchronizes the account.
   - Creating, reloading, and editing a plan works, confirming API access and
     database persistence.
   - Invitations open the correct frontend domain; test email delivery only
     after Gmail OAuth is configured.
   - Admin-only pages/actions are available only to intended admins.
5. Review the browser console, network requests, and both Render services' logs
   for failed API calls, CORS errors, Firebase authorization errors, and
   database connection failures.

The health endpoint returns HTTP 200 even when the database is disconnected.
Therefore, a green Render health check alone does not confirm the database is
ready; verify that its JSON says `"database":"connected"` and exercise a
database-backed workflow. Database-backed routes return 503 when MongoDB is
unavailable.

## 7. Operations and release handoff

- **Deploys:** Render can auto-deploy on pushes to the selected branch. Decide
  which branch is production, require review for changes to it, and use
  separate services/databases for staging and production.
- **Config changes:** Keep production values in Render's environment settings.
  Manage secrets through the provider and Render; redeploy services after
  changing values.
- **Database continuity:** Set up regular Atlas backups/snapshots, retention,
  and a documented restore test. Render's service filesystem is not a
  substitute for durable database storage.
- **Monitoring:** Review deploy events and runtime logs. Alert on repeated
  restarts, failing health checks, MongoDB disconnections, and authentication
  or email failures.
- **Rollback:** Use Render's deploy history to redeploy the last known-good
  frontend/API versions. Confirm schema compatibility before rolling back code
  after a database change.
- **Incidents:** Record the service owner, database restore procedure, credential
  management procedure, and escalation contacts outside this public repository.
- **Privacy:** Do not use production personal information in test/preview
  environments. Ensure access, retention, deletion, and breach-response
  procedures are approved before launch.

## 8. Local reference

For local development, follow the root `README.md` and `.env.example` files.
Do not use the development Docker Compose configuration as a source of
production secrets or as a substitute for the Render settings described here.

## 9. Provider documentation

- [Render Static Sites](https://render.com/docs/static-sites)
- [Render Web Services](https://render.com/docs/web-services)
- [Render Node.js version selection](https://render.com/docs/node-version)
- [Render outbound IP addresses](https://render.com/docs/outbound-ip-addresses)
- [Render redirects and rewrites](https://render.com/docs/redirects-rewrites)
- [MongoDB Atlas IP access list](https://www.mongodb.com/docs/atlas/security/ip-access-list/)
- [Create an Atlas free cluster](https://www.mongodb.com/docs/atlas/tutorial/deploy-free-tier-cluster/)
- [Manage Atlas database users](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/)
- [Install MongoDB Database Tools](https://www.mongodb.com/docs/database-tools/installation/)
- [Enable the Gmail API](https://developers.google.com/workspace/gmail/api/quickstart)
- [Gmail API OAuth scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)
- [Google OAuth for web server applications](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Google OAuth app audience and testing](https://support.google.com/cloud/answer/15549945)
- [Firebase Authentication authorized domains](https://firebase.google.com/docs/auth/web/redirect-best-practices#add_authorized_domains)
