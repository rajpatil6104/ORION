const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/auth');
const employeeRoutes = require('./routes/employees');
const projectRoutes = require('./routes/projects');
const taskRoutes = require('./routes/tasks');
const decisionRoutes = require('./routes/decisions');
const dashboardRoutes = require('./routes/dashboard');
const insightRoutes = require('./routes/insight');
const forecastRoutes = require('./routes/forecast');
const studioRoutes = require('./routes/studio');
const clientRoutes = require('./routes/clients');
const milestoneRoutes = require('./routes/milestones');
const teamRoutes = require('./routes/teams');

// The Express app, WITHOUT the DB connection or listen() call —
// server.js adds those for production, and the test suite imports this
// file directly so it can point the app at an in-memory MongoDB.
const app = express();

// CORS — in production set CLIENT_URL to the deployed frontend origin
// (comma-separated list allowed), e.g. https://orion.vercel.app.
// Without it, any origin is allowed (development default).
const allowedOrigins = (process.env.CLIENT_URL || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : undefined));
app.use(express.json());

// Health route — prove the server is up (DB status is reported separately).
app.get('/api/health', (req, res) => {
  res.json({ success: true, data: { status: 'ok', service: 'orion-server', phase: 6, nexus: true } });
});

app.use('/api/auth', authRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/milestones', milestoneRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/decisions', decisionRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/insight', insightRoutes);
app.use('/api/forecast', forecastRoutes);
app.use('/api/studio', studioRoutes);

// 404 for unknown API routes.
app.use('/api', (req, res) => res.status(404).json({ success: false, message: 'Route not found' }));

// Consistent error shape: { success: false, message }.
// P0 fix: 500s return a generic message — the raw error (which can
// contain MongoDB / driver internals) is logged server-side only, never
// sent to the client. 4xx errors keep their specific message.
app.use((err, req, res, _next) => {
  console.error(err);
  const status = err.status || 500;
  res.status(status).json({
    success: false,
    message: status >= 500 ? 'Server error — please try again later.' : err.message || 'Request failed',
  });
});

module.exports = app;
