// All /api/v1 routes in one place, so the API surface and its rules
// (who may call what, which schema validates it) are easy to read.
const { Router } = require('express');
const s = require('../validators/schemas');
const validate = require('../middleware/validate');
const loginRateLimit = require('../middleware/loginRateLimit');
const { authenticate, authorize } = require('../middleware/auth');
const auth = require('../controllers/authController');
const tenants = require('../controllers/tenantController');
const users = require('../controllers/userController');
const tickets = require('../controllers/ticketController');
const audit = require('../controllers/auditController');

const router = Router();
const id = validate({ params: s.idParams });
const staff = authorize('admin', 'agent');
const admin = authorize('admin');

// Public
router.post('/tenants', validate({ body: s.registerTenant }), auth.register);
router.post('/auth/login', loginRateLimit, validate({ body: s.login }), auth.login);
router.post('/auth/refresh', validate({ body: s.refresh }), auth.refresh);

// Everything below needs a valid access token (and runs inside the tenant context)
router.use(authenticate);

router.post('/auth/logout', validate({ body: s.refresh }), auth.logout);
router.get('/auth/me', auth.me);

router.get('/tenants/me', tenants.getMine);
router.patch('/tenants/me', admin, validate({ body: s.updateTenant }), tenants.updateMine);

router.get('/users', staff, validate({ query: s.listUsers }), users.list);
router.post('/users', admin, validate({ body: s.createUser }), users.create);
router.get('/users/:id', staff, id, users.get);
router.patch('/users/:id', admin, validate({ params: s.idParams, body: s.updateUser }), users.update);
router.delete('/users/:id', admin, id, users.remove);

router.get('/tickets', validate({ query: s.listTickets }), tickets.list);
router.post('/tickets', validate({ body: s.createTicket }), tickets.create);
router.get('/tickets/:id', id, tickets.get);
router.patch('/tickets/:id', validate({ params: s.idParams, body: s.updateTicket }), tickets.update);
router.patch('/tickets/:id/status', staff, validate({ params: s.idParams, body: s.changeStatus }), tickets.changeStatus);
router.delete('/tickets/:id', admin, id, tickets.remove);
router.get('/tickets/:id/comments', id, tickets.listComments);
router.post('/tickets/:id/comments', validate({ params: s.idParams, body: s.createComment }), tickets.addComment);

router.get('/stats', staff, tickets.stats);
router.get('/audit', admin, validate({ query: s.listAudit }), audit.list);

module.exports = router;
