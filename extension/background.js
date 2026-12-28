// Background script for IpHire Autofill Extension
const DEFAULT_HOST = 'http://localhost:3000';

// The addresses the IpHire app is served from. Keep in step with content.js and manifest.json.
const APP_ORIGINS = ['https://iphire.vercel.app', 'http://localhost:3000'];

function isWebUrl(value) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

// Opens a job page in a background tab and asks its content script to fill the form.
// Filling shares the saved profile with that page, so only the IpHire app may ask for it.
function handleAutoApply(url, sender, sendResponse) {
  if (!APP_ORIGINS.includes(sender.origin)) {
    sendResponse({ success: false, message: 'Auto-apply can only be started from IpHire.' });
    return;
  }
  if (!isWebUrl(url)) {
    sendResponse({ success: false, message: 'The job link is not a web address.' });
    return;
  }

  chrome.tabs.create({ url, active: false }, (tab) => {
    // Wait for the tab to finish loading
    chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
      if (info.status === 'complete' && tabId === tab.id) {
        chrome.tabs.onUpdated.removeListener(listener);
        chrome.tabs.sendMessage(tabId, { action: 'START_AUTO_APPLY' });
      }
    });
  });
  sendResponse({ success: true, message: 'Auto-apply tab launched.' });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'sync_data') {
    const host = message.host || DEFAULT_HOST;
    fetch(`${host}/api/db/sync`)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP status ${res.status}`);
        return res.json();
      })
      .then(syncData => {
        if (syncData.success) {
          chrome.storage.local.set({ iphire_data: syncData.data, sync_time: Date.now(), sync_host: host }, () => {
            sendResponse({ success: true, message: 'Data synced successfully.' });
          });
        } else {
          sendResponse({ success: false, message: syncData.message || 'Sync failed.' });
        }
      })
      .catch(err => {
        console.error('Extension sync error:', err);
        sendResponse({ success: false, message: err.message || 'Network error connecting to IpHire web.' });
      });
    return true; // Keep channel open for async response
  }

  if (message.action === 'get_stored_data') {
    chrome.storage.local.get(['iphire_data', 'sync_time', 'sync_host', 'auto_submit'], (result) => {
      sendResponse(result);
    });
    return true;
  }

  if (message.action === 'AUTO_APPLY') {
    handleAutoApply(message.url, sender, sendResponse);
  }

  // The calls below go to the IpHire app with the person's sign-in. Only the
  // extension's own content scripts (in a tab) can ask for them; web pages can't.
  if (!sender.tab) return;

  if (message.action === 'get_resume_pdf') {
    const id = /^[A-Za-z0-9_-]{1,200}$/.test(String(message.resumeId || '')) ? message.resumeId : 'latest';
    callApp(`/api/resumes/${encodeURIComponent(id)}/pdf`)
      .then(async (res) => {
        const bytes = new Uint8Array(await res.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'CV.pdf';
        sendResponse({ success: true, base64: btoa(binary), filename: name });
      })
      .catch((err) => sendResponse({ success: false, message: err.message }));
    return true;
  }

  if (message.action === 'get_draft') {
    callApp(`/api/application-drafts?url=${encodeURIComponent(String(message.url || ''))}`)
      .then((res) => res.json())
      .then((data) => sendResponse({ success: true, draft: data.draft || null }))
      .catch(() => sendResponse({ success: false, draft: null }));
    return true;
  }

  if (message.action === 'report_application') {
    const { url, title, company, jobId, status, reasons } = message;
    callApp('/api/apply-queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, title, company, jobId, status, reasons }),
    })
      .then(() => sendResponse({ success: true }))
      .catch((err) => sendResponse({ success: false, message: err.message }));
    return true;
  }
});

// A request to the IpHire app the person synced with, carrying their sign-in.
function callApp(path, init = {}) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(['sync_host'], ({ sync_host }) => {
      const host = sync_host || DEFAULT_HOST;
      fetch(`${host}${path}`, { ...init, credentials: 'include' })
        .then((res) => (res.ok ? resolve(res) : reject(new Error(`IpHire replied ${res.status}`))))
        .catch(reject);
    });
  });
}

// Listen for messages from the IpHire web application
chrome.runtime.onMessageExternal.addListener((request, sender, sendResponse) => {
  if (request.action === 'AUTO_APPLY') {
    handleAutoApply(request.url, sender, sendResponse);
  }
});
