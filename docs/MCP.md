# IP Hire MCP server

IP Hire has a remote MCP server at `/api/mcp`. Any AI client that supports
remote MCP with OAuth (Claude, ChatGPT and others) can connect to it and work
on the job search together with IP Hire.

## How the work is split

| The AI | IP Hire |
| --- | --- |
| Finds jobs on sources IP Hire does not cover: Remotive, We Work Remotely, Arc, and company boards on Greenhouse, Lever and Ashby | Searches Jooble and The Muse, and runs Auto-Pilot scoring |
| Judges fit against the profile and CV | Stores the profile, CVs, saved jobs, matches and applications |
| Tailors the CV and writes the cover letter and form answers | Sends email applications and submits forms through the extension |
| Hands everything to IP Hire | Keeps the tracker, the daily limit and the no-duplicates rule |

The same rules are sent to every client in the MCP `initialize` reply
(`src/lib/mcp/instructions.ts`), so every model follows them.

## Connecting

1. Run `node scripts/setup-db.js` once to add the `oauth_clients`, `oauth_codes` and `oauth_tokens` tables.
2. Set `APP_URL` (or `NEXTAUTH_URL`) to the public address, for example `https://iphire.vercel.app`.
3. In the AI client, add a custom connector with the address `https://<your app>/api/mcp`.
4. The client opens IP Hire's sign-in page. After you sign in, you choose Allow or Deny.

Discovery addresses: `/.well-known/oauth-protected-resource` and
`/.well-known/oauth-authorization-server`. Access tokens last one hour and refresh
tokens 30 days. Refresh tokens rotate on each use. Codes and tokens are stored only as SHA-256 hashes.

## Tools (version 0.2)

| Tool | What it does |
| --- | --- |
| `get_profile` | The job profile. API keys are never included. |
| `list_resumes`, `get_resume` | Saved CVs and the text of one CV |
| `get_screening_answers` | The person's saved answers to screening questions and declarations |
| `search_jobs` | Results from Jooble or The Muse, not saved |
| `list_saved_jobs`, `list_matches`, `list_applications` | Saved jobs, Auto-Pilot matches and the tracker |
| `add_jobs` | Saves jobs the AI found elsewhere, with link and source |
| `save_resume` | Saves a tailored CV: the AI's own finished PDF (base64 or a public https link, up to 3 MB), the CV text, or both. Without a PDF, IP Hire writes an ATS-friendly one |
| `save_application_draft` | Saves answers, a cover letter and the CV to use for one job, for the extension |
| `update_application_status` | Changes an application's status, with a note |
| `get_sending_status` | Mailbox, daily limit and emails left today |
| `send_application_email` | IP Hire emails the application from the person's Gmail with the CV as a PDF |
| `list_queue` | Forms the extension filled but left for the person, and forms it submitted |

## CV PDFs

- **The AI's own PDF (preferred):** connecting AIs are asked to make the PDF themselves in a professional ATS style and send it with `save_resume`. IP Hire checks that it is a real PDF, at most 3 MB, with no scripts or embedded files, and then sends and uploads it exactly as it is. Links must be public https addresses; IP Hire downloads them once and does not follow redirects.
- **IP Hire's own PDF:** from the CV text, IP Hire writes an ATS-friendly PDF: one column, real selectable text in Helvetica, the name and contact line at the top, standard section headings (Summary, Experience, Skills, Education, Projects, Certifications and so on, with common variants renamed), bullets with a hanging indent, and no tables, images or text boxes.

## IP Hire's submit step

- **Email applications:** `send_application_email` sends from the Gmail account the person connected in Settings, with the `gmail.send` scope only (IP Hire can't read the mailbox). It sends to one valid address, attaches the CV as a PDF, and logs the send and the application. It refuses when the daily limit is reached (20 by default, 1 to 100, set in Settings) and when the address, the employer's domain or the company name was emailed before. The send is recorded before it goes, so two requests at once can't both email one employer.
- **Forms:** the extension fills profile fields, then the AI's saved draft for that page, then the person's saved screening answers, and uploads the CV as a PDF. If the person turned on **Auto-submit** in the extension popup (off by default), it presses Submit, but only when every required field has an answer and the page has no captcha and no password field. Otherwise the form goes to the queue (`list_queue`) with the reasons.
- **Never automated:** captchas and other bot checks, and creating accounts on job sites.
- **WhatsApp and Telegram:** only for replies to recruiters who wrote first. Cold messages get numbers blocked.

## Setup for version 0.2

1. Run `node scripts/setup-db.js` to add `user_application_drafts`, `user_resume_files`, `user_mail_accounts`, `user_sent_emails` and `user_apply_queue`.
2. Set `SETTINGS_ENCRYPTION_KEY` to a long random string (for example `openssl rand -base64 32`). Keys saved before this stay readable and are encrypted the next time they are saved. Keep this value: losing it makes saved keys and Gmail connections unreadable.
3. Gmail sending, in Google Cloud Console:
   - Enable the Gmail API.
   - On the OAuth consent screen, add the scopes `openid`, `email` and `https://www.googleapis.com/auth/gmail.send`, and add yourself as a test user.
   - Create an OAuth client of type "Web application" with the redirect URI `https://<your app>/api/gmail/callback`.
   - Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
   - While the app is in testing mode, Google ends the connection after 7 days, so reconnect in Settings. Publishing the app for other users needs Google's verification of the `gmail.send` scope.
4. Reload the extension in `chrome://extensions` to get the auto-submit switch.

## Still open
- Rate limits on `/api/auth/register`, `/api/oauth/register` and `/api/oauth/token`.
- A page to see and remove connected AI clients.
- A dashboard view of the queue (today it is in `list_queue` and `GET /api/apply-queue`).
