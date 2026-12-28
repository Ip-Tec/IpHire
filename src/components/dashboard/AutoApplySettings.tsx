'use client';

import React, { useEffect, useState } from 'react';
import { dbManager } from '@/lib/db';
import { Mail, ListChecks, Save, Plus, Trash2, CheckCircle, AlertTriangle, Loader2 } from 'lucide-react';

// Settings for IP Hire's own submit step: the Gmail account that sends email
// applications, the daily limit, and the answers to screening questions that
// the extension and AI assistants may use. Nothing else is ever guessed.

interface SendingStatus {
  connected: boolean;
  mailbox: string | null;
  dailyCap: number;
  sentInLast24Hours: number;
  remainingToday: number;
  configured: boolean;
}

interface ScreeningAnswer {
  question: string;
  answer: string;
}

const SUGGESTED_QUESTIONS = [
  'Are you legally authorized to work in this country?',
  'Will you now or in the future require visa sponsorship?',
  'What is your notice period?',
  'What are your salary expectations?',
  'Are you willing to relocate?',
  'How many years of experience do you have?',
  'I confirm the information in this application is accurate',
];

const inputClass =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-deepsea-500/40 focus:border-deepsea-500';

export function AutoApplySettings() {
  const [status, setStatus] = useState<SendingStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cap, setCap] = useState(20);
  const [answers, setAnswers] = useState<ScreeningAnswer[]>([]);
  const [saved, setSaved] = useState<string | null>(null);

  const loadStatus = async () => {
    try {
      const res = await fetch('/api/gmail/status');
      if (res.ok) setStatus(await res.json());
    } catch {
      setStatus(null);
    }
  };

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('gmail');
    const messages: Record<string, string> = {
      connected: 'Gmail is connected. IP Hire can now send your email applications.',
      cancelled: 'Gmail was not connected.',
      error: 'Gmail could not be connected. Please try again.',
    };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the address once after Google sends the person back
    if (result && messages[result]) setNotice(messages[result]);
    dbManager.getSetting<number>('email_daily_cap', 20).then(setCap);
    dbManager.getSetting<ScreeningAnswer[]>('screening_answers', []).then((stored) => {
      const known = new Set(stored.map((a) => a.question));
      setAnswers([...stored, ...SUGGESTED_QUESTIONS.filter((q) => !known.has(q)).map((question) => ({ question, answer: '' }))]);
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- checks once; state is set after the reply
    loadStatus();
  }, []);

  const flash = (what: string) => {
    setSaved(what);
    setTimeout(() => setSaved(null), 2000);
  };

  const saveCap = async () => {
    const value = Math.min(Math.max(Math.round(cap) || 20, 1), 100);
    setCap(value);
    await dbManager.setSetting('email_daily_cap', value);
    flash('cap');
    setTimeout(loadStatus, 1500);
  };

  const saveAnswers = async () => {
    const kept = answers
      .map((a) => ({ question: a.question.trim(), answer: a.answer.trim() }))
      .filter((a) => a.question && a.answer);
    await dbManager.setSetting('screening_answers', kept);
    flash('answers');
  };

  const disconnect = async () => {
    await fetch('/api/gmail/disconnect', { method: 'POST' });
    loadStatus();
  };

  const update = (i: number, field: keyof ScreeningAnswer, value: string) =>
    setAnswers((list) => list.map((a, j) => (j === i ? { ...a, [field]: value } : a)));

  return (
    <>
      <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <Mail className="h-4 w-4 text-deepsea-500" /> Email applications
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            IP Hire sends applications from your own Gmail, with your CV attached as a PDF. It can send mail but
            cannot read your inbox, and it never emails the same employer twice.
          </p>
        </div>

        {notice && <p className="rounded-lg border border-border bg-accent/40 p-3 text-xs">{notice}</p>}

        {status === null ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : !status.configured ? (
          <p className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4 shrink-0" /> Gmail sending is not set up on this server yet (GOOGLE_CLIENT_ID).
          </p>
        ) : status.connected ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2">
              <CheckCircle className="h-4 w-4 text-emerald-600" /> Sending from <strong>{status.mailbox}</strong>.{' '}
              {status.sentInLast24Hours} sent in the last 24 hours, {status.remainingToday} left today.
            </span>
            <button onClick={disconnect} className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-accent cursor-pointer">
              Disconnect
            </button>
          </div>
        ) : (
          <a
            href="/api/gmail/connect"
            className="inline-flex items-center gap-2 rounded-xl bg-deepsea-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-deepsea-700"
          >
            <Mail className="h-4 w-4" /> Connect Gmail
          </a>
        )}

        <div className="flex items-end gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground" htmlFor="email-daily-cap">
              Most application emails per day
            </label>
            <input
              id="email-daily-cap"
              type="number"
              min={1}
              max={100}
              value={cap}
              onChange={(e) => setCap(Number(e.target.value))}
              className={`${inputClass} w-28`}
            />
          </div>
          <button onClick={saveCap} className="flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm hover:bg-accent cursor-pointer">
            <Save className="h-4 w-4" /> {saved === 'cap' ? 'Saved!' : 'Save limit'}
          </button>
        </div>
        <p className="text-xs text-muted-foreground">Gmail can flag accounts that send many similar emails, so a low limit protects your address.</p>
      </div>

      <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <ListChecks className="h-4 w-4 text-deepsea-500" /> Screening answers
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            The extension and AI assistants answer screening questions and declarations only from what you write here.
            A form that asks something not listed waits for you instead of being guessed. Leave an answer empty to not use it.
          </p>
        </div>

        <div className="space-y-3">
          {answers.map((a, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] items-start">
              <input value={a.question} onChange={(e) => update(i, 'question', e.target.value)} placeholder="Question" className={inputClass} />
              <input value={a.answer} onChange={(e) => update(i, 'answer', e.target.value)} placeholder="Your answer" className={inputClass} />
              <button
                onClick={() => setAnswers((list) => list.filter((_, j) => j !== i))}
                aria-label="Remove this question"
                className="rounded-lg border border-border p-2 hover:bg-accent cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex gap-3">
          <button
            onClick={() => setAnswers((list) => [...list, { question: '', answer: '' }])}
            className="flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm hover:bg-accent cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Add question
          </button>
          <button
            onClick={saveAnswers}
            className="flex items-center gap-2 rounded-xl bg-deepsea-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-deepsea-700 cursor-pointer"
          >
            <Save className="h-4 w-4" /> {saved === 'answers' ? 'Saved!' : 'Save answers'}
          </button>
        </div>
      </div>
    </>
  );
}
