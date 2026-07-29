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

    // --- Enrich annotations with face fingerprints ---
    const facesPath = path.join(MODELS_DIR, `${id}_faces.json`);
    let enrichedAnnotations = annotations;

    if (fs.existsSync(facesPath)) {
      try {
        const facesData = JSON.parse(await fs.promises.readFile(facesPath, 'utf8'));
        const faceMap = new Map(facesData.map(f => [f.faceId, f]));

        enrichedAnnotations = annotations.map(ann => {
          if (ann.faceIds && Array.isArray(ann.faceIds)) {
            const fingerprints = [];
            for (const fid of ann.faceIds) {
              const f = faceMap.get(fid);
              if (f) {
                fingerprints.push({
                  faceId: fid,
                  center: f.center,
                  normal: f.normal,
                  area: f.area
                });
              }
            }
            return { ...ann, fingerprints };
          }
          return ann;
        });
      } catch (err) {
        console.warn('Warning: Failed to enrich fingerprints:', err);
      }
    }

    const payload = {
      id,
      originalName,
      exportedAt: new Date().toISOString(),
      annotations: enrichedAnnotations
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
    const payload = JSON.parse(data);

    // --- Perform Topological Geometric Healing ---
    const facesPath = path.join(MODELS_DIR, `${id}_faces.json`);
    if (fs.existsSync(facesPath) && payload.annotations) {
      try {
        const currentFaces = JSON.parse(await fs.promises.readFile(facesPath, 'utf8'));
        let healCount = 0;

        payload.annotations = payload.annotations.map(ann => {
          if (ann.fingerprints && Array.isArray(ann.fingerprints) && ann.fingerprints.length > 0) {
            const healedFaceIds = [];

            for (const fp of ann.fingerprints) {
              let bestFaceId = fp.faceId; // fallback
              let minCost = Infinity;

              for (const f of currentFaces) {
                // 1. Center Distance (Euclidean)
                const dCenter = Math.sqrt(
                  Math.pow(fp.center[0] - f.center[0], 2) +
                  Math.pow(fp.center[1] - f.center[1], 2) +
                  Math.pow(fp.center[2] - f.center[2], 2)
                );

                // 2. Normal Alignment (Dot Product)
                const dotNormal = fp.normal[0] * f.normal[0] + fp.normal[1] * f.normal[1] + fp.normal[2] * f.normal[2];
                const dNormal = 1.0 - dotNormal;

                // 3. Relative Area Deviation
                const dArea = Math.abs(fp.area - f.area) / (Math.max(fp.area, f.area) + 1e-6);

                // 4. Weighted Combined Cost
                const cost = dCenter + 15.0 * dNormal + 8.0 * dArea;

                if (cost < minCost) {
                  minCost = cost;
                  bestFaceId = f.faceId;
                }
              }

              // Healing threshold limit
              if (minCost < 3.0) {
                if (bestFaceId !== fp.faceId) {
                  healCount++;
                }
                healedFaceIds.push(bestFaceId);
              } else {
                healedFaceIds.push(fp.faceId);
              }
            }
            return { ...ann, faceIds: healedFaceIds };
          }
          return ann;
        });

        if (healCount > 0) {
          console.log(`[Topological Healing] Successfully aligned ${healCount} shifted Face IDs!`);
        }
      } catch (err) {
        console.warn('Warning: Topological Healing failed:', err);
      }
    }

    return payload;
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
