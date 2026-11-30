/**
 * ORION seed script — Phase 1.
 *
 * Creates believable history from Day 1, because INSIGHT, FORECAST and
 * Decision Studio all depend on real data:
 *   - 6 demo users (1 admin, 2 managers, 3 employees) — password: orion123
 *   - 12 employees across 6 teams
 *   - 12 detailed projects (completed / delayed / active) with 5-8 tasks
 *     and 2 decisions each, spread over the past ~10 months
 *   - 48 lightweight historical projects (projects only, no tasks) for
 *     ML training data in Phase 5 — 60 projects in total
 * NEXUS seed data (added with the NEXUS build; counts above are unchanged):
 *   - 5 demo clients linked to 9 of the 12 detailed projects (the other
 *     3 are internal initiatives with no client)
 *   - 3 milestones per detailed project (36 total) with a mix of
 *     completed / in-progress / planned, plus one overdue milestone;
 *     every detailed task is linked to one of its project's milestones
 *   - 4 teams grouping all 12 employees (Employee.teamId links each
 *     employee to their team; the plain `team` string is unchanged)
 *
 * DEMO DATA ONLY. Run:  npm run seed        (needs MONGODB_URI in .env)
 * It clears Users, Employees, Projects, Tasks, Decisions and Predictions
 * first, so it is safe to re-run — but never run it against a database
 * that holds real data you want to keep.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const connectDB = require('../server/config/db');
const User = require('../server/models/User');
const Employee = require('../server/models/Employee');
const Project = require('../server/models/Project');
const Task = require('../server/models/Task');
const Decision = require('../server/models/Decision');
const Prediction = require('../server/models/Prediction');
const Client = require('../server/models/Client');
const Milestone = require('../server/models/Milestone');
const Team = require('../server/models/Team');

// --- Deterministic pseudo-random generator (same seed => same demo data) ---
function mulberry32(a) {
  return function random() {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rand, arr) => arr[Math.floor(rand() * arr.length)];
const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};

/**
 * Pure function (no database): builds the 48 lightweight historical
 * projects used for ML training. Exported so it can be checked without
 * a database connection. Each entry is a plain project descriptor.
 */
function generateHistory(randSeed = 42) {
  const rand = mulberry32(randSeed);
  // Fixed to midnight today, so the same seed always gives the same dates.
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  const daysBefore = (n) => {
    const d = new Date(base);
    d.setDate(d.getDate() - n);
    return d;
  };
  const names = [
    'Payroll Automation', 'Vendor Portal', 'CRM Migration', 'Expense Tracker',
    'Recruitment Pipeline', 'Asset Management', 'Support Ticketing', 'Leave Planner',
    'Billing Dashboard', 'Document Vault', 'Chat Support Tool', 'Audit Trail System',
    'Fleet Tracker', 'Training Portal', 'Sales Pipeline', 'Warehouse App',
  ];
  const statuses = ['completed', 'completed', 'completed', 'delayed', 'completed', 'cancelled'];
  const delayReasons = ['resource', 'scope', 'availability', 'other'];
  const history = [];
  for (let i = 0; i < 48; i++) {
    const start = daysBefore(60 + Math.floor(rand() * 280));
    const plannedDays = 30 + Math.floor(rand() * 90);
    const plannedEnd = new Date(start);
    plannedEnd.setDate(plannedEnd.getDate() + plannedDays);
    const status = pick(rand, statuses);
    const delayed = status === 'delayed';
    const actualEnd = status === 'completed' || delayed
      ? new Date(plannedEnd.getTime() + (delayed ? 5 + Math.floor(rand() * 25) : -Math.floor(rand() * 10)) * 86400000)
      : null;
    history.push({
      name: `${pick(rand, names)} ${String(i + 1).padStart(2, '0')}`,
      startDate: start,
      plannedEndDate: plannedEnd,
      actualEndDate: actualEnd,
      status,
      priority: pick(rand, ['low', 'medium', 'medium', 'high']),
      progress: status === 'completed' ? 100 : 40 + Math.floor(rand() * 55),
      scopeChanges: Math.floor(rand() * 7),
      delayReason: delayed ? pick(rand, delayReasons) : null,
    });
  }
  return history;
}

// --- Detailed projects: names, tasks and decisions (12) ---
const DETAILED_PROJECTS = [
  { name: 'Mobile Banking App', status: 'completed', delayReason: null, scopeChanges: 2, teamSize: 6, tasks: ['User login & KYC flow', 'Account dashboard', 'Fund transfer module', 'UPI payments integration', 'Transaction history & filters', 'Push notifications', 'Security audit fixes'], decisions: [{ title: 'Add 2 developers to the payments module', reason: 'Deadline risk on UPI integration', category: 'resource', outcome: 'worked' }, { title: 'Delay biometric login to v1.1', reason: 'Scope change would have pushed the release by 3 weeks', category: 'scope', outcome: 'worked' }] },
  { name: 'HR Portal Revamp', status: 'delayed', delayReason: 'scope', scopeChanges: 6, teamSize: 5, tasks: ['Employee directory redesign', 'Leave management module', 'Payroll slip downloads', 'Attendance import', 'Manager approval workflow', 'Mobile-responsive layout'], decisions: [{ title: 'Add manager approval workflow mid-project', reason: 'HR requested it after the first demo', category: 'scope', outcome: 'partly' }, { title: 'Move one developer from Payroll', reason: 'HR Portal was falling behind schedule', category: 'resource', outcome: 'partly' }] },
  { name: 'Inventory Management System', status: 'completed', delayReason: null, scopeChanges: 1, teamSize: 4, tasks: ['Stock level tracking', 'Barcode scanning', 'Low-stock alerts', 'Supplier management', 'Monthly stock report'], decisions: [{ title: 'Use barcode scanning instead of manual entry', reason: 'Manual entry caused frequent stock errors', category: 'technology', outcome: 'worked' }, { title: 'Add low-stock alerts in phase 1', reason: 'Stock-outs were only found during monthly counts', category: 'scope', outcome: 'worked' }] },
  { name: 'Customer Support Dashboard', status: 'active', delayReason: 'resource', scopeChanges: 3, teamSize: 5, tasks: ['Ticket queue view', 'Agent assignment rules', 'SLA breach alerts', 'Customer chat widget', 'Weekly support report', 'Knowledge base search'], decisions: [{ title: 'Hire 1 support engineer', reason: 'Ticket backlog crossed 200 open tickets', category: 'resource', outcome: 'pending' }, { title: 'Prioritise SLA breach alerts over chat widget', reason: 'Breached SLAs were the top customer complaint', category: 'scope', outcome: 'pending' }] },
  { name: 'E-commerce Checkout Rebuild', status: 'delayed', delayReason: 'availability', scopeChanges: 2, teamSize: 6, tasks: ['Cart redesign', 'Payment gateway switch', 'Address management', 'Order tracking page', 'Discount code engine', 'Checkout load testing'], decisions: [{ title: 'Switch payment gateway provider', reason: 'Old provider downtime was losing orders', category: 'technology', outcome: 'worked' }, { title: 'Extend deadline by 2 weeks', reason: 'Two developers were on leave during testing', category: 'timeline', outcome: 'pending' }] },
  { name: 'Internal Wiki & Docs', status: 'completed', delayReason: null, scopeChanges: 0, teamSize: 3, tasks: ['Page editor', 'Search indexing', 'Access control by team', 'Version history', 'Markdown import'], decisions: [{ title: 'Pick a simple editor over a full CMS', reason: 'Team needed speed, not publishing features', category: 'technology', outcome: 'worked' }, { title: 'Restrict editing to team members', reason: 'Open editing led to outdated pages', category: 'team', outcome: 'worked' }] },
  { name: 'Field Sales App', status: 'active', delayReason: null, scopeChanges: 1, teamSize: 5, tasks: ['Offline visit logging', 'Route planning map', 'Order booking on mobile', 'Daily sync to server', 'Sales target dashboard'], decisions: [{ title: 'Add offline mode first', reason: 'Sales team works in areas with poor network', category: 'scope', outcome: 'pending' }, { title: 'Sync once a day, not in real time', reason: 'Real-time sync drained phone batteries in the field', category: 'technology', outcome: 'pending' }] },
  { name: 'Payroll Automation', status: 'completed', delayReason: 'resource', scopeChanges: 2, teamSize: 4, tasks: ['Salary calculation engine', 'Tax deduction rules', 'Payslip PDF generation', 'Bank file export', 'Arrears handling'], decisions: [{ title: 'Automate tax rules instead of manual sheets', reason: 'Manual sheets caused 3 payroll errors last year', category: 'technology', outcome: 'worked' }, { title: 'Keep one manual payroll review step', reason: 'Finance wanted a human check before bank file export', category: 'team', outcome: 'worked' }] },
  { name: 'Vendor Onboarding Portal', status: 'delayed', delayReason: 'scope', scopeChanges: 5, teamSize: 4, tasks: ['Vendor registration form', 'Document verification', 'Approval workflow', 'Vendor dashboard', 'Payment terms setup'], decisions: [{ title: 'Add document verification step', reason: 'Compliance team flagged unverified vendors', category: 'scope', outcome: 'partly' }, { title: 'Require approval from Finance, not just Procurement', reason: 'Payment terms were agreed without Finance sign-off', category: 'team', outcome: 'partly' }] },
  { name: 'Learning Management System', status: 'active', delayReason: null, scopeChanges: 2, teamSize: 6, tasks: ['Course catalogue', 'Video player with progress', 'Quiz engine', 'Certificates', 'Manager reporting', 'Mobile app shell'], decisions: [{ title: 'Build quizzes in-house', reason: 'Third-party quiz tool cost too much per user', category: 'technology', outcome: 'pending' }, { title: 'Launch with 10 courses, not 50', reason: 'Content team could not finish 50 courses on time', category: 'scope', outcome: 'pending' }] },
  { name: 'Fleet Tracking Dashboard', status: 'completed', delayReason: 'availability', scopeChanges: 1, teamSize: 3, tasks: ['Live GPS map', 'Driver assignment', 'Fuel log', 'Maintenance reminders', 'Monthly fleet report'], decisions: [{ title: 'Use GPS vendor API instead of building tracking', reason: 'Building GPS hardware integration was out of scope', category: 'technology', outcome: 'worked' }, { title: 'Send maintenance reminders 7 days early', reason: 'Late servicing caused 2 vehicle breakdowns', category: 'timeline', outcome: 'worked' }] },
  { name: 'Recruitment ATS', status: 'active', delayReason: 'resource', scopeChanges: 3, teamSize: 5, tasks: ['Job posting page', 'Resume parsing', 'Interview scheduling', 'Candidate pipeline board', 'Offer letter templates', 'Hiring analytics'], decisions: [{ title: 'Add resume parsing', reason: 'Recruiters spent hours screening manually', category: 'resource', outcome: 'pending' }, { title: 'Keep interview scheduling manual for now', reason: 'Calendar integration was not ready in time', category: 'timeline', outcome: 'pending' }] },
];

// --- NEXUS seed data ---
const CLIENTS = [
  { name: 'Crescent Finance', industry: 'Finance', contactName: 'Neha Kapoor', contactEmail: 'neha.kapoor@crescentfinance.example', contactPhone: '+91 98200 11111', address: 'Bandra Kurla Complex, Mumbai', status: 'active', slaNotes: '99.5% uptime; critical issues answered within 4 business hours', notes: 'Long-standing banking client; two live projects.' },
  { name: 'Northwind Retail', industry: 'Retail', contactName: 'Arvind Menon', contactEmail: 'arvind.menon@northwindretail.example', contactPhone: '+91 98200 22222', address: 'Indiranagar, Bengaluru', status: 'active', slaNotes: 'Same-day response on checkout issues during sale events', notes: 'Retail chain; checkout rebuild is their flagship project.' },
  { name: 'Meridian Healthcare', industry: 'Healthcare', contactName: 'Dr. Kavya Reddy', contactEmail: 'kavya.reddy@meridianhealth.example', contactPhone: '+91 98200 33333', address: 'Jubilee Hills, Hyderabad', status: 'active', slaNotes: 'Patient-data issues are P1 with a 2-hour response', notes: 'Hospital group; support dashboard project.' },
  { name: 'Brightpath Education', industry: 'Education', contactName: 'Suresh Iyer', contactEmail: 'suresh.iyer@brightpath.example', contactPhone: '+91 98200 44444', address: 'FC Road, Pune', status: 'active', slaNotes: 'Response within 1 business day', notes: 'Ed-tech client; LMS and internal wiki projects.' },
  { name: 'Atlas Logistics', industry: 'Logistics', contactName: 'Fatima Sheikh', contactEmail: 'fatima.sheikh@atlaslogistics.example', contactPhone: '+91 98200 55555', address: 'Vashi, Navi Mumbai', status: 'prospect', slaNotes: '', notes: 'Prospect — fleet tracking pilot went well; field sales app is the first paid engagement.' },
];

// Project name -> client name. Projects missing here are internal
// initiatives with no external client (PDF 01 NX-004).
const PROJECT_CLIENT = {
  'Mobile Banking App': 'Crescent Finance',
  'Payroll Automation': 'Crescent Finance',
  'E-commerce Checkout Rebuild': 'Northwind Retail',
  'Inventory Management System': 'Northwind Retail',
  'Customer Support Dashboard': 'Meridian Healthcare',
  'Learning Management System': 'Brightpath Education',
  'Internal Wiki & Docs': 'Brightpath Education',
  'Fleet Tracking Dashboard': 'Atlas Logistics',
  'Field Sales App': 'Atlas Logistics',
};

// Employee name -> team name. Every one of the 12 employees belongs to
// exactly one of the 4 teams.
const EMPLOYEE_TEAM = {
  'Priya Sharma': 'Backend',
  'Aarav Patel': 'Backend',
  'Meera Nair': 'Backend',
  'Arjun Mehta': 'Frontend',
  'Rohan Desai': 'Frontend',
  'Sana Khan': 'Frontend',
  'Ritu Kapoor': 'Frontend',
  'Vikram Rao': 'Quality & Mobile',
  'Anita Joshi': 'Quality & Mobile',
  'Karan Singh': 'Quality & Mobile',
  'Nikhil Verma': 'Data & Platform',
  'Divya Iyer': 'Data & Platform',
};

const TEAMS = [
  { name: 'Backend', description: 'Server-side services, APIs and databases.', leadName: 'Priya Sharma' },
  { name: 'Frontend', description: 'Web UI, design system and user experience.', leadName: 'Arjun Mehta' },
  { name: 'Quality & Mobile', description: 'Mobile apps, QA and release testing.', leadName: 'Vikram Rao' },
  { name: 'Data & Platform', description: 'Analytics, data pipelines and infrastructure.', leadName: 'Nikhil Verma' },
];

const EMPLOYEES = [
  { name: 'Aarav Patel', email: 'aarav@orion.demo', title: 'Backend Developer', skills: ['Node.js', 'MongoDB'], team: 'Backend' },
  { name: 'Meera Nair', email: 'meera@orion.demo', title: 'Backend Developer', skills: ['Node.js', 'Express'], team: 'Backend' },
  { name: 'Rohan Desai', email: 'rohan@orion.demo', title: 'Frontend Developer', skills: ['React', 'Bootstrap'], team: 'Frontend' },
  { name: 'Sana Khan', email: 'sana@orion.demo', title: 'Frontend Developer', skills: ['React', 'Chart.js'], team: 'Frontend' },
  { name: 'Vikram Rao', email: 'vikram@orion.demo', title: 'Mobile Developer', skills: ['React Native'], team: 'Mobile' },
  { name: 'Anita Joshi', email: 'anita@orion.demo', title: 'QA Engineer', skills: ['Testing', 'Postman'], team: 'QA' },
  { name: 'Karan Singh', email: 'karan@orion.demo', title: 'QA Engineer', skills: ['Automation'], team: 'QA' },
  { name: 'Divya Iyer', email: 'divya@orion.demo', title: 'Data Analyst', skills: ['Python', 'Pandas'], team: 'Data' },
  { name: 'Nikhil Verma', email: 'nikhil@orion.demo', title: 'DevOps Engineer', skills: ['Docker', 'Render'], team: 'DevOps' },
  { name: 'Priya Sharma', email: 'priya@orion.demo', title: 'Project Manager', skills: ['Planning'], team: 'Backend' },
  { name: 'Arjun Mehta', email: 'arjun@orion.demo', title: 'Project Manager', skills: ['Planning'], team: 'Frontend' },
  { name: 'Ritu Kapoor', email: 'ritu@orion.demo', title: 'UI Designer', skills: ['Figma'], team: 'Frontend' },
];

async function seed() {
  await connectDB();
  console.log('Clearing existing ORION data...');
  await Promise.all([
    User.deleteMany({}), Employee.deleteMany({}), Project.deleteMany({}),
    Task.deleteMany({}), Decision.deleteMany({}), Prediction.deleteMany({}),
    Client.deleteMany({}), Milestone.deleteMany({}), Team.deleteMany({}),
  ]);

  const passwordHash = await bcrypt.hash('orion123', 10);
  const users = await User.insertMany([
    { name: 'ORION Admin', email: 'admin@orion.demo', passwordHash, role: 'admin' },
    { name: 'Priya Sharma', email: 'priya@orion.demo', passwordHash, role: 'manager' },
    { name: 'Arjun Mehta', email: 'arjun@orion.demo', passwordHash, role: 'manager' },
    { name: 'Aarav Patel', email: 'aarav@orion.demo', passwordHash, role: 'employee' },
    { name: 'Rohan Desai', email: 'rohan@orion.demo', passwordHash, role: 'employee' },
    { name: 'Divya Iyer', email: 'divya@orion.demo', passwordHash, role: 'employee' },
  ]);
  const [admin, manager1, manager2] = users;
  console.log(`Users created: ${users.length}`);

  const employees = await Employee.insertMany(
    EMPLOYEES.map((e) => ({ ...e, managerId: e.team === 'Frontend' ? manager2._id : manager1._id }))
  );
  console.log(`Employees created: ${employees.length}`);

  // NEXUS: clients, then teams (teamId is synced onto employees).
  const clients = await Client.insertMany(CLIENTS);
  const clientByName = Object.fromEntries(clients.map((c) => [c.name, c._id]));
  console.log(`Clients created: ${clients.length}`);

  const employeeByName = Object.fromEntries(employees.map((e) => [e.name, e]));
  const teams = [];
  for (const spec of TEAMS) {
    const members = employees.filter((e) => EMPLOYEE_TEAM[e.name] === spec.name);
    const team = await Team.create({
      name: spec.name,
      description: spec.description,
      lead: employeeByName[spec.leadName]._id,
      members: members.map((m) => m._id),
    });
    teams.push(team);
    await Employee.updateMany(
      { _id: { $in: members.map((m) => m._id) } },
      { $set: { teamId: team._id } }
    );
  }
  console.log(`Teams created: ${teams.length}`);

  // Link the three employee users to their Employee records.
  await User.updateOne({ email: 'aarav@orion.demo' }, { employeeId: employees[0]._id });
  await User.updateOne({ email: 'rohan@orion.demo' }, { employeeId: employees[2]._id });
  await User.updateOne({ email: 'divya@orion.demo' }, { employeeId: employees[7]._id });
  await User.updateOne({ email: 'priya@orion.demo' }, { employeeId: employees[9]._id });
  await User.updateOne({ email: 'arjun@orion.demo' }, { employeeId: employees[10]._id });

  const rand = mulberry32(7);
  let taskCount = 0;
  let decisionCount = 0;
  let milestoneCount = 0;

  for (let i = 0; i < DETAILED_PROJECTS.length; i++) {
    const spec = DETAILED_PROJECTS[i];
    const manager = i % 2 === 0 ? manager1 : manager2;
    const start = daysAgo(300 - i * 22);
    const plannedDays = 45 + Math.floor(rand() * 45);
    const plannedEnd = new Date(start);
    plannedEnd.setDate(plannedEnd.getDate() + plannedDays);
    const closed = spec.status === 'completed' || spec.status === 'delayed';
    const team = employees.slice(0, spec.teamSize).map((e) => e._id);

    const project = await Project.create({
      name: spec.name,
      description: `Demo project: ${spec.name}. Seeded history for ORION Phase 1.`,
      managerId: manager._id,
      clientId: PROJECT_CLIENT[spec.name] ? clientByName[PROJECT_CLIENT[spec.name]] : null,
      team,
      status: spec.status,
      priority: pick(rand, ['medium', 'high', 'medium', 'low']),
      startDate: start,
      plannedEndDate: plannedEnd,
      actualEndDate: closed ? new Date(plannedEnd.getTime() + (spec.status === 'delayed' ? 12 : -4) * 86400000) : null,
      progress: spec.status === 'completed' ? 100 : 35 + Math.floor(rand() * 50),
      scopeChanges: spec.scopeChanges,
      delayReason: spec.delayReason,
    });

    // NEXUS: 3 milestones per detailed project. Completed projects have
    // all 3 completed; live/delayed ones have the first done, the second
    // in progress and the third planned. One milestone is deliberately
    // overdue (Customer Support Dashboard, "Core build", target 10 days
    // ago, still in progress) so the tracker shows an overdue case.
    const milestoneSpecs = [
      { title: 'Requirements & design signed off', days: 15, order: 1 },
      { title: 'Core build complete', days: Math.round(plannedDays * 0.6), order: 2 },
      { title: 'UAT & go-live', days: plannedDays, order: 3 },
    ];
    const milestones = [];
    for (let m = 0; m < milestoneSpecs.length; m++) {
      const ms = milestoneSpecs[m];
      const target = new Date(start);
      target.setDate(target.getDate() + ms.days);
      let status = 'planned';
      if (spec.status === 'completed') status = 'completed';
      else if (m === 0) status = 'completed';
      else if (m === 1) status = 'in-progress';
      if (spec.name === 'Customer Support Dashboard' && m === 1) {
        target.setTime(Date.now() - 10 * 86400000); // overdue, still in progress
      } else if (spec.status !== 'completed' && m === 1) {
        // Live projects are seeded history, so their planned end dates
        // are in the past — a future target keeps this milestone
        // in-progress rather than (wrongly) overdue.
        target.setTime(Date.now() + 7 * 86400000);
      } else if (spec.status !== 'completed' && m === 2) {
        target.setTime(Date.now() + 21 * 86400000);
      }
      milestones.push(await Milestone.create({
        projectId: project._id,
        title: ms.title,
        description: `${ms.title} — ${spec.name}.`,
        targetDate: target,
        status,
        order: ms.order,
        completedAt: status === 'completed' ? new Date(target) : null,
      }));
    }
    milestoneCount += milestones.length;

    const tasks = spec.tasks.map((title, t) => {
      const done = spec.status === 'completed' || t < Math.floor(spec.tasks.length * 0.6);
      const due = new Date(start);
      due.setDate(due.getDate() + 10 + t * 8);
      return {
        projectId: project._id,
        title,
        milestoneId: milestones[t % milestones.length]._id,
        assignedTo: team[t % team.length],
        status: done ? 'done' : pick(rand, ['todo', 'in-progress', 'in-progress', 'blocked']),
        priority: pick(rand, ['low', 'medium', 'high']),
        dueDate: due,
        estimatedHours: 8 + Math.floor(rand() * 24),
        actualHours: done ? 8 + Math.floor(rand() * 24) : 0,
      };
    });
    await Task.insertMany(tasks);
    taskCount += tasks.length;

    const decisions = spec.decisions.map((d, k) => ({
      projectId: project._id,
      title: d.title,
      description: `Seeded decision for ${spec.name}.`,
      reason: d.reason,
      alternativesConsidered: ['Do nothing', 'Wait for the next sprint'],
      decidedBy: manager._id,
      approvedBy: admin._id,
      date: new Date(start.getTime() + (15 + k * 20) * 86400000),
      category: d.category,
      outcome: d.outcome,
      outcomeNotes: d.outcome === 'pending' ? '' : 'Outcome recorded when the project closed.',
    }));
    await Decision.insertMany(decisions);
    decisionCount += decisions.length;
  }
  console.log(`Detailed projects created: ${DETAILED_PROJECTS.length}`);
  console.log(`Tasks created: ${taskCount}`);
  console.log(`Milestones created: ${milestoneCount}`);
  console.log(`Decisions created: ${decisionCount}`);

  // 48 lightweight historical projects (ML training data for Phase 5).
  const history = generateHistory(42);
  const managers = [manager1._id, manager2._id];
  await Project.insertMany(
    history.map((h, i) => ({
      ...h,
      description: 'Historical project (seeded for ML training).',
      managerId: managers[i % 2],
      team: [],
    }))
  );
  console.log(`Historical projects created: ${history.length}`);
  console.log('Seed complete. Demo logins (password: orion123): admin@orion.demo, priya@orion.demo, arjun@orion.demo');
}

if (require.main === module) {
  seed()
    .then(() => mongoose.disconnect())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed failed:', err.message);
      mongoose.disconnect().finally(() => process.exit(1));
    });
}

module.exports = { generateHistory, seed };
