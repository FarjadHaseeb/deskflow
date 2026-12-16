// Seed: two tenants (Acme, Globex), each with 1 admin, 2 agents, 2 customers
// and 5 tickets. Run inside Docker:  docker compose exec api npm run seed
// WARNING: wipes the deskflow database first.
const mongoose = require('mongoose');
const { connectMongo } = require('../src/infra/mongo');
const { withTenant } = require('../src/context/tenantContext');
const { hashPassword } = require('../src/services/authService');
const Tenant = require('../src/models/Tenant');
const User = require('../src/models/User');
const Ticket = require('../src/models/Ticket');
const Counter = require('../src/models/Counter');
const Comment = require('../src/models/Comment');
const RefreshToken = require('../src/models/RefreshToken');
const AuditLog = require('../src/models/AuditLog');
const Notification = require('../src/models/Notification');

const PASSWORD = 'Password123!';

const TENANTS = [
  {
    name: 'Acme Corporation', slug: 'acme', domain: 'acme.test',
    tickets: [
      ['Cannot log in to dashboard', 'Login page keeps spinning after I submit.', 'high', 'open', 0, null],
      ['Invoice shows wrong amount', 'Invoice #1043 charges twice for the same plan.', 'medium', 'in_progress', 0, 0],
      ['Feature request: dark mode', 'Please add a dark theme to the portal.', 'low', 'open', 1, null],
      ['Password reset email not received', 'No reset email arrives, checked spam too.', 'high', 'resolved', 1, 1],
      ['Export to CSV fails', 'Export button returns an error for large reports.', 'medium', 'closed', 0, 0],
    ],
  },
  {
    name: 'Globex Inc', slug: 'globex', domain: 'globex.test',
    tickets: [
      ['Mobile app crashes on start', 'App closes right after the splash screen.', 'high', 'open', 0, null],
      ['Change billing address', 'We moved offices and need a new address on invoices.', 'low', 'open', 1, null],
      ['API rate limit too low', 'Our integration gets 429 errors during sync.', 'medium', 'in_progress', 1, 0],
      ['Two-factor codes delayed', 'SMS codes arrive after they expire.', 'high', 'resolved', 0, 1],
      ['Report totals do not match', 'Monthly report totals differ from the dashboard.', 'medium', 'closed', 0, 1],
    ],
  },
];

async function seedTenant(spec, passwordHash) {
  const tenant = await Tenant.create({ name: spec.name, slug: spec.slug });
  const short = spec.slug[0].toUpperCase() + spec.slug.slice(1);

  // Everything inside withTenant: the plugin stamps tenantId on every document.
  return withTenant(tenant._id, async () => {
    const make = (name, email, role) => User.create({ name, email: `${email}@${spec.domain}`, role, passwordHash });
    const admin = await make(`${short} Admin`, 'admin', 'admin');
    const agents = [await make(`${short} Agent One`, 'agent1', 'agent'), await make(`${short} Agent Two`, 'agent2', 'agent')];
    const customers = [await make(`${short} Customer One`, 'customer1', 'customer'), await make(`${short} Customer Two`, 'customer2', 'customer')];

    for (const [title, description, priority, status, customerIdx, agentIdx] of spec.tickets) {
      await Ticket.create({
        number: await Counter.next('ticket'),
        title, description, priority, status,
        createdBy: customers[customerIdx]._id,
        assignee: agentIdx === null ? null : agents[agentIdx]._id,
      });
    }
    return { tenant, users: [admin, ...agents, ...customers] };
  });
}

async function main() {
  await connectMongo();
  await mongoose.connection.dropDatabase();
  // Recreate indexes (unique ticket number per tenant, unique eventId, ...).
  for (const model of [Tenant, User, Ticket, Counter, Comment, RefreshToken, AuditLog, Notification]) {
    await model.createIndexes();
  }

  const passwordHash = await hashPassword(PASSWORD);
  for (const spec of TENANTS) {
    const { tenant, users } = await seedTenant(spec, passwordHash);
    console.log(`\nTenant ${tenant.name} (slug: ${tenant.slug}, id: ${tenant._id})`);
    console.table(users.map((u) => ({ role: u.role, name: u.name, email: u.email })));
  }
  console.log(`\nAll users have the password: ${PASSWORD}`);
  console.log('Each tenant has 5 tickets. Seed complete.');
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('Seed failed:', err);
  await mongoose.disconnect();
  process.exit(1);
});
