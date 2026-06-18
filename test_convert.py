import os
import sys
import cadquery as cq
from convert import CADConverter


def test_pipeline():
    print("Testing CadQuery CAD and GLTF pipeline...")

    # 1. Create a simple test STEP shape (a box with a hole)
    print("Creating dummy shape...")
    box = cq.Workplane("XY").box(10.0, 10.0, 10.0).faces(">Z").hole(4.0)

    # 2. Export it to a local STEP file
    step_path = os.path.join(os.getcwd(), "test_model.step")
    print(f"Exporting to STEP: {step_path}")
    cq.exporters.export(box, step_path, "STEP")

    if not os.path.exists(step_path):
        print("Failed to create STEP file", file=sys.stderr)
        sys.exit(1)

    print("STEP file created successfully. Size:", os.path.getsize(step_path), "bytes")

    # 3. Test our newly refactored CADConverter OOP class
    glb_path = os.path.join(os.getcwd(), "test_model.glb")
    print(f"Converting using CADConverter class to: {glb_path}")
    converter = CADConverter(step_path, glb_path)
    success = converter.convert()

    if not success or not os.path.exists(glb_path):
        print("Failed to create GLB file with CADConverter class", file=sys.stderr)
        sys.exit(1)

    print("GLB file created successfully! Size:", os.path.getsize(glb_path), "bytes")
    print("CAD Conversion pipeline verified with CADConverter OOP class! 🚀")


if __name__ == "__main__":
    test_pipeline()
