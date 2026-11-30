/**
 * P0 regression tests (first automated tests in the repo).
 *
 * Covers the P0 security/correctness fixes:
 *   1. self-registration cannot pick a role (always 'employee');
 *      role changes are admin-only, and the last admin cannot be demoted.
 *   2. task PUT authorisation (manager: any field; employee: status only,
 *      and only on their own tasks).
 *   3. decision reason immutability (outcome may change, reason may not).
 *   4. project completion backfills `actualOutcome` onto saved predictions.
 *   5. 500 responses never leak database internals.
 *
 * Runs against an in-memory MongoDB (mongodb-memory-server) — no Atlas
 * or local MongoDB needed. Run with `npm test` from the repo root.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'p0-test-secret';
process.env.JWT_EXPIRE = '7d';

import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createRequire } from 'module';

// The server code is CommonJS. Importing it with ESM `import` makes
// Vitest load a second copy of the Mongoose models, which throws
// OverwriteModelError — so load the app and models through require(),
// exactly as the server itself does.
const require = createRequire(import.meta.url);
const mongoose = require('mongoose');
const app = require('../app.js');
const User = require('../models/User.js');
const Employee = require('../models/Employee.js');
const Project = require('../models/Project.js');
const Task = require('../models/Task.js');
const Decision = require('../models/Decision.js');
const Prediction = require('../models/Prediction.js');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongo;
let adminToken;
let managerToken;
let employeeToken;
let employeeUser;
let otherEmployeeUser;
let project;
let ownTask;
let otherTask;

async function loginAs(email, password = 'orion123') {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.token;
}

async function makeUser({ name, email, role, employeeId = null }) {
  const passwordHash = await bcrypt.hash('orion123', 10);
  return User.create({ name, email, passwordHash, role, employeeId });
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Employee.deleteMany({}),
    Project.deleteMany({}),
    Task.deleteMany({}),
    Decision.deleteMany({}),
    Prediction.deleteMany({}),
  ]);

  const empA = await Employee.create({
    name: 'Test Employee', email: 'emp-a@orion.test', title: 'Developer', team: 'Backend',
  });
  const empB = await Employee.create({
    name: 'Other Employee', email: 'emp-b@orion.test', title: 'Developer', team: 'Frontend',
  });

  await makeUser({ name: 'Admin', email: 'admin@orion.test', role: 'admin' });
  await makeUser({ name: 'Manager', email: 'manager@orion.test', role: 'manager' });
  employeeUser = await makeUser({ name: 'Employee', email: 'employee@orion.test', role: 'employee', employeeId: empA._id });
  otherEmployeeUser = await makeUser({ name: 'Other', email: 'other@orion.test', role: 'employee', employeeId: empB._id });

  adminToken = await loginAs('admin@orion.test');
  managerToken = await loginAs('manager@orion.test');
  employeeToken = await loginAs('employee@orion.test');

  const admin = await User.findOne({ email: 'admin@orion.test' });
  project = await Project.create({
    name: 'Test Project',
    managerId: admin._id,
    status: 'active',
    startDate: new Date('2026-01-01'),
    plannedEndDate: new Date('2026-03-01'),
  });
  ownTask = await Task.create({ projectId: project._id, title: 'Own task', assignedTo: empA._id, status: 'todo' });
  otherTask = await Task.create({ projectId: project._id, title: 'Other task', assignedTo: empB._id, status: 'todo' });
});

describe('auth — self-registration cannot escalate', () => {
  it('forces role=employee even when role=admin is sent in the body', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Sneaky', email: 'sneaky@orion.test', password: 'orion123', role: 'admin' });
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('employee');
    const inDb = await User.findOne({ email: 'sneaky@orion.test' });
    expect(inDb.role).toBe('employee');
  });

  it('rejects login with a wrong password (401) and rejects unauthenticated reads (401)', async () => {
    const bad = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@orion.test', password: 'wrong-password' });
    expect(bad.status).toBe(401);
    const anon = await request(app).get('/api/projects');
    expect(anon.status).toBe(401);
  });

  it('lets an admin change a role, but not an employee (403)', async () => {
    const ok = await request(app)
      .put(`/api/auth/users/${employeeUser._id}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'manager' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.role).toBe('manager');

    const denied = await request(app)
      .put(`/api/auth/users/${otherEmployeeUser._id}/role`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ role: 'admin' });
    expect(denied.status).toBe(403);
  });

  it('refuses to demote the last remaining admin', async () => {
    const admin = await User.findOne({ email: 'admin@orion.test' });
    const res = await request(app)
      .put(`/api/auth/users/${admin._id}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'employee' });
    expect(res.status).toBe(400);
    expect((await User.findById(admin._id)).role).toBe('admin');
  });
});

describe('tasks — PUT authorisation', () => {
  it('lets a manager update any field on any task', async () => {
    const res = await request(app)
      .put(`/api/tasks/${ownTask._id}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ title: 'Renamed by manager', status: 'in-progress' });
    expect(res.status).toBe(200);
    expect(res.body.data.title).toBe('Renamed by manager');
  });

  it('lets an employee update the status of their own task only', async () => {
    const res = await request(app)
      .put(`/api/tasks/${ownTask._id}`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ status: 'in-progress' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('in-progress');
  });

  it('blocks an employee from renaming a task, even their own (403)', async () => {
    const res = await request(app)
      .put(`/api/tasks/${ownTask._id}`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ title: 'Renamed by employee' });
    expect(res.status).toBe(403);
    expect((await Task.findById(ownTask._id)).title).toBe('Own task');
  });

  it('blocks an employee from updating a task assigned to someone else (403)', async () => {
    const res = await request(app)
      .put(`/api/tasks/${otherTask._id}`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ status: 'done' });
    expect(res.status).toBe(403);
    expect((await Task.findById(otherTask._id)).status).toBe('todo');
  });
});

describe('decisions — reason is immutable', () => {
  it('updates the outcome but never the reason', async () => {
    const manager = await User.findOne({ email: 'manager@orion.test' });
    const created = await request(app)
      .post('/api/decisions')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        projectId: project._id,
        title: 'Use the new vendor',
        reason: 'Old vendor missed two deadlines',
        category: 'resource',
        decidedBy: manager._id,
      });
    expect(created.status).toBe(201);

    const updated = await request(app)
      .put(`/api/decisions/${created.body.data._id}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ reason: 'Rewritten history', outcome: 'worked', outcomeNotes: 'It worked.' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.reason).toBe('Old vendor missed two deadlines');
    expect(updated.body.data.outcome).toBe('worked');
  });
});

describe('forecast — project completion records the actual outcome', () => {
  it('backfills actualOutcome=delayed when a project finishes late', async () => {
    await Prediction.create({
      projectId: project._id,
      successProbability: 80,
      riskLevel: 'low',
      predictedDays: 50,
      modelUsed: 'rule-based-baseline',
      actualOutcome: null,
    });
    // Finish the project 10 days after its planned end date.
    const res = await request(app)
      .put(`/api/projects/${project._id}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'completed', actualEndDate: new Date('2026-03-11') });
    expect(res.status).toBe(200);
    const saved = await Prediction.findOne({ projectId: project._id });
    expect(saved.actualOutcome).toBe('delayed');
  });

  it('backfills actualOutcome=on-time when a project finishes on schedule', async () => {
    await Prediction.create({
      projectId: project._id,
      successProbability: 90,
      riskLevel: 'low',
      predictedDays: 50,
      modelUsed: 'rule-based-baseline',
      actualOutcome: null,
    });
    const res = await request(app)
      .put(`/api/projects/${project._id}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ status: 'completed', actualEndDate: new Date('2026-02-20') });
    expect(res.status).toBe(200);
    const saved = await Prediction.findOne({ projectId: project._id });
    expect(saved.actualOutcome).toBe('on-time');
  });
});

describe('errors — 500s do not leak internals', () => {
  it('returns a generic message (not a Mongoose CastError) for a malformed id', async () => {
    const res = await request(app)
      .get('/api/tasks/not-a-valid-objectid')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Server error — please try again later.');
    expect(res.body.message).not.toMatch(/CastError|ObjectId|mongoose/i);
  });
});
