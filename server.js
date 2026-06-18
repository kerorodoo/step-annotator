const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const apiRoutes = require('./src/routes/apiRoutes');
const errorHandler = require('./src/middleware/errorHandler');

const app = express();
const PORT = process.env.PORT || 5000;

// Set up directory paths
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const MODELS_DIR = path.join(__dirname, 'public', 'models');
const ANNOTATIONS_DIR = path.join(__dirname, 'annotations');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Ensure directories exist
[UPLOADS_DIR, MODELS_DIR, ANNOTATIONS_DIR, PUBLIC_DIR].forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// Middlewares
app.use(cors());
app.use(express.json());

// Disable HTML caching so new builds always get served fresh
app.use((req, res, next) => {
  if (req.path === '/' || req.path.endsWith('.html')) {
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
  }
  next();
});

// Static assets
app.use(express.static(path.join(__dirname, 'client', 'dist')));
app.use('/models', express.static(path.join(__dirname, 'public', 'models')));

// API Routes
app.use('/api', apiRoutes);

// Error Handling Middleware
app.use(errorHandler);

// Start server
app.listen(PORT, () => {
  console.log(`Node.js backend server running on port ${PORT}`);
});
