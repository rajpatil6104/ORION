/**
 * Node-fallback regression tests (2026-11-30, live failure).
 *
 * The Python ml-service crash-loops on Render when an /analyse or
 * /predict endpoint runs, so INSIGHT and FORECAST 502. The Node
 * backend must still serve the same numbers from the same MongoDB.
 *
 * A tiny stub HTTP server stands in for the Python service:
 *   - /analyse/performance and /predict/accuracy answer 200 with a
 *     marker (source: 'python-primary') — proving the primary path is
 *     still used when the service answers.
 *   - every other /analyse and /predict endpoint answers 502/503 —
 *     proving the routes fall back to Node (source: 'node-fallback')
 *     with the correct shape and numbers from the live data.
 *
 * Runs against an in-memory MongoDB. Run with `npm test` from the
 * repo root.
 */
process.env.JWT_SECRET = 'test-secret-for-vitest-only';
process.env.JWT_EXPIRE = '7d';

import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import http from 'http';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const mongoose = require('mongoose');
const User = require('../models/User.js');
const Employee = require('../models/Employee.js');
const Project = require('../models/Project.js');
const Task = require('../models/Task.js');
const Decision = require('../models/Decision.js');
const Prediction = require('../models/Prediction.js');
const fallback = require('../services/nodeFallback.js');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongo;
let app;
let stub;
let adminToken;
let managerToken;
let admin;
let empA;
let empB;
let projectDelayed;
let projectOnTime;
let projectActive;

async function loginAs(email, password = 'orion123') {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.token;
}

async function makeUser({ name, email, role }) {
  const passwordHash = await bcrypt.hash('orion123', 10);
  return User.create({ name, email, passwordHash, role });
}

beforeAll(async () => {
  // Stub Python service: primary on two endpoints, 502/503 on the rest.
  stub = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/analyse/performance') {
      res.writeHead(200);
      res.end(JSON.stringify({ success: true, data: { source: 'python-primary', totalProjects: 999 } }));
    } else if (req.url === '/predict/accuracy') {
      res.writeHead(200);
      res.end(JSON.stringify({ success: true, data: { source: 'python-primary', training: { bestModel: 'stub-model' }, live: {} } }));
    } else if (req.url.startsWith('/analyse/') || req.url.startsWith('/predict/')) {
      res.writeHead(req.url === '/predict/models' ? 503 : 502);
      res.end(JSON.stringify({ success: false, detail: 'stub service is down' }));
    } else {
      res.writeHead(200);
      res.end(JSON.stringify({ success: true, data: { status: 'ok' } }));
    }
  });
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  process.env.ML_SERVICE_URL = `http://127.0.0.1:${stub.address().port}`;
  // ML_SERVICE_URL is read when pythonService is first required, so
  // the app must be required AFTER the stub URL is set.
  app = require('../app.js');

  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
  if (stub) await new Promise((resolve) => stub.close(resolve));
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}), Employee.deleteMany({}), Project.deleteMany({}),
    Task.deleteMany({}), Decision.deleteMany({}), Prediction.deleteMany({}),
  ]);

  empA = await Employee.create({ name: 'Test Employee A', email: 'emp-a@orion.test', title: 'Developer', team: 'Backend' });
  empB = await Employee.create({ name: 'Test Employee B', email: 'emp-b@orion.test', title: 'Developer', team: 'Frontend' });

  admin = await makeUser({ name: 'Admin', email: 'admin@orion.test', role: 'admin' });
  await makeUser({ name: 'Manager', email: 'manager@orion.test', role: 'manager' });

  adminToken = await loginAs('admin@orion.test');
  managerToken = await loginAs('manager@orion.test');

  projectDelayed = await Project.create({
    name: 'Delayed Project', managerId: admin._id, status: 'delayed',
    priority: 'high', startDate: new Date('2026-01-01'), plannedEndDate: new Date('2026-02-01'),
    delayReason: 'resource', scopeChanges: 2, progress: 40, team: [empA._id],
  });
  projectOnTime = await Project.create({
    name: 'On Time Project', managerId: admin._id, status: 'completed',
    priority: 'medium', startDate: new Date('2026-01-01'), plannedEndDate: new Date('2026-02-01'),
    actualEndDate: new Date('2026-01-28'), delayReason: null, scopeChanges: 0, progress: 100, team: [empB._id],
  });
  projectActive = await Project.create({
    name: 'Active Project', managerId: admin._id, status: 'active',
    priority: 'medium', startDate: new Date('2026-01-01'), plannedEndDate: new Date('2026-06-01'),
    delayReason: null, scopeChanges: 1, progress: 20, team: [empA._id, empB._id],
  });

  await Task.create([
    { projectId: projectDelayed._id, title: 'Done 1', assignedTo: empA._id, status: 'done', estimatedHours: 5, actualHours: 6 },
    { projectId: projectDelayed._id, title: 'Done 2', assignedTo: empA._id, status: 'done', estimatedHours: 3, actualHours: 2 },
    { projectId: projectDelayed._id, title: 'Blocked 1', assignedTo: empA._id, status: 'blocked' },
    { projectId: projectDelayed._id, title: 'Todo 1', assignedTo: empA._id, status: 'todo' },
    { projectId: projectOnTime._id, title: 'Done 3', assignedTo: empB._id, status: 'done', estimatedHours: 4, actualHours: 4 },
    { projectId: projectActive._id, title: 'Todo 2', assignedTo: empB._id, status: 'todo' },
    { projectId: projectActive._id, title: 'In progress 1', assignedTo: empA._id, status: 'in-progress' },
  ]);

  await Decision.create([
    { projectId: projectDelayed._id, title: 'Hire help', reason: 'Team was short', category: 'resource', decidedBy: admin._id, outcome: 'pending', date: new Date('2026-01-15') },
    { projectId: projectDelayed._id, title: 'Cut scope', reason: 'Too much to do', category: 'scope', decidedBy: admin._id, outcome: 'worked', date: new Date('2026-01-20') },
    { projectId: projectOnTime._id, title: 'Add reviewer', reason: 'Quality', category: 'resource', decidedBy: admin._id, outcome: 'worked', date: new Date('2026-01-10') },
  ]);

  await Prediction.create([
    { projectId: projectOnTime._id, successProbability: 80, riskLevel: 'low', predictedDays: 30, predictedDelayDays: 0, modelUsed: 'rule-based-baseline', actualOutcome: 'on-time' },
    { projectId: projectDelayed._id, successProbability: 30, riskLevel: 'high', predictedDays: 45, predictedDelayDays: 15, modelUsed: 'rule-based-baseline', actualOutcome: 'delayed' },
  ]);
});

describe('INSIGHT fallback — Python service 502s, Node still answers', () => {
  it('delay-causes falls back with the correct numbers and source marker', async () => {
    const res = await request(app).get('/api/insight/delay-causes')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.source).toBe('node-fallback');
    expect(res.body.data.totalProjects).toBe(3);
    expect(res.body.data.delayedProjects).toBe(1);
    expect(res.body.data.delayedWithKnownReason).toBe(1);
    expect(res.body.data.causes).toEqual([{ reason: 'resource', label: 'resource issues', count: 1, percent: 100 }]);
    expect(res.body.data.insight).toContain('resource issues');
  });

  it('performance still uses the Python service when it answers', async () => {
    const res = await request(app).get('/api/insight/performance')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.source).toBe('python-primary');
    expect(res.body.data.totalProjects).toBe(999);
  });

  it('resources falls back with per-employee load from the live data', async () => {
    const res = await request(app).get('/api/insight/resources')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.source).toBe('node-fallback');
    const byName = Object.fromEntries(res.body.data.employees.map((e) => [e.name, e]));
    expect(byName['Test Employee A'].openTasks).toBe(3);
    expect(byName['Test Employee A'].doneTasks).toBe(2);
    expect(byName['Test Employee A'].estimatedHours).toBe(8);
    expect(byName['Test Employee B'].openTasks).toBe(1);
    expect(byName['Test Employee B'].doneTasks).toBe(1);
    expect(res.body.data.mostLoaded.name).toBe('Test Employee A');
  });

  it('project analysis falls back, and still 404s for an unknown project', async () => {
    const res = await request(app).get(`/api/insight/project/${projectDelayed._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.source).toBe('node-fallback');
    expect(res.body.data.project.name).toBe('Delayed Project');
    expect(res.body.data.tasks).toEqual({ total: 4, done: 2, blocked: 1, completionPct: 50 });
    expect(res.body.data.decisions.total).toBe(2);
    expect(res.body.data.decisions.byOutcome).toEqual({ pending: 1, worked: 1 });
    expect(res.body.data.insight).toContain('Delayed Project');

    const missing = await request(app).get('/api/insight/project/000000000000000000000000')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missing.status).toBe(404);
  });
});

describe('FORECAST fallback — Python service 502s, Node still predicts', () => {
  it('models falls back to the committed metrics.json', async () => {
    const res = await request(app).get('/api/forecast/models')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.source).toBe('node-fallback');
    expect(res.body.data.bestModel).toBe('logistic-regression');
    expect(res.body.data.bestAccuracy).toBe(1);
    expect(res.body.data.models['random-forest'].accuracy).toBe(1);
  });

  it('accuracy still uses the Python service when it answers', async () => {
    const res = await request(app).get('/api/forecast/accuracy')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.source).toBe('python-primary');
    expect(res.body.data.training.bestModel).toBe('stub-model');
  });

  it('predict falls back to the rule-based baseline and saves the prediction', async () => {
    const res = await request(app).post(`/api/forecast/predict/${projectActive._id}`)
      .set('Authorization', `Bearer ${adminToken}`).send({ overrides: {} });
    expect(res.status).toBe(201);
    expect(res.body.data.source).toBe('node-fallback');
    expect(res.body.data.modelUsed).toBe('rule-based-baseline');
    expect(res.body.data.features).toBeDefined();
    expect(res.body.data.features.taskCount).toBe(2);
    expect(res.body.data.baseline.successProbability).toBe(res.body.data.successProbability);
    expect(res.body.data.predictionId).toBeDefined();
    const saved = await Prediction.findById(res.body.data.predictionId);
    expect(saved).not.toBeNull();
    expect(saved.modelUsed).toBe('rule-based-baseline');
  });

  it('accuracy fallback computes live accuracy from saved predictions', async () => {
    // Force the accuracy endpoint onto the fallback by checking the
    // fallback function directly (the stub answers accuracy, so the
    // route uses the primary path — see the test above).
    const data = await fallback.forecastAccuracy();
    expect(data.source).toBe('node-fallback');
    expect(data.live.predictionsSaved).toBe(2);
    expect(data.live.withActualOutcome).toBe(2);
    expect(data.live.correct).toBe(2);
    expect(data.live.liveAccuracy).toBe(100);
    expect(data.training.bestModel).toBe('logistic-regression');
  });
});

describe('Studio fallback — simulate and ask still work when Python is down', () => {
  it('simulate falls back to the Node baseline for both runs', async () => {
    const res = await request(app).post('/api/studio/simulate')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ projectId: String(projectActive._id), teamSizeDelta: 2, deadlineDaysDelta: 0, scopeChangesDelta: 0 });
    expect(res.status).toBe(200);
    expect(res.body.data.current.source).toBe('node-fallback');
    expect(res.body.data.simulated.source).toBe('node-fallback');
    expect(res.body.data.current.modelUsed).toBe('rule-based-baseline');
    expect(typeof res.body.data.daysSaved).toBe('number');
  });

  it('ask falls back to the Node baseline for its forecast', async () => {
    await Prediction.deleteMany({ projectId: projectActive._id });
    const res = await request(app).post('/api/studio/ask')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ projectId: String(projectActive._id), question: 'How can I reduce delay on this project?' });
    expect(res.status).toBe(200);
    expect(res.body.data.forecast.source).toBe('node-fallback');
    expect(res.body.data.forecast.modelUsed).toBe('rule-based-baseline');
    expect(res.body.data.recommendation).not.toBeNull();
  });
});

describe('baseline port — same formula as ml-service/features.py', () => {
  it('computes the documented risk for a known feature set', () => {
    const result = fallback.baselinePredict({
      behindPct: 10, elapsedPct: 50, progressPct: 40, avgOpenTasksPerMember: 2,
      scopeChanges: 0, priorityLevel: 1, managerOnTimePct: 80, teamOnTimePct: 80,
      blockedTasks: 0, pendingDecisions: 0, plannedDurationDays: 60,
    });
    // Behind schedule only: min(40, 10 * 0.8) = 8 risk, clamped 5–95.
    expect(result.riskScore).toBe(8);
    expect(result.successProbability).toBe(92);
    expect(result.riskLevel).toBe('low');
    expect(result.predictedDays).toBe(63);
    expect(result.predictedDelayDays).toBe(3);
    expect(result.modelUsed).toBe('rule-based-baseline');
  });

  it('clamps risk to 5–95 and flags high risk at >= 60', () => {
    const result = fallback.baselinePredict({
      behindPct: 100, elapsedPct: 100, progressPct: 0, avgOpenTasksPerMember: 6,
      scopeChanges: 6, priorityLevel: 2, managerOnTimePct: 0, teamOnTimePct: 0,
      blockedTasks: 3, pendingDecisions: 2, plannedDurationDays: 30,
    });
    expect(result.riskScore).toBe(95);
    expect(result.riskLevel).toBe('high');
    expect(result.successProbability).toBe(5);
  });
});
