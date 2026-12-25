import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import apiRouter from './routes/index.js';
import { handleStripeWebhook } from './controllers/payment.controller.js';
import { errorHandler } from './middlewares/error.middleware.js';
import { env } from './config/env.js';

export function createApp(): Express {
  const app = express();

  // Security headers
  app.use(
    helmet({
      contentSecurityPolicy: false, // Allows media streaming & canvas decoding
      frameguard: false, // Allow iframing PDF documents in LMS admin preview across frontend origins
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      crossOriginOpenerPolicy: false,
    })
  );

  // CORS configuration to allow credentials (cookies) from frontend
  const allowedOrigins = [
    env.FRONTEND_URL,
    'http://localhost:5173',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:3000',
  ];

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (like mobile apps, curl, or server-to-server)
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        try {
          const { hostname } = new URL(origin);
          if (
            hostname.endsWith('.vercel.app') ||
            hostname.includes('virtual-autopsy') ||
            hostname === 'virtualautopsyglobal.com' ||
            hostname.endsWith('.virtualautopsyglobal.com') ||
            hostname === 'virtualautopsyuk.com' ||
            hostname.endsWith('.virtualautopsyuk.com')
          ) {
            return callback(null, true);
          }
        } catch {
          return callback(null, false);
        }
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    })
  );

  // Request logging
  if (env.NODE_ENV !== 'test') {
    app.use(morgan(env.NODE_ENV === 'development' ? 'dev' : 'combined'));
  }

  // Stripe Webhook requires the unparsed raw Buffer for signature verification BEFORE express.json()
  app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), handleStripeWebhook);

  // Body parsing & Cookie parsing
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(cookieParser(env.COOKIE_SECRET));

  // Root probe endpoint (handles GET / and HEAD / cleanly for Render health probes)
  app.get('/', (_req, res) => {
    res.status(200).json({
      success: true,
      status: 'ok',
      service: 'Virtual Autopsy Online Training LMS - Backend API',
    });
  });

  // Mount API Router under /api
  app.use('/api', apiRouter);

  // Fallback 404 handler
  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      message: 'API route not found',
    });
  });

  // Central error handling middleware
  app.use(errorHandler);

  return app;
}
