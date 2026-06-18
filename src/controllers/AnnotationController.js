const AnnotationService = require('../services/AnnotationService');

class AnnotationController {
  /**
   * Saves annotations to file.
   */
  async saveAnnotations(req, res, next) {
    try {
      const { id, originalName, annotations } = req.body;

      if (!id || !annotations) {
        return res.status(400).json({ error: 'Missing required fields (id or annotations)' });
      }

      const result = await AnnotationService.saveAnnotations(id, originalName, annotations);

      res.json({
        success: true,
        ...result
      });
    } catch (error) {
      error.message = 'Failed to write annotations to server';
      next(error);
    }
  }

  /**
   * Loads annotations by ID.
   */
  async getAnnotations(req, res, next) {
    try {
      const { id } = req.params;
      const annotations = await AnnotationService.getAnnotations(id);
      res.json(annotations);
    } catch (error) {
      if (error.message === 'Annotations not found') {
        return res.status(404).json({ error: 'Annotations not found for this model' });
      }
      error.message = 'Failed to read annotations file';
      next(error);
    }
  }

  /**
   * Lists all converted models with their original names.
   */
  async listModels(req, res, next) {
    try {
      const models = await AnnotationService.listModels();
      res.json({
        success: true,
        models
      });
    } catch (error) {
      error.message = 'Failed to read models directory';
      next(error);
    }
  }
}

module.exports = new AnnotationController();
