const mongoose = require('mongoose');
const config = require('../config');
const logger = require('../utils/logger');

async function connectMongo() {
  await mongoose.connect(config.mongoUrl, { serverSelectionTimeoutMS: 5000 });
  logger.info('MongoDB connected');
}

module.exports = { connectMongo, mongoose };
