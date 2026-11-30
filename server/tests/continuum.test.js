/**
 * CONTINUUM search upgrade tests.
 *
 * Covers:
 *   1. $text search returns relevance-ranked results with a numeric
 *      textScore and meta.searchMode === 'text' (not the old regex path).
 *   2. Filters narrow results: category, author, date range.
 *   3. GET /api/decisions/similar/:projectId returns citation ids
 *      (citation.id / title / projectName) for every similar decision.
 *   4. GET /api/decisions/:id returns linked tasks + similar decisions.
 *   5. POST /api/studio/ask returns citation ids when similar decisions
 *      exist, and abstains (recommendation: null) when none exist.
 *
 * Runs against an in-memory MongoDB — no Atlas or local MongoDB needed.
 * Run with `npm test` from the repo root.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'continuum-test-secret';
process.env.JWT_EXPIRE = '7d';

import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const mongoose = require('mongoose');
const app = require('../app.js');
const User = require('../models/User.js');
const Project = require('../models/Project.js');
const Task = require('../models/Task.js');
const Decision = require('../models/Decision.js');
const Prediction = require('../models/Prediction.js');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongo;
let adminToken;
let managerToken;
let admin;
let manager;
let projectA;
let projectB;

async function loginAs(email, password = 'orion123') {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.token;
}

async function makeUser({ name, email, role }) {
  const passwordHash = await bcrypt.hash('orion123', 10);
  return User.create({ name, email, passwordHash, role });
}

async function makeDecision({ projectId, title, reason, category, decidedBy, date, linkedTaskIds = [] }) {
  return Decision.create({
    projectId, title, reason, category, decidedBy, date, linkedTaskIds,
    description: '',
  });
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  // The $text index must exist before $text queries run; in-memory
  // MongoDB does not always build model indexes before the first
  // query, so build them explicitly here.
  await Decision.syncIndexes();
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Project.deleteMany({}),
    Task.deleteMany({}),
    Decision.deleteMany({}),
    Prediction.deleteMany({}),
  ]);

  admin = await makeUser({ name: 'Admin', email: 'admin@orion.test', role: 'admin' });
  manager = await makeUser({ name: 'Manager', email: 'manager@orion.test', role: 'manager' });
  adminToken = await loginAs('admin@orion.test');
  managerToken = await loginAs('manager@orion.test');

  projectA = await Project.create({
    name: 'Vendor Platform', managerId: admin._id, status: 'active',
    startDate: new Date('2026-01-01'), plannedEndDate: new Date('2026-04-01'),
    description: 'Vendor payment platform rebuild',
  });
  projectB = await Project.create({
    name: 'Support Portal', managerId: manager._id, status: 'active',
    startDate: new Date('2026-01-01'), plannedEndDate: new Date('2026-04-01'),
    description: 'Customer support portal',
  });

  // Project A: one vendor decision (the "target" project's own memory).
  await makeDecision({
    projectId: projectA._id,
    title: 'Adopt vendor payment gateway',
    reason: 'Vendor missed two deadlines and vendor support was slow',
    category: 'resource',
    decidedBy: manager._id,
    date: new Date('2026-01-10'),
  });
  // Project B: a similar vendor decision + an unrelated technology one.
  await makeDecision({
    projectId: projectB._id,
    title: 'Switch to vendor support contract',
    reason: 'Vendor support was slow, the contract gives priority vendor response',
    category: 'resource',
    decidedBy: admin._id,
    date: new Date('2026-02-15'),
  });
  await makeDecision({
    projectId: projectB._id,
    title: 'Move database to managed Postgres',
    reason: 'Managed Postgres removes the backup burden from the team',
    category: 'technology',
    decidedBy: admin._id,
    date: new Date('2026-02-20'),
  });
});

describe('search — MongoDB $text, ranked', () => {
  it('returns relevance-ranked results with textScore and searchMode=text', async () => {
    const res = await request(app)
      .get('/api/decisions/search?q=vendor')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.searchMode).toBe('text');
    expect(res.body.meta.count).toBe(2);
    // Both vendor decisions, most relevant first, each with a score.
    expect(res.body.data[0].textScore).toBeGreaterThan(0);
    expect(res.body.data[1].textScore).toBeGreaterThan(0);
    expect(res.body.data[0].textScore).toBeGreaterThanOrEqual(res.body.data[1].textScore);
    expect(res.body.data.map((d) => d.title)).toContain('Adopt vendor payment gateway');
    expect(res.body.data.map((d) => d.title)).toContain('Switch to vendor support contract');
  });

  it('narrows by category filter', async () => {
    const res = await request(app)
      .get('/api/decisions/search?q=vendor&category=technology')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.count).toBe(0);
  });

  it('narrows by author filter', async () => {
    const res = await request(app)
      .get(`/api/decisions/search?q=vendor&author=${admin._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.count).toBe(1);
    expect(res.body.data[0].title).toBe('Switch to vendor support contract');
  });

  it('narrows by date range', async () => {
    const res = await request(app)
      .get('/api/decisions/search?q=vendor&dateFrom=2026-02-01&dateTo=2026-02-28')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.count).toBe(1);
    expect(res.body.data[0].title).toBe('Switch to vendor support contract');
  });

  it('returns all decisions, newest first, when there is no query', async () => {
    const res = await request(app)
      .get('/api/decisions/search')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.searchMode).toBe('none');
    expect(res.body.meta.count).toBe(3);
  });
});

describe('similar decisions — citation ids', () => {
  it('returns a citation (id, title, project) for every similar decision', async () => {
    const res = await request(app)
      .get(`/api/decisions/similar/${projectA._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    const first = res.body.data[0];
    expect(first.score).toBeGreaterThan(0);
    expect(first.citation).toBeDefined();
    expect(first.citation.id).toBe(String(first.decision._id));
    expect(first.citation.title).toBe(first.decision.title);
    expect(first.citation.projectName).toBe('Support Portal');
  });
});

describe('decision detail — linked tasks + similar decisions', () => {
  it('returns linked tasks and similar decisions with citations', async () => {
    const task = await Task.create({
      projectId: projectA._id, title: 'Negotiate vendor contract', status: 'todo',
    });
    const own = await Decision.findOne({ projectId: projectA._id });
    await Decision.findByIdAndUpdate(own._id, { linkedTaskIds: [task._id] });

    const res = await request(app)
      .get(`/api/decisions/${own._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.linkedTasks).toHaveLength(1);
    expect(res.body.data.linkedTasks[0].title).toBe('Negotiate vendor contract');
    expect(res.body.data.similarDecisions.length).toBeGreaterThan(0);
    expect(res.body.data.similarDecisions[0].citation.id).toBeTruthy();
    // The reason is still immutable through the detail flow.
    expect(res.body.data.reason).toBe('Vendor missed two deadlines and vendor support was slow');
  });
});

describe('studio — citations and abstention', () => {
  it('returns citation ids when similar decisions exist', async () => {
    await Prediction.create({
      projectId: projectA._id, successProbability: 70, riskLevel: 'medium',
      predictedDays: 80, modelUsed: 'rule-based-baseline', actualOutcome: null,
    });
    const res = await request(app)
      .post('/api/studio/ask')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ projectId: String(projectA._id), question: 'How can I reduce delay on this project?' });
    expect(res.status).toBe(200);
    expect(res.body.data.abstained).toBe(false);
    expect(res.body.data.citations.length).toBeGreaterThan(0);
    expect(res.body.data.citations[0].id).toBeTruthy();
    expect(res.body.data.citations[0].title).toBeTruthy();
    expect(res.body.data.citations[0].projectName).toBe('Support Portal');
    expect(res.body.data.similarDecisions.map((d) => d.id))
      .toEqual(res.body.data.citations.map((c) => c.id));
    expect(res.body.data.recommendation).toBeTruthy();
    expect(res.body.data.recommendation.action).toBeTruthy();
  });

  it('abstains — recommendation null — when no similar decisions exist', async () => {
    await Decision.deleteMany({});
    await Prediction.create({
      projectId: projectA._id, successProbability: 70, riskLevel: 'medium',
      predictedDays: 80, modelUsed: 'rule-based-baseline', actualOutcome: null,
    });
    const res = await request(app)
      .post('/api/studio/ask')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ projectId: String(projectA._id), question: 'How can I reduce delay on this project?' });
    expect(res.status).toBe(200);
    expect(res.body.data.abstained).toBe(true);
    expect(res.body.data.source).toBe('abstained');
    expect(res.body.data.recommendation).toBeNull();
    expect(res.body.data.abstentionMessage).toMatch(/don't have a past decision/i);
    expect(res.body.data.citations).toEqual([]);
  });
});
