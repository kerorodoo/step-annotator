const path = require('path');
const fs = require('fs');

const ANNOTATIONS_DIR = path.join(__dirname, '..', '..', 'annotations');
const MODELS_DIR = path.join(__dirname, '..', '..', 'public', 'models');

class AnnotationService {
  /**
   * Saves annotations to file.
   */
  async saveAnnotations(id, originalName, annotations) {
    const jsonFilename = `${id}_annotations.json`;
    const jsonFilePath = path.join(ANNOTATIONS_DIR, jsonFilename);

    const payload = {
      id,
      originalName,
      exportedAt: new Date().toISOString(),
      annotations
    };

    await fs.promises.writeFile(jsonFilePath, JSON.stringify(payload, null, 2), 'utf8');
    return {
      filename: jsonFilename,
      path: jsonFilePath
    };
  }

  /**
   * Fetches annotations by model ID.
   */
  async getAnnotations(id) {
    const jsonFilePath = path.join(ANNOTATIONS_DIR, `${id}_annotations.json`);

    if (!fs.existsSync(jsonFilePath)) {
      throw new Error('Annotations not found');
    }

    const data = await fs.promises.readFile(jsonFilePath, 'utf8');
    return JSON.parse(data);
  }

  /**
   * Lists all converted models and enriches them with originalName if found in annotations.
   */
  async listModels() {
    const files = await fs.promises.readdir(MODELS_DIR);
    const glbFiles = files.filter(file => file.toLowerCase().endsWith('.glb'));

    const models = await Promise.all(glbFiles.map(async (file) => {
      const id = path.basename(file, '.glb');
      const originalName = await this._getOriginalNameForModel(id);

      return {
        id,
        originalName,
        glbUrl: `/models/${file}`,
        facesUrl: `/models/${id}_faces.json`,
      };
    }));

    return models;
  }

  /**
   * Tries to find the original file name in annotations, otherwise formats fallback.
   */
  async _getOriginalNameForModel(id) {
    const annPath = path.join(ANNOTATIONS_DIR, `${id}_annotations.json`);
    if (fs.existsSync(annPath)) {
      try {
        const annContent = await fs.promises.readFile(annPath, 'utf8');
        const annJson = JSON.parse(annContent);
        if (annJson.originalName) {
          return annJson.originalName;
        }
      } catch (_) {}
    }

    if (id.startsWith('stepFile-')) {
      return `CAD-Model-${id.split('-')[1] || id}.step`;
    }
    return id;
  }
}

module.exports = new AnnotationService();
