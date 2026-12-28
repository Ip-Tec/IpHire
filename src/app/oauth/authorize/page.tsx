import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { checkAuthorizeRequest } from '@/lib/oauth';

// Where an AI client sends the person to connect it to their IP Hire account.
export const dynamic = 'force-dynamic';

type Search = Record<string, string | string[] | undefined>;

const FIELDS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope'];

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await searchParams;
  const values = new URLSearchParams();
  for (const field of FIELDS) {
    const value = raw[field];
    if (typeof value === 'string') values.set(field, value);
  }

  const session = await getServerSession(authOptions);
  if (!(session?.user as { id?: string } | undefined)?.id) {
    redirect(`/login?callbackUrl=${encodeURIComponent(`/oauth/authorize?${values.toString()}`)}`);
  }

  const checked = await checkAuthorizeRequest(values);
  const shell = 'min-h-screen bg-[#0f1117] flex items-center justify-center p-4';
  const card = 'max-w-md w-full space-y-6 bg-[#161925] p-8 rounded-2xl border border-[#2a2e3d] shadow-2xl';

  if (!checked.request) {
    return (
      <div className={shell}>
        <div className={card}>
          <h1 className="text-2xl font-bold text-white">This connection can&apos;t continue</h1>
          <p className="text-sm text-[#94a3b8]">{checked.error}</p>
        </div>
      </div>
    );
  }

  const { client, redirectUri } = checked.request;
  const returnHost = new URL(redirectUri).host;

  return (
    <div className={shell}>
      <div className={card}>
        <h1 className="text-2xl font-bold text-white">Connect an AI assistant to IP Hire?</h1>
        <p className="text-sm text-[#94a3b8]">
          <span className="text-white font-semibold">{client.name}</span> wants to use your IP Hire account as{' '}
          <span className="text-white">{session?.user?.email}</span>. It will return to{' '}
          <span className="text-white font-mono">{returnHost}</span>.
        </p>
        <ul className="text-sm text-[#cbd5e1] list-disc pl-5 space-y-1">
          <li>Read your profile, CVs, saved jobs, matches, applications and saved screening answers</li>
          <li>Search jobs, save jobs and CVs, and draft application answers</li>
          <li>
            Send application emails from the Gmail account you connected in IP Hire, within your daily limit
          </li>
        </ul>
        <p className="text-xs text-[#64748b]">Only allow this if you started the connection yourself.</p>
        <form method="POST" action="/api/oauth/authorize" className="flex gap-3">
          {FIELDS.map((field) => (
            <input key={field} type="hidden" name={field} value={values.get(field) || ''} />
          ))}
          <button
            type="submit"
            name="decision"
            value="deny"
            className="flex-1 py-2.5 rounded-lg border border-[#2a2e3d] text-[#cbd5e1] hover:bg-[#1f2333]"
          >
            Deny
          </button>
          <button
            type="submit"
            name="decision"
            value="allow"
            className="flex-1 py-2.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-500"
          >
            Allow
          </button>
        </form>
      </div>
    </div>
  );
}
