const path = require('path');
const CADService = require('../services/CADService');

class ModelController {
  /**
   * Handles file upload and STEP-to-GLB conversion.
   */
  async uploadAndConvert(req, res, next) {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
      }

      const stepFilePath = req.file.path;
      const originalName = req.file.originalname;
      const baseName = path.basename(req.file.filename, path.extname(req.file.filename));

      const result = await CADService.convertStepToGlb(stepFilePath, originalName, baseName);
      
      res.json({
        success: true,
        ...result
      });
    } catch (error) {
      error.details = error.message;
      error.message = 'CAD to GLB Conversion failed';
      next(error);
    }
  }

  /**
   * Handles 2D projection export with overlay.
   */
  async export2D(req, res, next) {
    try {
      const { id, originalName, cameraDirection, cameraUp, modelTransform, annotations, noSegLabels } = req.body;

      if (!id || !cameraDirection || !cameraUp || !modelTransform) {
        return res.status(400).json({ error: 'Missing required 2D export parameters' });
      }

      const result = await CADService.export2D({
        id,
        originalName,
        cameraDirection,
        cameraUp,
        modelTransform,
        annotations,
        noSegLabels
      });

      res.json(result);
    } catch (error) {
      error.message = '2D HLR projection failed';
      next(error);
    }
  }
}

module.exports = new ModelController();
