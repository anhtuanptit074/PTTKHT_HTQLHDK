import process from 'node:process';
import { URL } from 'node:url';

const origin = process.env.HTQLHDK_API_ORIGIN;
if (!origin) throw new Error('Set HTQLHDK_API_ORIGIN to the HTTPS Render API origin.');
const backend = new URL(origin);
if (backend.protocol !== 'https:' || backend.pathname !== '/' || backend.search || backend.hash) {
  throw new Error('HTQLHDK_API_ORIGIN must be an HTTPS origin without a path or query.');
}

export const config = {
  framework: 'vite',
  installCommand: 'npm ci',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  rewrites: [{ source: '/api/:path*', destination: `${backend.origin}/api/:path*` }],
};
