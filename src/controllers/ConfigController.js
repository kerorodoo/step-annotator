const path = require('path');
const fs = require('fs');

class ConfigController {
  /**
   * Serves dynamic class configuration.
   */
  getConfig(req, res) {
    const configPath = path.join(__dirname, '..', '..', 'class_config.json');
    if (fs.existsSync(configPath)) {
      res.sendFile(configPath);
    } else {
      res.json({
        classes: [
          { "key": "1", "value": "clip", "label": "Clip", "color": "#3b82f6" },
          { "key": "2", "value": "column", "label": "Column", "color": "#22c55e" },
          { "key": "3", "value": "rib", "label": "Rib", "color": "#eab308" },
          { "key": "4", "value": "concave", "label": "Concave", "color": "#ef4444" },
          { "key": "5", "value": "zifu", "label": "Zifu", "color": "#a855f7" },
          { "key": "6", "value": "other", "label": "Other", "color": "#64748b" }
        ]
      });
    }
  }

  /**
   * Serves dynamic localization files.
   */
  getI18n(req, res) {
    const i18nPath = path.join(__dirname, '..', '..', 'i18n_config.json');
    if (fs.existsSync(i18nPath)) {
      res.sendFile(i18nPath);
    } else {
      res.status(404).json({ error: "Translations config file not found" });
    }
  }
}

module.exports = new ConfigController();
