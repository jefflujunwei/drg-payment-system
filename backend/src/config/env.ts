import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export const env = {
  port: Number(process.env.PORT || 3081),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'drg-hospital-secret-key-2026',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  publicBaseUrl: process.env.PUBLIC_BASE_URL || 'http://localhost:5173',
  dbType: (process.env.DB_TYPE || 'sqlite').toLowerCase() as 'mysql' | 'sqlite',
  sqlitePath: path.resolve(process.cwd(), process.env.SQLITE_PATH || './data/drg_local.db'),
  mysql: {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'drg_payment_sys',
  },
  redis: {
    enabled: String(process.env.REDIS_ENABLED || 'false').toLowerCase() === 'true',
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: Number(process.env.REDIS_PORT || 6379),
    password: process.env.REDIS_PASSWORD || undefined,
  },
  uploadDir: path.resolve(process.cwd(), './uploads'),
  fontsDir: path.resolve(process.cwd(), './assets/fonts'),
};
