let session = null;

export function signInAs(user) {
  session = user ? { user } : null;
}

export async function getServerSession() {
  return session;
}
