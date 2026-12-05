import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env, SERVER_ROOT } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiLimiter } from './middleware/rateLimiters.js';
import apiRoutes from './routes/index.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'img-src': ["'self'", 'data:', 'blob:'],
          // Only force HTTPS sub-resources when the site is actually served over HTTPS.
          'upgrade-insecure-requests': env.COOKIE_SECURE ? [] : null,
        },
      },
    }),
  );
  app.use(
    cors({
      origin(origin, callback) {
        // Same-origin and non-browser requests have no Origin header.
        callback(null, !origin || env.clientOrigins.includes(origin));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());
  if (!env.isTest) app.use(morgan(env.isProd ? 'combined' : 'dev'));

  app.use('/api', apiLimiter, apiRoutes);
  app.use('/api', notFoundHandler);

  // Production: serve the built React app and let the client router handle paths.
  if (env.SERVE_CLIENT) {
    const distDir = path.resolve(SERVER_ROOT, '../client/dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir, { index: false, maxAge: '1h' }));
      app.get('/{*splat}', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
    }
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
