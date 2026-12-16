// Builds the Express app (no listening here, so scripts/tests can reuse it).
const path = require('node:path');
const express = require('express');
const requestLogger = require('./middleware/requestLogger');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const health = require('./controllers/healthController');
const apiRoutes = require('./routes');

const app = express();
app.disable('x-powered-by');

app.use(requestLogger); // correlation id + one log line per request
app.use(express.json({ limit: '100kb' })); // bad JSON -> errorHandler -> 400 INVALID_JSON
app.use(express.static(path.join(__dirname, '..', 'public'))); // socket test page

app.get('/health/live', health.live);
app.get('/health/ready', health.ready);
app.use('/api/v1', apiRoutes);

app.use(notFound); // unknown routes use the same error format
app.use(errorHandler);

module.exports = app;
