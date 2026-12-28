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

## Tools in version 0.1 (read-only)

| Tool | What it returns |
| --- | --- |
| `get_profile` | The job profile. API keys are never included. |
| `list_resumes`, `get_resume` | Saved CVs and the text of one CV |
| `search_jobs` | Results from Jooble or The Muse, not saved |
| `list_saved_jobs` | Saved jobs |
| `list_matches` | Auto-Pilot matches waiting for a decision |
| `list_applications` | The application tracker |

## Next versions

### Hand-over tools (the AI writes into IP Hire)
- `add_jobs`: jobs the AI found elsewhere, saved with their source and link.
- `save_resume`: a tailored CV, stored as text and rendered to PDF for uploads (the extension uploads a `.md` file today, which most job sites refuse).
- `save_application_draft`: answers and cover letter for one job, ready for the extension.
- `update_application_status`: the tracker.

### IP Hire's own submit step
- **Email applications:** `send_application_email` sends from the person's own mailbox through the Gmail API (OAuth with the `gmail.send` scope). It sends only to the address the job post gives. It has a daily limit of 20 by default, which the person can change, and it never emails the same employer address twice. Every send is logged in the tracker.
- **Forms:** an auto-submit switch in the extension, off by default, that only the person can turn on. When it is on, the extension presses Submit after it fills the form.
- **Screening answers:** declarations and screening questions (right to work, visa sponsorship, notice period, salary range and the like) come only from answers the person saves in profile settings. A question with no saved answer puts the application in a queue for the person instead of being guessed.
- **What is never automated:** captchas and other bot checks, and creating accounts on job sites. Those applications go to the person's queue with the form already filled.
- **WhatsApp and Telegram:** only for replies to recruiters who wrote first. Cold messages get numbers blocked.

### Security work still open
- AI API keys (`llm_config.apiKey`) and the Jooble key are stored in plain text in `user_settings`. Encrypt them at rest with a server key (AES-256-GCM).
- Add rate limits to `/api/auth/register`, `/api/oauth/register` and `/api/oauth/token`.
- Add a page where the person can see and revoke connected AI clients.
