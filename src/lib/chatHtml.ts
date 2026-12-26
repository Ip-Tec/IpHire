import { escapeHtml } from './escapeHtml';

// Turns chat markdown into the HTML shown in the chat bubbles. The text can come from
// an AI reply, a resume or a job advert, so it is escaped before any formatting is added.

// The chat panel available on every page
export function chatPanelHtml(text: string): string {
  return escapeHtml(text)
    // Code blocks (``` ... ```)
    .replace(/```([\s\S]*?)```/g, '<pre class="my-2 rounded-lg bg-muted p-3 text-[11px] overflow-x-auto font-mono"><code>$1</code></pre>')
    // Inline code
    .replace(/`([^`]+)`/g, '<code class="rounded bg-muted px-1 py-0.5 text-[11px] font-mono text-pink-500">$1</code>')
    // H3 headers
    .replace(/^### (.+)$/gm, '<h3 class="mt-3 mb-1 text-[13px] font-bold text-foreground">$1</h3>')
    // H2 headers
    .replace(/^## (.+)$/gm, '<h2 class="mt-3 mb-1 text-[14px] font-bold text-foreground">$1</h2>')
    // H1 headers
    .replace(/^# (.+)$/gm, '<h1 class="mt-3 mb-1 text-[15px] font-bold text-foreground">$1</h1>')
    // Bold
    .replace(/\*\*(.*?)\*\*/g, '<strong class="font-semibold text-foreground">$1</strong>')
    // Italic
    .replace(/\*(.*?)\*/g, '<em class="italic">$1</em>')
    // Numbered lists
    .replace(/^(\d+)\. (.+)$/gm, '<li class="ml-4 list-decimal text-[13px] text-muted-foreground my-0.5">$2</li>')
    // Bullet lists
    .replace(/^[-•] (.+)$/gm, '<li class="ml-4 list-disc text-[13px] text-muted-foreground my-0.5">$1</li>')
    // Wrap consecutive <li> items in <ul>
    .replace(/(<li[^>]*>.*<\/li>\n?)+/g, m => `<ul class="my-1 space-y-0.5">${m}</ul>`)
    // Double newlines → paragraph breaks
    .replace(/\n\n/g, '<br/><br/>')
    // Single newlines → <br>
    .replace(/\n/g, '<br/>');
}

// The full-page chat
export function chatWorkspaceHtml(text: string): string {
  // Convert markdown to readable HTML
  let html = escapeHtml(text)
    // Code blocks
    .replace(/```(\w*)\n?([\s\S]*?)```/g, (_m, _lang, code) =>
      `<pre class="my-2 rounded-lg bg-neutral-900 p-3 text-xs font-mono text-neutral-100 overflow-x-auto whitespace-pre-wrap"><code>${code.trim()}</code></pre>`)
    // Inline code
    .replace(/`([^`]+)`/g, '<code class="rounded bg-deepsea-50 dark:bg-deepsea-950/40 px-1.5 py-0.5 text-[11px] font-mono text-deepsea-700 dark:text-deepsea-300">$1</code>')
    // Headings (### > ## > #)
    .replace(/^####\s+(.+)$/gm, '<h4 class="text-sm font-bold text-foreground mt-3 mb-1">$1</h4>')
    .replace(/^###\s+(.+)$/gm, '<h3 class="text-sm font-bold text-foreground mt-3 mb-1">$1</h3>')
    .replace(/^##\s+(.+)$/gm, '<h3 class="text-base font-bold text-foreground mt-4 mb-1.5">$1</h3>')
    .replace(/^#\s+(.+)$/gm, '<h2 class="text-lg font-bold text-foreground mt-4 mb-2">$1</h2>')
    // Horizontal rules
    .replace(/^---$/gm, '<hr class="my-3 border-border/60" />')
    // Bold + italic
    .replace(/\*\*\*(.*?)\*\*\*/g, '<strong class="font-semibold"><em>$1</em></strong>')
    .replace(/\*\*(.*?)\*\*/g, '<strong class="font-semibold text-foreground">$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    // Numbered lists
    .replace(/^(\d+)\.\s+(.+)$/gm, '<li class="ml-5 list-decimal text-foreground/90 leading-relaxed">$2</li>')
    // Unordered lists (bullet + dash)
    .replace(/^[\-\*]\s+(.+)$/gm, '<li class="ml-5 list-disc text-foreground/90 leading-relaxed">$1</li>')
    // Links (web and email addresses only)
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^)\s<]+)\)/gi, '<a href="$2" target="_blank" rel="noopener" class="text-deepsea-600 dark:text-deepsea-400 underline hover:text-deepsea-700">$1</a>');

  // Wrap consecutive <li> in <ul>/<ol>
  html = html.replace(/(<li class="ml-5 list-disc[^"]*">[\s\S]*?<\/li>(?:\s*<li class="ml-5 list-disc[^"]*">[\s\S]*?<\/li>)*)/g, '<ul class="my-1.5 space-y-0.5">$1</ul>');
  html = html.replace(/(<li class="ml-5 list-decimal[^"]*">[\s\S]*?<\/li>(?:\s*<li class="ml-5 list-decimal[^"]*">[\s\S]*?<\/li>)*)/g, '<ol class="my-1.5 space-y-0.5">$1</ol>');

  // Convert remaining newlines to <br> (but not inside <pre> blocks)
  html = html.replace(/\n/g, '<br />');
  // Clean up excessive <br /> around block elements
  html = html.replace(/<br \/>(\s*<(?:h[2-4]|pre|ul|ol|hr|li))/g, '$1');
  html = html.replace(/(<\/(?:h[2-4]|pre|ul|ol|hr|li)>)\s*<br \/>/g, '$1');

  return html;
}
