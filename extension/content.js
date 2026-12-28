// IpHire Autofill Agent - Content Script

(function () {
  // The addresses the IpHire app is served from. Keep in step with background.js and manifest.json.
  const APP_ORIGINS = ['https://iphire.vercel.app', 'http://localhost:3000'];

  let isFloatingButtonInjected = false;
  let activeData = null;
  let statusText = null; // the panel's status area, once the panel exists
  let autoSubmitOn = false; // the person's own switch in the extension popup; off unless they turn it on

  // Run form detection on load and on DOM updates
  function init() {
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      // Check if we are on the dashboard, we can capture profile updates or auto-sync
      listenToPageEvents();
    }
    
    detectFormAndInjectButton();
    
    // Watch for dynamic DOM changes (single-page applications)
    const observer = new MutationObserver(() => {
      detectFormAndInjectButton();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // Listen for commands from the background script
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === 'START_AUTO_APPLY') {
          console.log("IpHire: Auto-apply triggered externally.");
          // Ensure data is loaded, then run
          chrome.runtime.sendMessage({ action: 'get_stored_data' }, (response) => {
            if (response && response.iphire_data) {
              activeData = response.iphire_data;
              autoSubmitOn = response.auto_submit === true;
              runAutofillProcess();
              sendResponse({ success: true, message: 'Auto-fill completed.' });
            } else {
              console.warn("IpHire: No active data found for auto-apply.");
              sendResponse({ success: false, message: 'No active data.' });
            }
          });
          return true;
        }
      });
    }

    // Listen for messages from the web app (dashboard)
    window.addEventListener('message', (event) => {
      // This script runs on every site, so only listen to the IpHire app's own pages.
      // background.js checks the sender again.
      if (event.source !== window || !APP_ORIGINS.includes(event.origin)) return;
      if (!event.data || event.data.source !== 'iphire-web') {
        return;
      }
      
      if (event.data.action === 'TRIGGER_AUTO_APPLY' && event.data.url) {
        console.log("IpHire Content Script: Relaying AUTO_APPLY to background for", event.data.url);
        if (typeof chrome !== 'undefined' && chrome.runtime) {
           chrome.runtime.sendMessage({ action: 'AUTO_APPLY', url: event.data.url });
        }
      }
    });
  }

  function listenToPageEvents() {
    // If the local dashboard updates the profile, we can trigger an auto-sync for the extension
    window.addEventListener('profile_updated', () => {
      chrome.runtime.sendMessage({ action: 'sync_data', host: window.location.origin });
    });
  }

  function detectFormAndInjectButton() {
    if (isFloatingButtonInjected) return;

    // Scan for typical job application elements
    const inputs = document.querySelectorAll('input, textarea, select');
    if (inputs.length < 3) return; // Only show if there's a real form

    injectFloatingButton();
  }

  function injectFloatingButton() {
    isFloatingButtonInjected = true;

    // Create container
    const container = document.createElement('div');
    container.id = 'iphire-extension-trigger-root';
    container.style.position = 'fixed';
    container.style.bottom = '24px';
    container.style.right = '24px';
    container.style.zIndex = '999999';
    container.style.fontFamily = 'system-ui, -apple-system, sans-serif';

    // Inject styles
    const style = document.createElement('style');
    style.innerHTML = `
      .iphire-btn {
        background: linear-gradient(135deg, #005f73 0%, #006d77 100%);
        color: white;
        border: none;
        border-radius: 50px;
        padding: 10px 20px;
        font-weight: 600;
        font-size: 13px;
        box-shadow: 0 4px 14px rgba(0, 109, 119, 0.4);
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 8px;
        transition: all 0.2s ease-in-out;
      }
      .iphire-btn:hover {
        transform: translateY(-2px);
        box-shadow: 0 6px 20px rgba(0, 109, 119, 0.6);
      }
      .iphire-btn:active {
        transform: translateY(0);
      }
      .iphire-logo-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #83c5be;
        animation: iphire-pulse 2s infinite;
      }
      @keyframes iphire-pulse {
        0% { transform: scale(0.9); opacity: 0.6; }
        50% { transform: scale(1.15); opacity: 1; }
        100% { transform: scale(0.9); opacity: 0.6; }
      }
      .iphire-panel {
        background: #ffffff;
        border: 1px solid #e5e7eb;
        border-radius: 16px;
        box-shadow: 0 10px 25px -5px rgba(0,0,0,0.1), 0 8px 10px -6px rgba(0,0,0,0.1);
        width: 280px;
        padding: 16px;
        margin-bottom: 12px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        animation: iphire-slide-in 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      }
      @keyframes iphire-slide-in {
        from { transform: translateY(10px); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
      }
      .iphire-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        border-bottom: 1px solid #f3f4f6;
        padding-bottom: 8px;
      }
      .iphire-title {
        font-weight: 700;
        font-size: 13px;
        color: #111827;
      }
      .iphire-close-btn {
        background: none;
        border: none;
        color: #9ca3af;
        cursor: pointer;
        font-size: 14px;
        padding: 2px 6px;
      }
      .iphire-close-btn:hover {
        color: #374151;
      }
      .iphire-fill-btn {
        background: #006d77;
        color: white;
        border: none;
        border-radius: 8px;
        padding: 8px 12px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        text-align: center;
        transition: background 0.15s ease;
      }
      .iphire-fill-btn:hover {
        background: #005f73;
      }
      .iphire-status {
        font-size: 11px;
        color: #6b7280;
        line-height: 1.4;
      }
    `;

    // Floating Button element
    const btn = document.createElement('button');
    btn.className = 'iphire-btn';
    btn.innerHTML = `<span class="iphire-logo-dot"></span> Fill Application`;

    // Hidden Panel element
    const panel = document.createElement('div');
    panel.className = 'iphire-panel';
    panel.style.display = 'none';

    panel.innerHTML = `
      <div class="iphire-header">
        <span class="iphire-title">✨ IpHire Autofill Agent</span>
        <button class="iphire-close-btn">&times;</button>
      </div>
      <div class="iphire-status" id="iphire-status-text">
        Ready to optimize fields. Make sure to sync your profile inside IpHire App first.
      </div>
      <button class="iphire-fill-btn" id="iphire-autofill-action">Apply Autofill Now</button>
    `;

    // A closed shadow root keeps the page's own scripts away from the buttons and the panel.
    const root = container.attachShadow({ mode: 'closed' });
    root.appendChild(style);
    root.appendChild(panel);
    root.appendChild(btn);
    document.body.appendChild(container);

    statusText = panel.querySelector('#iphire-status-text');

    // Wire events. Only a real click by the user counts, not one made by a script.
    btn.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      if (panel.style.display === 'none') {
        panel.style.display = 'flex';
        checkExtensionData();
      } else {
        panel.style.display = 'none';
      }
    });

    panel.querySelector('.iphire-close-btn').addEventListener('click', () => {
      panel.style.display = 'none';
    });

    panel.querySelector('#iphire-autofill-action').addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      runAutofillProcess();
    });
  }

  function checkExtensionData() {
    if (!statusText) return;

    statusText.innerText = 'Retrieving profile metrics…';

    chrome.runtime.sendMessage({ action: 'get_stored_data' }, (response) => {
      if (response && response.iphire_data) {
        activeData = response.iphire_data;
        autoSubmitOn = response.auto_submit === true;
        const profile = activeData.settings?.user_profile || {};
        const resumes = activeData.resumes || [];
        const primaryResume = resumes[0] ? resumes[0].name : 'No resumes synced';
        
        // These values come from user data (a resume name can be an uploaded file's name),
        // so they are added as text and never parsed as HTML.
        const line = (label, value) => {
          const strong = document.createElement('strong');
          strong.textContent = label;
          return [strong, ` ${value}`];
        };
        statusText.replaceChildren(
          ...line('Profile:', profile.name || 'Anonymous User'),
          document.createElement('br'),
          ...line('Active CV:', primaryResume),
          document.createElement('br'),
          ...line('Cloud Sync:', new Date(response.sync_time).toLocaleDateString())
        );
      } else {
        statusText.innerHTML = `
          <span style="color:#b45309;">⚠️ No profile data found.</span><br/>
          Open the <a href="http://localhost:3000/dashboard" target="_blank" style="color:#006d77;font-weight:600;">IpHire Dashboard</a>, configure settings, and run a cloud sync.
        `;
      }
    });
  }

  function runAutofillProcess() {
    if (!activeData) {
      alert('Please sync your IpHire profile data first.');
      return;
    }

    const profile = activeData.settings?.user_profile || {};
    const resumes = activeData.resumes || [];
    const masterResume = resumes[0] || null;

    // Compile match map
    const fieldsMap = {
      name: profile.name || '',
      fullname: profile.name || '',
      firstname: (profile.name || '').split(' ')[0] || '',
      lastname: (profile.name || '').split(' ').slice(1).join(' ') || '',
      email: profile.email || '',
      phone: profile.phone || '',
      telephone: profile.phone || '',
      tel: profile.phone || '',
      mobile: profile.phone || '',
      contact: profile.phone || '',
      linkedin: profile.linkedin || '',
      github: profile.github || '',
      portfolio: profile.portfolio || '',
      website: profile.portfolio || '',
      location: profile.location || '',
      city: (profile.location || '').split(',')[0] || '',
      state: (profile.location || '').split(',')[1]?.trim() || '',
      experience: profile.experience || '',
      education: profile.education || '',
      salary: profile.salaryExpectations || '',
      languages: (profile.languages || []).join(', '),
    };

    let filledCount = 0;

    // Scan input, textarea, and select fields
    const inputs = document.querySelectorAll('input, textarea, select');
    inputs.forEach((input) => {
      // Skip hidden inputs
      if (input.type === 'hidden' || input.style.display === 'none' || input.style.visibility === 'hidden') return;

      const label = findLabelText(input).toLowerCase();
      const placeholder = (input.getAttribute('placeholder') || '').toLowerCase();
      const name = (input.getAttribute('name') || '').toLowerCase();
      const id = (input.id || '').toLowerCase();

      // Determine matching keys
      let matchedKey = null;
      for (const key of Object.keys(fieldsMap)) {
        if (
          label.includes(key) ||
          placeholder.includes(key) ||
          name.includes(key) ||
          id.includes(key)
        ) {
          matchedKey = key;
          break;
        }
      }

      if (matchedKey) {
        const val = fieldsMap[matchedKey];
        if (input.tagName === 'SELECT') {
          // Select dropdown value matching
          const options = input.options;
          for (let i = 0; i < options.length; i++) {
            if (options[i].text.toLowerCase().includes(val.toLowerCase()) || options[i].value.toLowerCase().includes(val.toLowerCase())) {
              input.selectedIndex = i;
              input.dispatchEvent(new Event('change', { bubbles: true }));
              filledCount++;
              break;
            }
          }
        } else if (input.type === 'checkbox' || input.type === 'radio') {
          // Skip or default to yes
        } else if (input.type === 'file') {
          // CV uploads are handled after this loop, with a PDF from IpHire
        } else {
          // standard text, email, tel, etc.
          input.value = val;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          filledCount++;
        }
      }
    });

    if (statusText) {
      statusText.innerHTML = `<span style="color:#0f766e;font-weight:bold;">🚀 Completed! Filled ${filledCount} fields automatically.</span>`;
    }

    finishApplication(inputs, filledCount, masterResume).catch((err) => console.warn('IpHire: could not finish the application.', err));
  }

  // ---- After the profile fields: saved answers, the CV, and the submit step ----

  const normalize = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const YES = /^(yes|y|true|i agree|agree|i confirm|confirm|accept|i accept)$/i;

  // A saved answer fits a form question when one contains the other, or most of the question's words appear.
  function answerFor(questionText, book) {
    const q = normalize(questionText);
    if (!q) return null;
    for (const entry of book) {
      const saved = normalize(entry.question);
      if (!saved) continue;
      if (q.includes(saved) || (saved.includes(q) && q.length >= 12)) return entry.answer;
      const words = saved.split(' ').filter((w) => w.length > 3);
      if (words.length >= 2 && words.filter((w) => q.includes(w)).length / words.length >= 0.75) return entry.answer;
    }
    return null;
  }

  function isRequired(input, labelText) {
    return input.required === true ||
      (typeof input.getAttribute === 'function' && input.getAttribute('aria-required') === 'true') ||
      /\*\s*$/.test(String(labelText || '').trim());
  }

  function hasValue(input) {
    if (input.type === 'checkbox') return input.checked === true;
    if (input.type === 'radio') {
      const group = input.name ? document.querySelectorAll(`input[type="radio"][name="${CSS.escape(input.name)}"]`) : [input];
      return Array.from(group).some((r) => r.checked);
    }
    if (input.type === 'file') return Boolean(input.files && input.files.length);
    return String(input.value || '').trim() !== '';
  }

  function setValue(input, value) {
    const proto = input.tagName === 'TEXTAREA' ? globalThis.HTMLTextAreaElement?.prototype : globalThis.HTMLInputElement?.prototype;
    const setter = proto && Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // The text of a radio group's question: its fieldset legend, or the text around the group.
  function groupQuestion(radio) {
    const legend = typeof radio.closest === 'function' ? radio.closest('fieldset')?.querySelector('legend')?.textContent : '';
    return legend || radio.parentElement?.parentElement?.textContent || findLabelText(radio);
  }

  function fillFromAnswers(input, book, coverLetter) {
    const label = findLabelText(input);
    if (input.type === 'radio') {
      const answer = answerFor(groupQuestion(input), book);
      if (answer && normalize(findLabelText(input) || input.value) === normalize(answer) && !input.checked) {
        input.click();
        return true;
      }
      return false;
    }
    if (input.type === 'checkbox') {
      const answer = answerFor(label, book);
      if (answer && YES.test(answer.trim()) && !input.checked) {
        input.click();
        return true;
      }
      return false;
    }
    if (hasValue(input)) return false;
    if (input.tagName === 'TEXTAREA' && coverLetter && normalize(label).includes('cover letter')) {
      setValue(input, coverLetter);
      return true;
    }
    const answer = answerFor(label || input.getAttribute?.('placeholder') || input.getAttribute?.('name'), book);
    if (!answer) return false;
    if (input.tagName === 'SELECT') {
      const wanted = normalize(answer);
      const option = Array.from(input.options || []).find((o) => {
        const t = normalize(o.text);
        return t && (t === wanted || t.includes(wanted) || (wanted.includes(t) && t.length > 1));
      });
      if (!option) return false;
      input.value = option.value;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    setValue(input, answer);
    return true;
  }

  function ask(action, payload) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ action, ...payload }, (reply) => resolve(reply || null));
      } catch {
        resolve(null);
      }
    });
  }

  async function uploadResumePdf(input, resumeId) {
    const reply = await ask('get_resume_pdf', { resumeId: resumeId || 'latest' });
    if (!reply || !reply.success || !reply.base64) return false;
    const bytes = Uint8Array.from(atob(reply.base64), (c) => c.charCodeAt(0));
    const file = new File([bytes], reply.filename || 'CV.pdf', { type: 'application/pdf' });
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    input.files = dataTransfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  // Things IpHire never does for the person: solve a captcha, or create an account.
  function blockers(inputs) {
    const found = [];
    const captcha = ['.g-recaptcha', '.h-captcha', '.cf-turnstile', 'iframe[src*="recaptcha"]', 'iframe[src*="hcaptcha"]', 'iframe[src*="challenges.cloudflare.com"]']
      .some((selector) => {
        try {
          return Boolean(document.querySelector(selector));
        } catch {
          return false;
        }
      });
    if (captcha) found.push('The form has a captcha.');
    if (inputs.some((i) => i.type === 'password')) found.push('The site asks for a password (an account to sign in to or create).');
    return found;
  }

  function submitButton(inputs) {
    const form = inputs.map((i) => (typeof i.closest === 'function' ? i.closest('form') : null)).find(Boolean);
    const scope = form || document;
    const explicit = scope.querySelector('button[type="submit"], input[type="submit"]');
    if (explicit) return explicit;
    return Array.from(scope.querySelectorAll('button')).find((b) => /\b(submit|apply|send application)\b/i.test(b.textContent || '')) || null;
  }

  async function finishApplication(inputList, filledCount, masterResume) {
    const inputs = Array.from(inputList || []).filter((i) => i.type !== 'hidden');
    const draftReply = await ask('get_draft', { url: window.location.href });
    const draft = draftReply && draftReply.draft ? draftReply.draft : null;
    const saved = Array.isArray(activeData?.settings?.screening_answers) ? activeData.settings.screening_answers : [];
    const book = [
      ...Object.entries(draft?.answers || {}).map(([question, answer]) => ({ question, answer })),
      ...saved.filter((a) => a && a.question && a.answer),
    ];

    let extra = 0;
    for (const input of inputs) {
      if (input.type === 'file') {
        const label = normalize(`${findLabelText(input)} ${input.getAttribute?.('name') || ''} ${input.id || ''}`);
        if (/\b(resume|cv|curriculum)\b/.test(label) && !hasValue(input)) {
          if (await uploadResumePdf(input, draft?.resumeId || masterResume?.id)) extra++;
        }
        continue;
      }
      if (book.length || draft?.coverLetter) {
        if (fillFromAnswers(input, book, draft?.coverLetter)) extra++;
      }
    }

    if (extra > 0 && statusText) {
      statusText.innerHTML = `<span style="color:#0f766e;font-weight:bold;">🚀 Completed! Filled ${filledCount + extra} fields automatically.</span>`;
    }
    if (!autoSubmitOn) return;

    // Auto-submit is on. Submit only when every required question has an answer
    // the person saved, and nothing on the page is theirs alone to do.
    const reasons = blockers(inputs);
    const seenGroups = new Set();
    for (const input of inputs) {
      if (input.type === 'radio' && input.name) {
        if (seenGroups.has(input.name)) continue;
        seenGroups.add(input.name);
      }
      const label = input.type === 'radio' ? groupQuestion(input) : findLabelText(input);
      if (isRequired(input, label) && !hasValue(input)) {
        reasons.push(`No saved answer for: ${(label || input.getAttribute?.('name') || 'a required field').trim().slice(0, 120)}`);
      }
    }
    const button = submitButton(inputs);
    if (!button) reasons.push('IpHire could not find the submit button.');

    const report = {
      url: window.location.href,
      title: draft?.title || document.title || 'Job application',
      company: draft?.company || window.location.hostname,
      jobId: draft?.jobId,
    };

    if (reasons.length) {
      await ask('report_application', { ...report, status: 'waiting', reasons: Array.from(new Set(reasons)) });
      if (statusText) {
        statusText.textContent = `Filled, not submitted. Waiting for you: ${reasons[0]}`;
      }
      return;
    }

    button.click();
    await ask('report_application', { ...report, status: 'submitted', reasons: [] });
    if (statusText) statusText.textContent = 'Filled and submitted. Check the page for the confirmation.';
  }

  function findLabelText(el) {
    // 1. Check direct label parent
    if (el.parentElement && el.parentElement.tagName === 'LABEL') {
      return el.parentElement.textContent || '';
    }

    // 2. Check referencing labels via id
    if (el.id) {
      const label = document.querySelector(`label[for="${el.id}"]`);
      if (label) return label.textContent || '';
    }

    // 3. Check preceding elements or labels
    let prev = el.previousElementSibling;
    if (prev && (prev.tagName === 'LABEL' || prev.classList.contains('label'))) {
      return prev.textContent || '';
    }

    // 4. Fallback search up the tree for sibling titles
    let parent = el.parentElement;
    for (let depth = 0; depth < 3; depth++) {
      if (!parent) break;
      const text = parent.querySelector('span, label, p')?.textContent;
      if (text) return text;
      parent = parent.parentElement;
    }

    return '';
  }

  // Load extension script
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
