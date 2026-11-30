// All backend calls in one place (plan §3: src/services/api.js).
// Base URL comes from VITE_API_URL; in development it is empty and the
// Vite dev server proxies /api to the Express backend on :5000.
const API_URL = import.meta.env.VITE_API_URL || '/api';

function getToken() {
  return localStorage.getItem('orion_token');
}

async function request(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth && getToken()) headers.Authorization = `Bearer ${getToken()}`;
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data.data;
}

export const api = {
  // Auth (Phase 1: POST /api/auth/register, /login, GET /me)
  register: (payload) => request('/auth/register', { method: 'POST', body: payload, auth: false }),
  login: (payload) => request('/auth/login', { method: 'POST', body: payload, auth: false }),
  me: () => request('/auth/me'),

  // Dashboard (Phase 2)
  dashboardSummary: () => request('/dashboard/summary'),

  // Projects
  listProjects: (status) => request(`/projects${status ? `?status=${status}` : ''}`),
  getProject: (id) => request(`/projects/${id}`),
  getProjectTimeline: (id) => request(`/projects/${id}/timeline`),
  createProject: (payload) => request('/projects', { method: 'POST', body: payload }),
  updateProject: (id, payload) => request(`/projects/${id}`, { method: 'PUT', body: payload }),
  deleteProject: (id) => request(`/projects/${id}`, { method: 'DELETE' }),

  // Tasks
  listTasks: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/tasks${q ? `?${q}` : ''}`);
  },
  createTask: (payload) => request('/tasks', { method: 'POST', body: payload }),
  updateTask: (id, payload) => request(`/tasks/${id}`, { method: 'PUT', body: payload }),
  deleteTask: (id) => request(`/tasks/${id}`, { method: 'DELETE' }),

  // Employees (list includes openTasks workload per person)
  listEmployees: () => request('/employees'),
  createEmployee: (payload) => request('/employees', { method: 'POST', body: payload }),
  updateEmployee: (id, payload) => request(`/employees/${id}`, { method: 'PUT', body: payload }),
  deleteEmployee: (id) => request(`/employees/${id}`, { method: 'DELETE' }),

  // NEXUS — Clients (portfolio numbers included in list and detail).
  listClients: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/clients${q ? `?${q}` : ''}`);
  },
  getClient: (id) => request(`/clients/${id}`),
  createClient: (payload) => request('/clients', { method: 'POST', body: payload }),
  updateClient: (id, payload) => request(`/clients/${id}`, { method: 'PUT', body: payload }),
  deleteClient: (id) => request(`/clients/${id}`, { method: 'DELETE' }),

  // NEXUS — Milestones (tracker summary rides on the by-project call).
  listMilestones: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/milestones${q ? `?${q}` : ''}`);
  },
  getProjectMilestones: (projectId) => request(`/milestones/project/${projectId}`),
  getMilestoneTracker: (projectId) => request(`/milestones/project/${projectId}/tracker`),
  createMilestone: (payload) => request('/milestones', { method: 'POST', body: payload }),
  updateMilestone: (id, payload) => request(`/milestones/${id}`, { method: 'PUT', body: payload }),
  deleteMilestone: (id) => request(`/milestones/${id}`, { method: 'DELETE' }),

  // NEXUS — Teams (members carry open-task workload; detail adds capacity).
  listTeams: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/teams${q ? `?${q}` : ''}`);
  },
  getTeam: (id) => request(`/teams/${id}`),
  createTeam: (payload) => request('/teams', { method: 'POST', body: payload }),
  updateTeam: (id, payload) => request(`/teams/${id}`, { method: 'PUT', body: payload }),
  deleteTeam: (id) => request(`/teams/${id}`, { method: 'DELETE' }),
  addTeamMember: (teamId, employeeId) =>
    request(`/teams/${teamId}/members`, { method: 'POST', body: { employeeId } }),
  removeTeamMember: (teamId, employeeId) =>
    request(`/teams/${teamId}/members/${employeeId}`, { method: 'DELETE' }),

  // Users — approver picker for the decision form (Phase 3).
  listUsers: () => request('/auth/users'),

  // Decisions — CONTINUUM (Phase 3): search, similar cases, closure flow.
  listDecisions: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/decisions${q ? `?${q}` : ''}`);
  },
  searchDecisions: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/decisions/search${q ? `?${q}` : ''}`);
  },
  // Same search, but with the ranking metadata (`searchMode`, `count`)
  // the search page shows. `request` only returns `data`, so this uses
  // a raw fetch and returns the full `{ data, meta }` payload.
  searchDecisionsWithMeta: async (params = {}) => {
    const q = new URLSearchParams(params).toString();
    const headers = { 'Content-Type': 'application/json' };
    if (getToken()) headers.Authorization = `Bearer ${getToken()}`;
    const res = await fetch(`${API_URL}/decisions/search${q ? `?${q}` : ''}`, { headers });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload.success === false) {
      throw new Error(payload.message || `Request failed (${res.status})`);
    }
    return { results: payload.data || [], meta: payload.meta || { count: 0, searchMode: 'none' } };
  },
  getDecision: (id) => request(`/decisions/${id}`),
  createDecision: (payload) => request('/decisions', { method: 'POST', body: payload }),
  updateDecision: (id, payload) => request(`/decisions/${id}`, { method: 'PUT', body: payload }),
  deleteDecision: (id) => request(`/decisions/${id}`, { method: 'DELETE' }),
  similarDecisions: (projectId) => request(`/decisions/similar/${projectId}`),
  closureDecisions: (projectId) => request(`/decisions/closure/${projectId}`),

  // INSIGHT (Phase 4) — Python/Pandas analysis, proxied by the Node API.
  insightDelayCauses: () => request('/insight/delay-causes'),
  insightPerformance: () => request('/insight/performance'),
  insightResources: () => request('/insight/resources'),
  insightProject: (id) => request(`/insight/project/${id}`),

  // FORECAST (Phase 5) — prediction, history and accuracy.
  predictProject: (id) => request(`/forecast/predict/${id}`, { method: 'POST', body: {} }),
  forecastHistory: (id) => request(`/forecast/history/${id}`),
  forecastAccuracy: () => request('/forecast/accuracy'),
  forecastModels: () => request('/forecast/models'),

  // DECISION STUDIO (Phase 6) — AI assistant + scenario simulator.
  studioAsk: (projectId, question) =>
    request('/studio/ask', { method: 'POST', body: { projectId, question } }),
  studioRecommendations: (projectId) => request(`/studio/recommendations/${projectId}`),
  studioSimulate: (projectId, overrides) =>
    request('/studio/simulate', { method: 'POST', body: { projectId, ...overrides } }),
};

export default api;
