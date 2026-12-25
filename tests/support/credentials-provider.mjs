// Next.js unwraps this CommonJS default export; plain Node does not.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export default require('next-auth/providers/credentials').default;
