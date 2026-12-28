// Every table the app uses. Anything a person saves carries their userId, and
// the id is only unique per person, so two people can save the same job.
//
// The older tables without an owner (settings, resumes, cover_letters, chats,
// applications, interviews, saved_jobs, autopilot_runs, autopilot_jobs) are
// deliberately not listed: they stay in the database untouched as a private
// backup, and the app no longer reads or writes them.
const options = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4';

const tables = {
  users: `
    \`id\` VARCHAR(255) PRIMARY KEY,
    \`email\` VARCHAR(255) NOT NULL UNIQUE,
    \`password_hash\` VARCHAR(255) NOT NULL,
    \`name\` VARCHAR(255) NOT NULL,
    \`createdAt\` BIGINT NOT NULL`,

  user_settings: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`key\` VARCHAR(255) NOT NULL,
    \`value\` LONGTEXT NOT NULL,
    PRIMARY KEY (\`userId\`, \`key\`)`,

  user_resumes: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`id\` VARCHAR(255) NOT NULL,
    \`name\` VARCHAR(255) NOT NULL,
    \`content\` LONGTEXT NOT NULL,
    \`score\` INT NOT NULL,
    \`atsFeedback\` LONGTEXT NOT NULL,
    \`version\` INT NOT NULL,
    \`createdAt\` BIGINT NOT NULL,
    PRIMARY KEY (\`userId\`, \`id\`)`,

  user_cover_letters: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`id\` VARCHAR(255) NOT NULL,
    \`title\` VARCHAR(255) NOT NULL,
    \`jobTitle\` VARCHAR(255) NOT NULL,
    \`company\` VARCHAR(255) NOT NULL,
    \`content\` LONGTEXT NOT NULL,
    \`style\` VARCHAR(255) NOT NULL,
    \`createdAt\` BIGINT NOT NULL,
    PRIMARY KEY (\`userId\`, \`id\`)`,

  user_chats: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`id\` VARCHAR(255) NOT NULL,
    \`title\` VARCHAR(255) NOT NULL,
    \`messages\` LONGTEXT NOT NULL,
    \`createdAt\` BIGINT NOT NULL,
    \`updatedAt\` BIGINT NOT NULL,
    PRIMARY KEY (\`userId\`, \`id\`)`,

  user_applications: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`id\` VARCHAR(255) NOT NULL,
    \`jobId\` VARCHAR(255),
    \`title\` VARCHAR(255) NOT NULL,
    \`company\` VARCHAR(255) NOT NULL,
    \`location\` VARCHAR(255) NOT NULL,
    \`salary\` VARCHAR(255) NOT NULL,
    \`remote\` VARCHAR(255) NOT NULL,
    \`status\` VARCHAR(255) NOT NULL,
    \`dateApplied\` BIGINT,
    \`notes\` LONGTEXT NOT NULL,
    \`followUps\` TINYINT NOT NULL,
    \`reminderDate\` BIGINT,
    \`jobDesc\` LONGTEXT,
    PRIMARY KEY (\`userId\`, \`id\`)`,

  user_interviews: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`id\` VARCHAR(255) NOT NULL,
    \`applicationId\` VARCHAR(255),
    \`company\` VARCHAR(255) NOT NULL,
    \`position\` VARCHAR(255) NOT NULL,
    \`dateTime\` BIGINT NOT NULL,
    \`timeZone\` VARCHAR(255) NOT NULL,
    \`meetingLink\` VARCHAR(255),
    \`interviewer\` VARCHAR(255),
    \`checklist\` LONGTEXT NOT NULL,
    \`notes\` LONGTEXT,
    \`createdAt\` BIGINT NOT NULL,
    PRIMARY KEY (\`userId\`, \`id\`)`,

  user_saved_jobs: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`id\` VARCHAR(255) NOT NULL,
    \`title\` VARCHAR(255) NOT NULL,
    \`company\` VARCHAR(255) NOT NULL,
    \`location\` VARCHAR(255) NOT NULL,
    \`salary\` VARCHAR(255) NOT NULL,
    \`remote\` VARCHAR(255) NOT NULL,
    \`jobType\` VARCHAR(255) NOT NULL,
    \`description\` LONGTEXT NOT NULL,
    \`techStack\` LONGTEXT NOT NULL,
    \`industry\` VARCHAR(255) NOT NULL,
    \`url\` VARCHAR(255),
    \`createdAt\` BIGINT NOT NULL,
    PRIMARY KEY (\`userId\`, \`id\`)`,

  user_autopilot_runs: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`id\` VARCHAR(255) NOT NULL,
    \`status\` VARCHAR(255) NOT NULL,
    \`jobsFound\` INT NOT NULL,
    \`jobsApplied\` INT NOT NULL,
    \`logs\` LONGTEXT NOT NULL,
    \`createdAt\` BIGINT NOT NULL,
    PRIMARY KEY (\`userId\`, \`id\`)`,

  user_autopilot_jobs: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`id\` VARCHAR(255) NOT NULL,
    \`runId\` VARCHAR(255) NOT NULL,
    \`jobId\` VARCHAR(255) NOT NULL,
    \`title\` VARCHAR(255) NOT NULL,
    \`company\` VARCHAR(255) NOT NULL,
    \`score\` INT NOT NULL,
    \`matchReasoning\` LONGTEXT NOT NULL,
    \`status\` VARCHAR(255) NOT NULL,
    \`formFields\` LONGTEXT,
    \`createdAt\` BIGINT NOT NULL,
    PRIMARY KEY (\`userId\`, \`id\`)`,

  // Answers and a cover letter an AI drafted for one saved job, for the
  // extension to fill in. id is the saved job's id.
  user_application_drafts: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`id\` VARCHAR(255) NOT NULL,
    \`jobUrl\` LONGTEXT,
    \`title\` VARCHAR(255) NOT NULL,
    \`company\` VARCHAR(255) NOT NULL,
    \`answers\` LONGTEXT NOT NULL,
    \`coverLetter\` LONGTEXT,
    \`resumeId\` VARCHAR(255),
    \`updatedAt\` BIGINT NOT NULL,
    PRIMARY KEY (\`userId\`, \`id\`)`,

  // A finished PDF of a CV, when an AI made the PDF itself. IP Hire sends and
  // uploads this file as it is. data is base64; files are capped at 3 MB.
  user_resume_files: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`resumeId\` VARCHAR(255) NOT NULL,
    \`filename\` VARCHAR(255) NOT NULL,
    \`data\` LONGTEXT NOT NULL,
    \`size\` INT NOT NULL,
    \`createdAt\` BIGINT NOT NULL,
    PRIMARY KEY (\`userId\`, \`resumeId\`)`,

  // The mailbox a person connected for sending applications. The refresh
  // token is encrypted (see src/lib/secrets.ts).
  user_mail_accounts: `
    \`userId\` VARCHAR(255) PRIMARY KEY,
    \`email\` VARCHAR(255) NOT NULL,
    \`refreshToken\` LONGTEXT NOT NULL,
    \`connectedAt\` BIGINT NOT NULL`,

  // Every application email, for the daily limit and so no employer is emailed twice.
  user_sent_emails: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`id\` VARCHAR(255) NOT NULL,
    \`toAddress\` VARCHAR(255) NOT NULL,
    \`employerKey\` VARCHAR(255) NOT NULL,
    \`company\` VARCHAR(255) NOT NULL,
    \`jobId\` VARCHAR(255),
    \`subject\` VARCHAR(255) NOT NULL,
    \`status\` VARCHAR(32) NOT NULL,
    \`gmailMessageId\` VARCHAR(255),
    \`sentAt\` BIGINT NOT NULL,
    PRIMARY KEY (\`userId\`, \`id\`)`,

  // Job forms the extension filled. "waiting" ones need the person (a
  // question with no saved answer, a captcha, an account to create).
  user_apply_queue: `
    \`userId\` VARCHAR(255) NOT NULL,
    \`id\` VARCHAR(255) NOT NULL,
    \`url\` LONGTEXT NOT NULL,
    \`title\` VARCHAR(255) NOT NULL,
    \`company\` VARCHAR(255) NOT NULL,
    \`status\` VARCHAR(32) NOT NULL,
    \`reasons\` LONGTEXT NOT NULL,
    \`createdAt\` BIGINT NOT NULL,
    PRIMARY KEY (\`userId\`, \`id\`)`,

  // Sign-in for AI clients that connect to /api/mcp. Codes and tokens are
  // stored only as SHA-256 hashes, never as the values themselves.
  oauth_clients: `
    \`clientId\` VARCHAR(255) PRIMARY KEY,
    \`name\` VARCHAR(255) NOT NULL,
    \`redirectUris\` LONGTEXT NOT NULL,
    \`createdAt\` BIGINT NOT NULL`,

  oauth_codes: `
    \`codeHash\` VARCHAR(64) PRIMARY KEY,
    \`clientId\` VARCHAR(255) NOT NULL,
    \`userId\` VARCHAR(255) NOT NULL,
    \`redirectUri\` LONGTEXT NOT NULL,
    \`codeChallenge\` VARCHAR(255) NOT NULL,
    \`expiresAt\` BIGINT NOT NULL,
    \`used\` TINYINT NOT NULL`,

  oauth_tokens: `
    \`tokenHash\` VARCHAR(64) PRIMARY KEY,
    \`kind\` VARCHAR(16) NOT NULL,
    \`clientId\` VARCHAR(255) NOT NULL,
    \`userId\` VARCHAR(255) NOT NULL,
    \`expiresAt\` BIGINT NOT NULL,
    \`revoked\` TINYINT NOT NULL,
    \`createdAt\` BIGINT NOT NULL`,
};

const createStatements = Object.entries(tables).map(
  ([name, columns]) => `CREATE TABLE IF NOT EXISTS ${name} (${columns}\n) ${options}`
);

module.exports = { tables, createStatements };
