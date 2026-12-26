import { escapeHtml } from './escapeHtml';

// The page opened by "Export PDF". `html` must already be safe HTML.
export function resumePrintPage(name: string, css: string, html: string): string {
  return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8"/>
          <title>${escapeHtml(name)}</title>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            @page { size: A4; margin: 0; }
            @media print {
              body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              .no-print { display: none !important; }
            }
            ${css}
          </style>
        </head>
        <body>
          <div class="no-print" style="background:#f0f0f0;padding:10px 16px;display:flex;justify-content:space-between;align-items:center;font-family:system-ui,sans-serif;font-size:13px;">
            <span>💡 Use <strong>Ctrl+P</strong> / <strong>⌘P</strong> and set destination to <strong>Save as PDF</strong> for best results.</span>
            <button onclick="window.print()" style="background:#1b737a;color:white;border:none;padding:8px 16px;border-radius:6px;font-weight:600;cursor:pointer;">🖨️ Print / Save PDF</button>
          </div>
          <div class="resume">${html}</div>
        </body>
      </html>
    `;
}

// The file saved by the Word download. `html` must already be safe HTML.
export function resumeWordPage(name: string, css: string, html: string): string {
  return `
      <html xmlns:o="urn:schemas-microsoft-com:office:office"
            xmlns:w="urn:schemas-microsoft-com:office:word"
            xmlns="http://www.w3.org/TR/REC-html40">
        <head>
          <meta charset="utf-8"/>
          <title>${escapeHtml(name)}</title>
          <style>${css}</style>
        </head>
        <body>
          <div class="resume">${html}</div>
        </body>
      </html>
    `;
}
