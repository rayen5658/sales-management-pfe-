const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const app = express();

// ── Security headers ──────────────────────────────────────────────────────────
// CSP allows inline styles (React inline styles + built CSS), data: URIs for
// placeholder images, and https: images because product/category image URLs
// can point at external hosts. connectSrc keeps the dev server (5173 → 5000)
// working alongside the single-origin production build.
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'https:', 'http:'],
      connectSrc: ["'self'", 'http://localhost:5000', 'http://localhost:5173'],
      objectSrc: ["'none'"],
      frameAncestors: ["'self'"],
    },
  },
}));

// ── CORS ─────────────────────────────────────────────────────────────────────
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:4173',
  // Same origin as the backend itself — used when the backend serves the
  // built frontend directly on port 5000.
  'http://localhost:5000',
  process.env.FRONTEND_URL,
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    callback(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
}));

// ── Rate limiters ─────────────────────────────────────────────────────────────
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Please try again in 15 minutes.' },
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests. Please slow down.' },
});

// Tighter limits on endpoints that send email or create accounts publicly —
// prevents mailbombing a target address or spamming signups.
const accountActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many attempts. Please try again in 15 minutes.' },
});

app.use(express.json());

app.use('/api/auth/login', loginLimiter);
app.use('/api/client-auth/login', loginLimiter);
app.use('/api/auth/forgot-password', accountActionLimiter);
app.use('/api/client-auth/register', accountActionLimiter);
app.use('/api', apiLimiter);

// ── Routes ────────────────────────────────────────────────────────────────────
const routes = require('./routes');
app.use('/api', routes);

// ── Health check (used by Render to confirm the service is up) ────────────────
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

// ── Serve the built frontend (single-origin mode) ─────────────────────────────
// When `frontend/dist` exists (after `npm run build` in frontend/), the backend
// serves the whole React app itself, so there is a single process and a single
// URL: http://localhost:5000. Client-side routes (/login, /dashboard, …) fall
// back to index.html so deep links and refreshes work.
const distDir = path.join(__dirname, '..', 'frontend', 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir, { maxAge: '1h', index: false }));

  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });

  console.log('Serving frontend build from frontend/dist on the same port as the API.');
}

// ── 404 handler ───────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

// ── Global error handler ──────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  if (err.message && err.message.startsWith('CORS:')) {
    return res.status(403).json({ message: err.message });
  }
  console.error('Unhandled error:', err.message || err);
  res.status(500).json({ message: err.message || 'Internal server error' });
});

module.exports = app;
