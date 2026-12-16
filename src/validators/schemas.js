// All request schemas (zod). Bodies are strict: unknown keys such as "tenantId"
// are rejected with 400, so the tenant can never be supplied by the client.
const { z } = require('zod');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id');
const email = z.string().trim().toLowerCase().pipe(z.email('Must be a valid email'));
const password = z.string().min(8, 'Password must be at least 8 characters').max(100);
const priority = z.enum(['low', 'medium', 'high']);
const status = z.enum(['open', 'in_progress', 'resolved', 'closed']);

const idParams = z.object({ id: objectId });

const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
};

module.exports = {
  idParams,

  // POST /tenants (company sign-up)
  registerTenant: z.strictObject({
    companyName: z.string().trim().min(2).max(100),
    slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,40}$/, 'Use 2-40 lowercase letters, digits or dashes'),
    adminName: z.string().trim().min(2).max(100),
    email,
    password,
  }),
  updateTenant: z.strictObject({ name: z.string().trim().min(2).max(100) }),

  login: z.strictObject({
    tenant: z.string().trim().toLowerCase().min(1, 'Tenant slug is required'),
    email,
    password: z.string().min(1, 'Password is required'),
  }),
  refresh: z.strictObject({ refreshToken: z.string().min(1) }),

  createUser: z.strictObject({
    name: z.string().trim().min(2).max(100),
    email,
    password,
    role: z.enum(['admin', 'agent', 'customer']),
  }),
  updateUser: z.strictObject({
    name: z.string().trim().min(2).max(100).optional(),
    role: z.enum(['admin', 'agent', 'customer']).optional(),
  }),
  listUsers: z.object({ role: z.enum(['admin', 'agent', 'customer']).optional(), ...pagination }),

  createTicket: z.strictObject({
    title: z.string().trim().min(3).max(200),
    description: z.string().trim().min(1).max(5000),
    priority: priority.default('medium'),
  }),
  updateTicket: z.strictObject({
    title: z.string().trim().min(3).max(200).optional(),
    description: z.string().trim().min(1).max(5000).optional(),
    priority: priority.optional(),
    assignee: objectId.nullable().optional(),
  }),
  changeStatus: z.strictObject({ status }),
  listTickets: z.object({
    status: status.optional(),
    priority: priority.optional(),
    assignee: objectId.optional(),
    ...pagination,
  }),

  createComment: z.strictObject({ body: z.string().trim().min(1).max(5000) }),
  listAudit: z.object({ type: z.string().optional(), ticketId: objectId.optional(), ...pagination }),
};
