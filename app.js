const path = require('path');
const express = require('express');
const cors = require('cors');
const routes = require('./routes');
const { HTTP_STATUS, UPLOAD_DIRS } = require('./config/constants');
const { sendSuccess, sendError } = require('./utils/response');

const app = express();

// Core middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static uploaded images
app.use(`/${UPLOAD_DIRS.ROOT}`, express.static(path.join(__dirname, UPLOAD_DIRS.ROOT)));

// API routes
app.use('/api', routes);

// Health check route
app.get('/health', (req, res) => {
  return sendSuccess(res, {
    statusCode: HTTP_STATUS.OK,
    message: 'Server is running',
    data: { status: 'ok' },
  });
});

// 404 handler
app.use((req, res) => {
  return sendError(res, {
    statusCode: HTTP_STATUS.NOT_FOUND,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

// Global error handler
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return sendError(res, { statusCode: HTTP_STATUS.BAD_REQUEST, message: 'Invalid JSON payload' });
  }
  console.error('Unhandled error:', err);
  return sendError(res, {
    statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
    message: 'Internal server error',
  });
});

module.exports = app;
