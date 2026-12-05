import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

dotenv.config();

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set — see .env.example`);
  return value;
}

export const config = {
  port: parseInt(process.env.PORT || '3001', 10),
  // Only the reverse proxy on this machine should reach the API.
  host: process.env.BIND_HOST || '127.0.0.1',
  nodeEnv: process.env.NODE_ENV || 'development',
  isDevelopment: (process.env.NODE_ENV || 'development') === 'development',

  // PostgreSQL, connected as the bcs_births role (family read/write, read-only views elsewhere).
  db: {
    url: required('DATABASE_URL'),
  },

  // Tokens are issued by the Administration service; Births only verifies them.
  jwt: {
    publicKey: fs.readFileSync(path.resolve(process.cwd(), required('JWT_PUBLIC_KEY_PATH'))),
    issuer: 'bcs-auth',
    audience: 'bcs',
  },

  cors: {
    allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:5173').split(','),
  },

  logging: {
    level: process.env.LOG_LEVEL || 'info',
    file: path.resolve(process.cwd(), process.env.LOG_FILE || './logs/pdl145t.log'),
  },

  pdf: {
    storagePath: path.resolve(process.cwd(), process.env.PDF_STORAGE_PATH || './data/certificates'),
    // Public verification page the certificate's QR code points to (certificate id appended).
    verifyBaseUrl: (process.env.VERIFY_BASE_URL || 'https://births.bcs.localhost:8443/verifier').replace(/\/+$/, ''),
  },
} as const;
