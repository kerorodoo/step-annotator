#!/usr/bin/env python3
import sys
import os
import json
from typing import Dict, Any, List
import cadquery as cq


class CADConverter:
    """
    Loads industrial 3D STEP/STP CAD files and converts them to glTF/GLB formats,
    extracting semantic metadata such as face normals and bounding centers.
    """

    def __init__(self, input_path: str, output_path: str) -> None:
        self.input_path: str = input_path
        self.output_path: str = output_path

    def get_face_fingerprint(self, face: Any) -> Dict[str, Any]:
        """
        Computes a fingerprint dictionary for a single face: center, normal vector, and area.
        """
        try:
            u_min, u_max, v_min, v_max = face.uvBounds()
            u = (u_min + u_max) / 2
            v = (v_min + v_max) / 2
            result = face.normalAt(u, v)
            normal = result[0] if isinstance(result, tuple) else result
        except Exception:
            normal = cq.Vector(0, 0, 1)

        center = face.Center()

        return {
            "center": [center.x, center.y, center.z],
            "normal": [normal.x, normal.y, normal.z],
            "area": face.Area(),
        }

    def convert(self) -> bool:
        """
        Loads the STEP file and converts it to a GLB assembly, saving faces metadata.
        """
        print(f"Loading STEP file: {self.input_path}")
        if not os.path.exists(self.input_path):
            print(
                f"Error: Input file {self.input_path} does not exist.", file=sys.stderr
            )
            return False

        try:
            shape = cq.importers.importStep(self.input_path)
            print("STEP file loaded successfully.")

            os.makedirs(
                os.path.dirname(os.path.abspath(self.output_path)), exist_ok=True
            )

            from OCP.TopExp import TopExp_Explorer
            from OCP.TopAbs import TopAbs_FACE

            cq_shape = shape.val() if hasattr(shape, "val") else shape
            face_explorer = TopExp_Explorer(cq_shape.wrapped, TopAbs_FACE)
            faces_list = []
            while face_explorer.More():
                faces_list.append(cq.Face(face_explorer.Current()))
                face_explorer.Next()

            print(f"Model has {len(faces_list)} faces.")

            assy = cq.Assembly(name="root")
            faces_data: List[Dict[str, Any]] = []

            for i, face in enumerate(faces_list):
                comp = cq.Compound.makeCompound([face])
                assy.add(comp, name=f"face_{i}")
                fp = self.get_face_fingerprint(face)
                fp["faceId"] = i
                faces_data.append(fp)

            print(f"Exporting to GLB: {self.output_path}")
            assy.save(self.output_path)

            faces_path = self.output_path.replace(".glb", "_faces.json")
            with open(faces_path, "w", encoding="utf-8") as f:
                json.dump(faces_data, f, indent=2)
            print(f"Faces metadata saved: {faces_path} ({len(faces_data)} faces)")

            if os.path.exists(self.output_path):
                print(
                    f"Conversion successful! Output size: {os.path.getsize(self.output_path)} bytes"
                )
                return True
            else:
                print("Error: GLB file was not created.", file=sys.stderr)
                return False

        except Exception as e:
            print(f"Error during conversion: {e}", file=sys.stderr)
            import traceback

            traceback.print_exc(file=sys.stderr)
            return False


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(
            "Usage: python convert.py <input_step_path> <output_glb_path>",
            file=sys.stderr,
        )
        sys.exit(1)

    in_path = sys.argv[1]
    out_path = sys.argv[2]

    converter = CADConverter(in_path, out_path)
    success = converter.convert()
    sys.exit(0 if success else 1)
