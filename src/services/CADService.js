const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { promisify } = require('util');

const execAsync = promisify(exec);

const UPLOADS_DIR = path.join(__dirname, '..', '..', 'uploads');
const MODELS_DIR = path.join(__dirname, '..', '..', 'public', 'models');
const PYTHON_EXEC = path.join(__dirname, '..', '..', 'venv', 'bin', 'python');

class CADService {
  /**
   * Converts a STEP file to GLB.
   */
  async convertStepToGlb(stepFilePath, originalName, baseName) {
    const glbFilename = `${baseName}.glb`;
    const glbFilePath = path.join(MODELS_DIR, glbFilename);
    const converterScript = path.join(__dirname, '..', '..', 'convert.py');

    const command = `"${PYTHON_EXEC}" "${converterScript}" "${stepFilePath}" "${glbFilePath}"`;
    
    console.log(`Converting ${originalName} to GLB -> ${glbFilePath}`);
    const { stdout, stderr } = await execAsync(command);
    console.log(`Conversion stdout: ${stdout}`);

    if (!fs.existsSync(glbFilePath)) {
      throw new Error(stderr || 'GLB file was not created by the converter');
    }

    return {
      glbUrl: `/models/${glbFilename}`,
      facesUrl: `/models/${baseName}_faces.json`,
      originalName,
      id: baseName
    };
  }

  /**
   * Runs the 2D CAD projection and annotation overlay.
   */
  async export2D(params) {
    const { id, originalName, cameraDirection, cameraUp, modelTransform, annotations, noSegLabels } = params;
    const stepFilePath = this._findStepFile(id);

    if (!stepFilePath) {
      console.log(`Original STEP file not found for ${id}, triggering client fallback.`);
      return { success: false, fallback: true };
    }

    const tempAnnPath = path.join(os.tmpdir(), `${id}_export_ann.json`);
    await fs.promises.writeFile(tempAnnPath, JSON.stringify({ id, originalName, annotations }, null, 2));

    try {
      const paths = this._generateTempOutputPaths(id);
      const command = this._buildExportCommand(stepFilePath, cameraDirection, cameraUp, modelTransform, tempAnnPath, paths, noSegLabels);

      const { stdout } = await execAsync(command);
      console.log(`Export 2D script stdout: ${stdout}`);

      const updatedAnnotations = await this._readUpdatedAnnotations(tempAnnPath, annotations);
      const result = await this._readImagesAndCleanup(paths, updatedAnnotations);

      // --- Generate GNN label mapping & Attach original STEP file ---
      const gnnLabels = {};
      try {
        const configPath = path.join(__dirname, '..', '..', 'class_config.json');
        let classConfigs = [];
        if (fs.existsSync(configPath)) {
          const configContent = await fs.promises.readFile(configPath, 'utf8');
          classConfigs = JSON.parse(configContent).classes || [];
        }

        const facesPath = path.join(MODELS_DIR, `${id}_faces.json`);
        if (fs.existsSync(facesPath)) {
          const facesData = JSON.parse(await fs.promises.readFile(facesPath, 'utf8'));
          
          // Default all faces to 0
          for (const f of facesData) {
            gnnLabels[f.faceId] = 0;
          }

          // Populate based on annotations & gnn_index configuration
          for (const ann of updatedAnnotations) {
            const classValue = (ann.label || '').toLowerCase();
            const classConf = classConfigs.find(c => (c.value || '').toLowerCase() === classValue);
            const gnnIdx = (classConf && classConf.gnn_index !== undefined) ? classConf.gnn_index : 0;

            if (ann.faceIds && Array.isArray(ann.faceIds)) {
              for (const fid of ann.faceIds) {
                if (gnnLabels[fid] !== undefined) {
                  gnnLabels[fid] = gnnIdx;
                }
              }
            }
          }
        }
      } catch (err) {
        console.warn('Warning: Failed to generate GNN labels:', err);
      }

      let stepFileBase64 = null;
      try {
        if (fs.existsSync(stepFilePath)) {
          stepFileBase64 = (await fs.promises.readFile(stepFilePath)).toString('base64');
        }
      } catch (err) {
        console.warn('Warning: Failed to read step file as Base64:', err);
      }

      return {
        success: true,
        ...result,
        stepFileBase64,
        gnnLabels
      };
    } finally {
      if (fs.existsSync(tempAnnPath)) {
        await fs.promises.unlink(tempAnnPath);
      }
    }
  }

  /**
   * Locates raw STEP file in the uploads directory (case-insensitive extension)
   */
  _findStepFile(id) {
    const extensions = ['.stp', '.step', '.STP', '.STEP'];
    for (const ext of extensions) {
      const testPath = path.join(UPLOADS_DIR, `${id}${ext}`);
      if (fs.existsSync(testPath)) {
        return testPath;
      }
    }
    return null;
  }

  _generateTempOutputPaths(id) {
    return {
      outCadPath: path.join(os.tmpdir(), `${id}_2d_cad.png`),
      outAnnotatedPath: path.join(os.tmpdir(), `${id}_2d_annotated.png`),
      outSegPath: path.join(os.tmpdir(), `${id}_2d_segmentation.png`)
    };
  }

  _buildExportCommand(stepFilePath, cameraDirection, cameraUp, modelTransform, tempAnnPath, paths, noSegLabels) {
    const scriptPath = path.join(__dirname, '..', '..', 'export_2d.py');
    const { position, scale } = modelTransform;
    const posStr = position.join(',');
    const scaleStr = scale.toString();
    const camDirStr = cameraDirection.join(',');
    const camUpStr = cameraUp.join(',');
    const noSegLabelsStr = noSegLabels === false ? 'false' : 'true';

    return `"${PYTHON_EXEC}" "${scriptPath}" "${stepFilePath}" "${camDirStr}" "${camUpStr}" "${posStr}" "${scaleStr}" "${tempAnnPath}" "${paths.outCadPath}" "${paths.outAnnotatedPath}" "${paths.outSegPath}" "${noSegLabelsStr}"`;
  }

  async _readUpdatedAnnotations(tempAnnPath, fallbackAnnotations) {
    if (fs.existsSync(tempAnnPath)) {
      try {
        const content = await fs.promises.readFile(tempAnnPath, 'utf8');
        const parsed = JSON.parse(content);
        if (parsed && parsed.annotations) {
          return parsed.annotations;
        }
      } catch (err) {
        console.warn(`Warning: Failed to read updated annotations: ${err}`);
      }
    }
    return fallbackAnnotations;
  }

  async _readImagesAndCleanup(paths, annotations) {
    const { outCadPath, outAnnotatedPath, outSegPath } = paths;
    if (!fs.existsSync(outCadPath) || !fs.existsSync(outAnnotatedPath) || !fs.existsSync(outSegPath)) {
      throw new Error('Images were not created by the projection kernel');
    }

    const cadBase64 = (await fs.promises.readFile(outCadPath)).toString('base64');
    const annotatedBase64 = (await fs.promises.readFile(outAnnotatedPath)).toString('base64');
    const segBase64 = (await fs.promises.readFile(outSegPath)).toString('base64');

    // Clean up
    await Promise.all([
      fs.promises.unlink(outCadPath),
      fs.promises.unlink(outAnnotatedPath),
      fs.promises.unlink(outSegPath)
    ]);

    return {
      cadDataUrl: `data:image/png;base64,${cadBase64}`,
      annotatedDataUrl: `data:image/png;base64,${annotatedBase64}`,
      segDataUrl: `data:image/png;base64,${segBase64}`,
      annotations
    };
  }
}

module.exports = new CADService();
