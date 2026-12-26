import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatPanelHtml, chatWorkspaceHtml } from '@/lib/chatHtml';
import { buildPortfolioHtml } from '@/lib/portfolioHtml';
import { resumePrintPage, resumeWordPage } from '@/lib/resumeHtml';

const attack = '<img src=x onerror="window.hacked=1">';
const shown = '&lt;img src=x onerror=&quot;window.hacked=1&quot;&gt;';
const style = { theme: 'modern', primaryColor: '#006d77', backgroundColor: '#ffffff', fontFamily: 'serif' };

function assertHarmless(html) {
  assert.ok(!/<img/i.test(html), `markup from the text became a real tag: ${html}`);
  assert.ok(html.includes(shown), `the text should still be readable: ${html}`);
}

const chats = { 'chat panel': chatPanelHtml, 'chat page': chatWorkspaceHtml };
const places = {
  'plain text': attack,
  bold: `**${attack}**`,
  italic: `*${attack}*`,
  heading: `## ${attack}`,
  'bullet list': `- ${attack}`,
  'numbered list': `1. ${attack}`,
  'inline code': `\`${attack}\``,
  'code block': `\`\`\`\n${attack}\n\`\`\``,
  'unfinished code block': `\`\`\`html\n${attack}`,
};

for (const [chat, render] of Object.entries(chats)) {
  for (const [place, text] of Object.entries(places)) {
    test(`${chat}: HTML in ${place} is shown as text`, () => assertHarmless(render(text)));
  }

  test(`${chat}: symbols in ordinary text and code are shown once, as typed`, () => {
    assert.match(render('R&D, "x" < 5'), /R&amp;D, &quot;x&quot; &lt; 5/);
    assert.match(render('```\nif (a < b && c) {}\n```'), /if \(a &lt; b &amp;&amp; c\) \{\}/);
  });
}

test('chat page: a link cannot run script', () => {
  for (const url of ['javascript:alert`1`', 'JavaScript:alert`1`', ' javascript:x', 'data:text/html,x', '//x" onmouseover="hacked=1', 'https://x.test/" onmouseover="hacked=1']) {
    const html = chatWorkspaceHtml(`[open](${url})`);
    assert.ok(!/<a [^>]*(javascript:|data:|onmouseover)/i.test(html), html);
  }
});

test('chat page: web and email links still work', () => {
  assert.match(chatWorkspaceHtml('[Jobs](https://example.com/a?b=1&c=2)'), /<a href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener" class="[^"]+">Jobs<\/a>/);
  assert.match(chatWorkspaceHtml('[Mail](mailto:hr@example.com)'), /<a href="mailto:hr@example\.com"/);
});

test('chat panel: formatting looks the same as before', () => {
  assert.equal(
    chatPanelHtml('# One\n## Two\n### Three\n**bold** *it* `code`\n\n- a\n- b\n1. c\n```\nx = 1\n```'),
    '<h1 class="mt-3 mb-1 text-[15px] font-bold text-foreground">One</h1><br/>' +
      '<h2 class="mt-3 mb-1 text-[14px] font-bold text-foreground">Two</h2><br/>' +
      '<h3 class="mt-3 mb-1 text-[13px] font-bold text-foreground">Three</h3><br/>' +
      '<strong class="font-semibold text-foreground">bold</strong> <em class="italic">it</em> ' +
      '<code class="rounded bg-muted px-1 py-0.5 text-[11px] font-mono text-pink-500">code</code><br/><br/>' +
      '<ul class="my-1 space-y-0.5"><li class="ml-4 list-disc text-[13px] text-muted-foreground my-0.5">a</li><br/>' +
      '<li class="ml-4 list-disc text-[13px] text-muted-foreground my-0.5">b</li><br/>' +
      '<li class="ml-4 list-decimal text-[13px] text-muted-foreground my-0.5">c</li><br/></ul>' +
      '<pre class="my-2 rounded-lg bg-muted p-3 text-[11px] overflow-x-auto font-mono"><code><br/>x = 1<br/></code></pre>'
  );
});

test('chat page: formatting looks the same as before', () => {
  assert.equal(
    chatWorkspaceHtml('# One\n### Three\n**bold** *it* `code`\n---\n- a\n- b\n\n1. c\n```js\nx = 1\n```'),
    '<h2 class="text-lg font-bold text-foreground mt-4 mb-2">One</h2>' +
      '<h3 class="text-sm font-bold text-foreground mt-3 mb-1">Three</h3>' +
      '<strong class="font-semibold text-foreground">bold</strong> <em>it</em> ' +
      '<code class="rounded bg-deepsea-50 dark:bg-deepsea-950/40 px-1.5 py-0.5 text-[11px] font-mono text-deepsea-700 dark:text-deepsea-300">code</code>' +
      '<hr class="my-3 border-border/60" />' +
      '<ul class="my-1.5 space-y-0.5"><li class="ml-5 list-disc text-foreground/90 leading-relaxed">a</li>' +
      '<li class="ml-5 list-disc text-foreground/90 leading-relaxed">b</li></ul>' +
      '<ol class="my-1.5 space-y-0.5"><li class="ml-5 list-decimal text-foreground/90 leading-relaxed">c</li></ol>' +
      '<pre class="my-2 rounded-lg bg-neutral-900 p-3 text-xs font-mono text-neutral-100 overflow-x-auto whitespace-pre-wrap"><code>x = 1</code></pre>'
  );
});

test('portfolio: HTML in any part of the resume is shown as text', () => {
  const parts = {
    name: `# ${attack}`,
    contact: `me@example.com ${attack}`,
    summary: `## Summary\n${attack}`,
    skill: `## Skills\n- ${attack}`,
    'job title': `### ${attack} | Acme | 2024`,
    company: `### Dev | ${attack} | 2024`,
    date: `### Dev | Acme | ${attack}`,
    bullet: `### Dev | Acme | 2024\n- ${attack}`,
  };
  for (const [part, resume] of Object.entries(parts)) {
    const html = buildPortfolioHtml(resume, style);
    assert.ok(!/<img/i.test(html), `${part} became a real tag`);
    assert.ok(html.includes(shown), `${part} should still be readable`);
  }
  assert.ok(!/<\/title><script/i.test(buildPortfolioHtml('# </title><script>hacked=1</script>', style)));
});

test('portfolio: an ordinary resume still fills the page', () => {
  const html = buildPortfolioHtml('# Ada Obi\nada@example.com | Lagos\n## Summary\nBuilds things.\n## Skills\n- **Web**: React\n## Experience\n### Dev | Acme | 2024\n- Shipped it', style);
  for (const piece of ['<title>Ada Obi | Career Portfolio</title>', '<h1>Ada Obi</h1>', '<div class="contact">ada@example.com | Lagos</div>', '<p>Builds things.</p>', '<span class="skill-badge">Web React</span>', '<span>Dev | Acme</span>', '<span class="exp-date">2024</span>', '<p class="exp-desc">Shipped it</p>']) {
    assert.ok(html.includes(piece), `missing ${piece}`);
  }
});

test('resume export: a resume name cannot add markup to the page', () => {
  for (const page of [resumePrintPage, resumeWordPage]) {
    const html = page(`</title>${attack}`, '', '<p>Body</p>');
    assertHarmless(html);
    assert.ok(html.includes('<div class="resume"><p>Body</p></div>'));
  }
});
