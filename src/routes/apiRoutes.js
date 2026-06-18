const express = require('express');
const router = express.Router();

const upload = require('../middleware/upload');
const ModelController = require('../controllers/ModelController');
const AnnotationController = require('../controllers/AnnotationController');
const ConfigController = require('../controllers/ConfigController');

// Model conversion & export
router.post('/upload', upload.single('stepFile'), (req, res, next) => ModelController.uploadAndConvert(req, res, next));
router.post('/export-2d', (req, res, next) => ModelController.export2D(req, res, next));

// Annotations management
router.post('/save', (req, res, next) => AnnotationController.saveAnnotations(req, res, next));
router.get('/annotations/:id', (req, res, next) => AnnotationController.getAnnotations(req, res, next));
router.get('/models', (req, res, next) => AnnotationController.listModels(req, res, next));

// Config & i18n
router.get('/config', (req, res) => ConfigController.getConfig(req, res));
router.get('/i18n', (req, res) => ConfigController.getI18n(req, res));

module.exports = router;
