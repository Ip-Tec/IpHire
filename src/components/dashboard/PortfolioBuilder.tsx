'use client';

import React, { useState, useEffect } from 'react';
import { buildPortfolioHtml, PortfolioTheme } from '@/lib/portfolioHtml';
import { dbManager, Resume } from '@/lib/db';
import { Globe, Palette, Download, ExternalLink, RefreshCw, Layers, FileText, CheckCircle, Code } from 'lucide-react';

interface ThemeConfig {
  primary: string;
  background: string;
  font: string;
}

export const PortfolioBuilder: React.FC = () => {
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [selectedResumeId, setSelectedResumeId] = useState('');
  const [activeResume, setActiveResume] = useState<Resume | null>(null);

  // Customizer
  const [theme, setTheme] = useState<PortfolioTheme>('modern');
  const [primaryColor, setPrimaryColor] = useState('#006d77');
  const [backgroundColor, setBackgroundColor] = useState('#fafbfc');
  const [fontFamily, setFontFamily] = useState('system-ui, sans-serif');

  // Preview code
  const [htmlCode, setHtmlCode] = useState('');
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    async function init() {
      const list = await dbManager.getResumes();
      setResumes(list);
      if (list.length > 0) {
        setSelectedResumeId(list[0].id);
        setActiveResume(list[0]);
      }
    }
    init();
  }, []);

  const handleResumeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value;
    setSelectedResumeId(id);
    const found = resumes.find(r => r.id === id) || null;
    setActiveResume(found);
  };

  const handleThemePresets = (t: PortfolioTheme) => {
    setTheme(t);
    if (t === 'modern') {
      setPrimaryColor('#006d77');
      setBackgroundColor('#fafbfc');
      setFontFamily('system-ui, -apple-system, sans-serif');
    } else if (t === 'creative') {
      setPrimaryColor('#228f96');
      setBackgroundColor('#0f172a'); // Dark slate slate
      setFontFamily('"Fira Code", monospace');
    } else {
      setPrimaryColor('#1c1c1c');
      setBackgroundColor('#ffffff');
      setFontFamily('Georgia, serif');
    }
  };

  // Compile full index.html code template using user resume details
  const generatePortfolioHtml = () => {
    if (!activeResume) return;

    const compiledCode = buildPortfolioHtml(activeResume.content, { theme, primaryColor, backgroundColor, fontFamily });

    setHtmlCode(compiledCode);
  };

  useEffect(() => {
    if (activeResume) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- rebuilds the page when its settings change
      generatePortfolioHtml();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeResume, theme, primaryColor, backgroundColor, fontFamily]);

  const handleDownload = () => {
    if (!htmlCode) return;
    const blob = new Blob([htmlCode], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'index.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePrintPdf = () => {
    if (!htmlCode) return;
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.write(
      htmlCode.replace(
        '<body>',
        '<body><div class="no-print" style="background:#f0f0f0;padding:10px 16px;display:flex;justify-content:space-between;align-items:center;font-family:system-ui,sans-serif;font-size:13px;color:#333;border-bottom:1px solid #ddd;"><span style="font-weight:500;">💡 Use <strong>Ctrl+P</strong> or <strong>⌘P</strong> and set destination to <strong>Save as PDF</strong>.</span><button onclick="window.print()" style="background:#006d77;color:white;border:none;padding:8px 16px;border-radius:6px;font-weight:600;cursor:pointer;">🖨️ Save PDF</button></div><style>@media print{.no-print{display:none !important;}}</style>'
      )
    );
    win.document.close();
  };

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div>
        <h2 className="flex items-center gap-2 text-xl font-bold text-foreground">
          <Globe className="h-5 w-5 text-deepsea-600 dark:text-deepsea-400" />
          Personal Career Website Builder
        </h2>
        <p className="text-sm text-muted-foreground">
          Generate a single-file responsive website from your active resume. Customize elements, view live drafts, and export html code.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">

        {/* Left Config Panel */}
        <div className="lg:col-span-2 space-y-4">
          
          {/* Active resume select */}
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-3">
            <label className="block text-sm font-semibold text-foreground flex items-center gap-1.5"><FileText className="h-4 w-4" /> 1. Select CV Database Source</label>
            <select
              value={selectedResumeId}
              onChange={handleResumeChange}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-deepsea-500"
            >
              {resumes.map(r => (
                <option key={r.id} value={r.id}>{r.name} (v{r.version})</option>
              ))}
            </select>
          </div>

          {/* Theme Presets */}
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-3.5">
            <p className="text-sm font-semibold text-foreground flex items-center gap-1.5"><Palette className="h-4.5 w-4.5" /> 2. Pick Web Design Theme</p>
            <div className="grid grid-cols-3 gap-2">
              {(['modern', 'creative', 'minimal'] as PortfolioTheme[]).map(t => (
                <button
                  key={t}
                  onClick={() => handleThemePresets(t)}
                  className={`rounded-lg border py-2 text-xs font-semibold capitalize transition-all cursor-pointer ${
                    theme === t 
                      ? 'bg-deepsea-600 border-deepsea-600 text-white shadow-sm' 
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {/* Custom Palette adjustments */}
            <div className="border-t border-border pt-3 space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-muted-foreground">Primary Accent Color</span>
                <input
                  type="color"
                  value={primaryColor}
                  onChange={e => setPrimaryColor(e.target.value)}
                  className="w-8 h-6 cursor-pointer border rounded"
                />
              </div>

              <div className="flex justify-between items-center">
                <span className="font-semibold text-muted-foreground">Canvas Background</span>
                <input
                  type="color"
                  value={backgroundColor}
                  onChange={e => setBackgroundColor(e.target.value)}
                  className="w-8 h-6 cursor-pointer border rounded"
                />
              </div>

              <div>
                <label className="block mb-1 font-semibold text-muted-foreground">Font Family</label>
                <select
                  value={fontFamily}
                  onChange={e => setFontFamily(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-foreground focus:outline-none"
                >
                  <option value="system-ui, sans-serif">Modern Sans-Serif</option>
                  <option value="Georgia, serif">Classic Serif (Georgia)</option>
                  <option value='"Fira Code", monospace'>Developer Monospace</option>
                </select>
              </div>
            </div>
          </div>

          {/* Info Card explaining differences & PDF option */}
          <div className="rounded-xl border border-deepsea-500/20 bg-deepsea-500/5 p-4 text-[11px] leading-relaxed text-muted-foreground space-y-1 shadow-sm">
            <p className="font-bold text-foreground flex items-center gap-1">ℹ️ Web Portfolio vs PDF CV</p>
            <p>
              This builder compiles a single-file responsive website (`index.html`) to host online.
              To get a standard PDF Resume, go to the <strong>Resume Studio</strong> tab instead, or export this website layout as PDF below.
            </p>
          </div>

          {/* Download Action */}
          <div className="space-y-2">
            <button
              onClick={handleDownload}
              disabled={!htmlCode}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-deepsea-600 py-2 text-xs font-semibold text-white hover:bg-deepsea-700 active:scale-95 transition-all disabled:opacity-60 cursor-pointer shadow-sm"
            >
              <Download className="h-4 w-4" /> Download index.html Code
            </button>

            <button
              onClick={handlePrintPdf}
              disabled={!htmlCode}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700 active:scale-95 transition-all disabled:opacity-60 cursor-pointer shadow-sm"
            >
              <FileText className="h-4 w-4" /> Print / Save PDF Portfolio
            </button>
          </div>
        </div>

        {/* Right Iframe Live Sandbox Preview */}
        <div className="lg:col-span-3">
          <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden flex flex-col min-h-[480px]">
            <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-2.5">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1">
                <Globe className="h-3.5 w-3.5 text-deepsea-600" /> Live Render Preview
              </span>
              <span className="text-[10px] text-muted-foreground flex items-center gap-0.5"><CheckCircle className="h-3 w-3 text-emerald-500" /> Sandboxed</span>
            </div>

            {/* Sandbox Iframe */}
            {htmlCode ? (
              <iframe
                srcDoc={htmlCode}
                title="Live Portfolio Website Preview"
                sandbox="allow-scripts"
                className="w-full flex-grow min-h-[420px] bg-white border-none"
              />
            ) : (
              <div className="flex flex-col items-center justify-center py-28 text-center text-muted-foreground space-y-2.5 flex-grow">
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-dashed border-border">
                  <Globe className="h-5 w-5 text-border" />
                </div>
                <p className="text-sm font-semibold text-foreground">Waiting for Resume Data</p>
                <p className="text-xs max-w-xs mt-0.5 leading-relaxed">Select a resume file from the list, customize design variables, and click generate to render preview sheets.</p>
              </div>
            )}
          </div>
        </div>

      </div>

    </div>
  );
};
