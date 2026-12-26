import { escapeHtml } from './escapeHtml';

export type PortfolioTheme = 'modern' | 'creative' | 'minimal';

export interface PortfolioStyle {
  theme: PortfolioTheme;
  primaryColor: string;
  backgroundColor: string;
  fontFamily: string;
}

// Builds the single-file portfolio website from a resume's markdown
export function buildPortfolioHtml(resumeText: string, { theme, primaryColor, backgroundColor, fontFamily }: PortfolioStyle): string {
  // Parse simple headers & lists from resume markdown
  const lines = resumeText.split('\n');
  let name = 'Alex Rivera';
  let contactInfo = 'alex.rivera@example.com | San Francisco, CA';
  let summary = 'Software Engineer specializing in front-end development.';
  const experience: { title: string; company: string; date: string; bullet: string }[] = [];
  const skills: string[] = [];

  try {
    const nameLine = lines.find(l => l.trim().startsWith('# '));
    if (nameLine) name = nameLine.replace('# ', '').trim();

    const contactLine = lines.find(l => l.includes('@') || l.includes('|'));
    if (contactLine) contactInfo = contactLine.trim();

    const summaryIdx = lines.findIndex(l => l.toLowerCase().includes('summary'));
    if (summaryIdx !== -1) {
      const temp: string[] = [];
      for (let i = summaryIdx + 1; i < lines.length; i++) {
        const l = lines[i].trim();
        if (l.startsWith('## ')) break;
        if (l) temp.push(l);
      }
      if (temp.length > 0) summary = temp.join(' ');
    }

    // Parse experiences (### Title | Company | Dates)
    lines.forEach((line, idx) => {
      const t = line.trim();
      if (t.startsWith('### ')) {
        const parts = t.slice(4).split(' | ');
        const title = parts[0] || 'Role';
        const company = parts[1] || '';
        const date = parts[2] || '';
        
        // Get next bullet
        let bullet = '';
        for (let i = idx + 1; i < lines.length; i++) {
          const nextL = lines[i].trim();
          if (nextL.startsWith('###') || nextL.startsWith('##')) break;
          if (nextL.startsWith('- ') || nextL.startsWith('* ')) {
            bullet = nextL.slice(2);
            break;
          }
        }
        experience.push({ title, company, date, bullet });
      }
    });

    // Parse skills
    const skillIdx = lines.findIndex(l => l.toLowerCase().includes('skills'));
    if (skillIdx !== -1) {
      for (let i = skillIdx + 1; i < lines.length; i++) {
        const l = lines[i].trim();
        if (l.startsWith('## ')) break;
        if (l.startsWith('- ') || l.startsWith('* ')) {
          skills.push(l.slice(2).replace(/\*\*/g, '').replace(/:/g, ''));
        }
      }
    } else {
      skills.push('TypeScript', 'React', 'Tailwind CSS', 'Next.js', 'SQL');
    }

  } catch (e) {
    console.error("Failed to parse portfolio HTML compilation components", e);
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(name)} | Career Portfolio</title>
  <style>
    :root {
      --primary: ${primaryColor};
      --bg: ${backgroundColor};
      --text: ${theme === 'creative' ? '#f8fafc' : '#334155'};
      --headings: ${theme === 'creative' ? '#ffffff' : '#0f172a'};
      --border: ${theme === 'creative' ? '#1e293b' : '#e2e8f0'};
      --card-bg: ${theme === 'creative' ? '#1e293b/40' : '#ffffff'};
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: var(--bg);
      color: var(--text);
      font-family: ${fontFamily};
      line-height: 1.6;
      padding: 40px 20px;
    }
    .container { max-width: 800px; margin: 0 auto; }
    header { border-bottom: 2px solid var(--border); padding-bottom: 24px; margin-bottom: 32px; }
    h1 { font-size: 2.5rem; color: var(--headings); font-weight: 800; letter-spacing: -0.5px; }
    .contact { font-size: 0.9rem; color: var(--primary); font-weight: 500; margin-top: 8px; }
    h2 { font-size: 1.25rem; font-weight: 700; color: var(--headings); margin: 32px 0 16px; border-left: 4px solid var(--primary); padding-left: 12px; text-transform: uppercase; letter-spacing: 0.5px; }
    p { margin-bottom: 12px; }
    .skills-grid { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    .skill-badge { background-color: var(--primary); color: white; padding: 6px 12px; border-radius: 99px; font-size: 0.75rem; font-weight: 600; text-decoration: none; }
    .exp-item { border-bottom: 1px solid var(--border); padding: 16px 0; }
    .exp-item:last-child { border-bottom: none; }
    .exp-header { display: flex; justify-content: space-between; align-items: center; font-weight: 700; color: var(--headings); }
    .exp-date { font-size: 0.8rem; color: var(--primary); font-weight: 600; }
    .exp-desc { font-size: 0.875rem; margin-top: 6px; }
    footer { text-align: center; font-size: 0.75rem; margin-top: 64px; border-t: 1px solid var(--border); padding-top: 24px; color: var(--primary); font-weight: 600; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>${escapeHtml(name)}</h1>
      <div class="contact">${escapeHtml(contactInfo)}</div>
    </header>

    <section>
      <h2>About Me</h2>
      <p>${escapeHtml(summary)}</p>
    </section>

    <section>
      <h2>Skills & Expertise</h2>
      <div class="skills-grid">
        ${skills.map(s => `<span class="skill-badge">${escapeHtml(s)}</span>`).join('\n        ')}
      </div>
    </section>

    <section>
      <h2>Professional Experience</h2>
      <div class="exp-list">
        ${experience.map(exp => `
        <div class="exp-item">
          <div class="exp-header">
            <span>${escapeHtml(exp.title)} | ${escapeHtml(exp.company)}</span>
            <span class="exp-date">${escapeHtml(exp.date)}</span>
          </div>
          <p class="exp-desc">${escapeHtml(exp.bullet)}</p>
        </div>`).join('')}
      </div>
    </section>

    <footer>
      Generated via IpHire AI Career OS.
    </footer>
  </div>
</body>
</html>`;
}
