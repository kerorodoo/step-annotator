# 3D STEP CAD Annotation & ML Dataset Generator

A lightweight, high-performance web application designed for annotating industrial 3D STEP/STP CAD files with 3D bounding boxes (BBoxes). The application automatically converts CAD geometry into WebGL-ready meshes, provides interactive CAD-editor controls for labeling classes (e.g., `clip`, `column`, `rib`, `concave`, `zifu`), and exports annotations to standard JSON formats. It also includes an automated python script to slice/segment original STEP solids based on labeled coordinates to compile clean datasets for ML/AI models.

---

## 🚀 Key Features

* **Instant STEP to WebGL Conversion**: Upload raw industrial `.step` or `.stp` files and convert them on-the-fly to compressed binary glTF files (`.glb`) using a native Python **OpenCascade (OCP)** script.
* **Interactive 3D Viewport**: Built on **React Three Fiber (R3F)** and `@react-three/drei`. Rotate, pan, and zoom around the CAD model seamlessly.
* **3D BBox Gizmo Editor**: Spawn semi-transparent, color-coded bounding boxes. Move, rotate, and scale them directly in 3D space using Drei `<TransformControls>` handles.
* **Dual-Save Handshake**: "Save & Export" saves annotated coordinates to the server's database (`/annotations/`) and triggers a direct client-side browser JSON download.
* **Automated Dataset Slicer**: An offline Python extraction script uses solid CAD boolean intersections (`cadquery.Workplane.intersect()`) to cleanly slice your annotated boxes directly out of the original CAD STEP solid.

---

## 🛠️ Tech Stack

* **Frontend**: React, Vite, React Three Fiber (R3F), `@react-three/drei` (Three.js), Tailwind CSS v4, Lucide Icons.
* **Backend**: Node.js, Express, Multer (file uploads), Child Processes.
* **CAD Processing**: Python 3.11, `cadquery` (powered by **OCP / OpenCascade Technology**).

---

## 📂 Project Structure

```bash
step-annotator/
├── convert.py           # Subprocess script converting STEP to GLB via CadQuery Assembly
├── crop_dataset.py      # Automated dataset cropper (solid intersection segmenter)
├── export_2d.py         # 2D CAD projection, annotated bbox overlay, and segmentation image generator
├── test_convert.py      # Integration pipeline test for STEP-to-GLTF conversion
├── server.js            # Express server (runs upload/convert processes, manages JSON)
├── package.json         # Node.js Express server dependencies
├── uploads/             # Raw uploaded CAD (.step / .stp) drawings
├── public/models/       # Converted GLB meshes served to React Three Fiber
├── annotations/         # Server-saved JSON annotation files
├── venv/                # Isolated Python virtual environment with cadquery
└── client/              # React + Vite + Tailwind v4 Frontend
    ├── src/
    │   ├── App.jsx      # Core UI, shortcuts, 3D Canvas, and annotation logic
    │   ├── main.jsx     # App entrypoint
    │   └── index.css    # Tailwind CSS layout styles
    ├── dist/            # Built production React assets (served statically by Node)
    └── vite.config.js   # Vite server and Tailwind plugin configuration
```

---

## ⚡ Quick Start

### 1. Prerequisites
Ensure you have **Node.js (v22+)** and **Python (v3.11+)** installed on your system.

### 2. Installation & Running (Single-Command Launch)
Since the project uses absolute symbolic linking internally to leverage data storage drives, just navigate to the project directory and launch:

```bash
cd ~/step-annotator

# Start the Node.js production server (which serves the built React client on port 5000)
node server.js
```

Now open your web browser and navigate to:
👉 **`http://localhost:5000`**

---

## ⌨️ Keyboard Shortcuts & Controls

Speed up your annotating experience inside the viewport using built-in editor hotkeys:

### 3D Navigation (Mouse)
* **Rotate View**: Hold **Left Click** and drag.
* **Pan View**: Hold **Right Click** (or **Shift + Left Click**) and drag.
* **Zoom View**: Use the **Mouse Wheel** to scroll.

### Gizmo Transforms (Keyboard)
Ensure no input or select box is focused when pressing shortcuts:
* <kbd>W</kbd> — Switch gizmo to **Move/Translate** mode.
* <kbd>E</kbd> — Switch gizmo to **Rotate** mode.
* <kbd>R</kbd> — Switch gizmo to **Scale/Resize** mode.
* <kbd>Delete</kbd> / <kbd>Backspace</kbd> — Delete the currently highlighted bounding box.
* <kbd>Escape</kbd> — Deselect the active box (enables orbit rotation around the model again).

---

## 🎨 Label Classes & Colors

BBoxes are automatically color-coded in both the viewport and the sidebar to ease visualization:
* 🔵 **Clip** (`#3b82f6`)
* 🟢 **Column** (`#22c55e`)
* 🟡 **Rib** (`#eab308`)
* 🔴 **Concave** (`#ef4444`)
* 🟣 **Zifu** (`#a855f7`)
* ⚪ **Other** (`#64748b`)

---

## ✂️ ML/AI Dataset Slicer (Solid Extraction)

Once you've annotated a CAD model on the web app and hit "Save & Export", an annotation JSON file is compiled under the `./annotations/` folder on the host machine. 

To slice those exact labeled parts out of your original `.step` drawing and save them as individual training samples, run:

```bash
# Extract parts into the default directory (./cropped_dataset)
./venv/bin/python crop_dataset.py ./annotations/<your_saved_annotations>.json
```

### Custom Output Directory:
```bash
./venv/bin/python crop_dataset.py \
    /path/to/annotations.json \
    /path/to/original/step/folder \
    /path/to/output/cropped/dataset
```

The script will automatically instantiate solid rotated boxes in CAD-space, run **OpenCascade boolean intersections**, and export clean cropped `.step` solid parts (e.g., `clip_box-12345.step`) ready for direct inclusion in ML training pipelines!
