require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');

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
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ success: false, message: err.message || 'Server error' });
});

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => {
    app.listen(PORT, () => console.log(`ORION server running on port ${PORT} (Phase 6)`));
  })
  .catch((err) => {
    console.error('Failed to start ORION server:', err.message);
    process.exit(1);
  });

module.exports = app;
