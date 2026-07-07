#!/usr/bin/env python3
import os
import sys
import json
import math
from typing import Dict, Any, List, Optional
import cadquery as cq


class DatasetCropper:
    """
    Loads 3D STEP annotation configurations and extracts the annotated solid components
    from the original CAD files using OpenCascade boolean intersection queries.
    """

    def __init__(
        self, json_path: str, step_directory: str, output_directory: str
    ) -> None:
        self.json_path: str = json_path
        self.step_directory: str = step_directory
        self.output_directory: str = output_directory

    def load_annotations(self) -> Optional[Dict[str, Any]]:
        """
        Loads the json file containing CAD bounding box annotations.
        """
        print(f"Loading annotations from: {self.json_path}")
        if not os.path.exists(self.json_path):
            print(
                f"Error: Annotations file {self.json_path} does not exist.",
                file=sys.stderr,
            )
            return None

        try:
            with open(self.json_path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            print(f"Error reading JSON: {e}", file=sys.stderr)
            return None

    def find_step_path(self, original_name: str) -> Optional[str]:
        """
        Attempts to resolve the original STEP file absolute path in the workspace.
        """
        step_path = original_name
        if os.path.exists(step_path):
            return os.path.abspath(step_path)

        # Look in the custom step directory
        step_path = os.path.join(self.step_directory, os.path.basename(original_name))
        if os.path.exists(step_path):
            return os.path.abspath(step_path)

        # Look in the default uploads folder (relative to annotation file)
        step_path = os.path.join(
            os.path.dirname(self.json_path),
            "..",
            "uploads",
            os.path.basename(original_name),
        )
        step_path = os.path.abspath(step_path)
        if os.path.exists(step_path):
            return step_path

        return None

    def build_solid_box_from_faces(
        self, face_ids: List[int], faces_list: List[Any]
    ) -> Optional[Any]:
        """
        Computes solid bounding box based on custom high-precision faces indices.
        """
        valid_face_ids = [fid for fid in face_ids if 0 <= fid < len(faces_list)]
        if not valid_face_ids:
            return None

        # Compute combined bounding box in 3D CAD space
        combined_box = faces_list[valid_face_ids[0]].BoundingBox()
        for fid in valid_face_ids[1:]:
            face_box = faces_list[fid].BoundingBox()
            combined_box = combined_box.add(face_box)

        xmin, xmax = combined_box.xmin, combined_box.xmax
        ymin, ymax = combined_box.ymin, combined_box.ymax
        zmin, zmax = combined_box.zmin, combined_box.zmax

        xlen = xmax - xmin
        ylen = ymax - ymin
        zlen = zmax - zmin

        x_center = (xmin + xmax) / 2
        y_center = (ymin + ymax) / 2
        z_center = (zmin + zmax) / 2

        # 1.0 mm padding for a robust solid boolean intersection cut
        padding = 1.0
        box_width = xlen + 2 * padding
        box_height = ylen + 2 * padding
        box_depth = zlen + 2 * padding

        print(
            f"  - Computed BBox (min->max): X[{xmin:.2f}->{xmax:.2f}], Y[{ymin:.2f}->{ymax:.2f}], Z[{zmin:.2f}->{zmax:.2f}]"
        )
        print(
            f"  - Extracted Box Dimensions (with padding): {box_width:.2f} x {box_height:.2f} x {box_depth:.2f}"
        )
        print(f"  - Center: ({x_center:.2f}, {y_center:.2f}, {z_center:.2f})")

        return (
            cq.Workplane("XY")
            .box(box_width, box_height, box_depth)
            .translate((x_center, y_center, z_center))
        )

    def build_solid_box_from_transform(
        self, bbox_data: Dict[str, Any]
    ) -> Optional[Any]:
        """
        Fallbacks to computing bounding box from Euler transforms / matrix scale values.
        """
        pos = bbox_data.get("position")
        scale = bbox_data.get("scale")
        if pos is None or scale is None:
            return None

        rot = bbox_data.get("rotation", [0.0, 0.0, 0.0])
        print(f"  - Position: {pos}")
        print(f"  - Scale: {scale}")
        print(f"  - Rotation: {[math.degrees(r) for r in rot]} degrees")

        box_solid = cq.Workplane("XY").box(scale[0], scale[1], scale[2])
        if rot[0] != 0:
            box_solid = box_solid.rotate((0, 0, 0), (1, 0, 0), math.degrees(rot[0]))
        if rot[1] != 0:
            box_solid = box_solid.rotate((0, 0, 0), (0, 1, 0), math.degrees(rot[1]))
        if rot[2] != 0:
            box_solid = box_solid.rotate((0, 0, 0), (0, 0, 1), math.degrees(rot[2]))

        return box_solid.translate((pos[0], pos[1], pos[2]))

    def crop(self) -> bool:
        """
        Executes the segmentation extraction logic.
        """
        data = self.load_annotations()
        if not data:
            return False

        original_name = data.get("originalName")
        annotations = data.get("annotations", [])

        if not original_name:
            print(
                "Error: JSON annotations are missing the 'originalName' field.",
                file=sys.stderr,
            )
            return False

        step_path = self.find_step_path(original_name)
        if not step_path:
            print(
                f"Error: Original STEP file '{original_name}' not found.",
                file=sys.stderr,
            )
            print(
                f"Searched in local paths, uploads, and {self.step_directory}.",
                file=sys.stderr,
            )
            return False

        print(f"Loading CAD model: {step_path}")
        try:
            model = cq.importers.importStep(step_path)
            print("CAD model loaded successfully.")
        except Exception as e:
            print(f"Error importing STEP file: {e}", file=sys.stderr)
            return False

        os.makedirs(self.output_directory, exist_ok=True)
        print(f"Cropped parts will be saved to: {self.output_directory}\n")

        successful_crops = 0
        from OCP.TopExp import TopExp_Explorer
        from OCP.TopAbs import TopAbs_FACE

        cq_model_shape = model.val() if hasattr(model, "val") else model
        face_explorer = TopExp_Explorer(cq_model_shape.wrapped, TopAbs_FACE)
        faces_list = []
        while face_explorer.More():
            faces_list.append(cq.Face(face_explorer.Current()))
            face_explorer.Next()

        print(f"Model has {len(faces_list)} faces available.")

        for i, bbox in enumerate(annotations):
            bbox_id = bbox.get("id", f"box_{i}")
            label = bbox.get("label", "unlabeled")
            face_ids = bbox.get("faceIds", [])
            box_solid = None

            try:
                if face_ids:
                    print(
                        f"[{i + 1}/{len(annotations)}] Extracting '{label}' ({bbox_id}) via {len(face_ids)} face IDs"
                    )
                    box_solid = self.build_solid_box_from_faces(face_ids, faces_list)
                else:
                    print(
                        f"[{i + 1}/{len(annotations)}] Extracting '{label}' ({bbox_id}) via transform coordinates"
                    )
                    box_solid = self.build_solid_box_from_transform(bbox)

                if box_solid is None:
                    print(
                        f"  ⚠️ Warning: Annotation '{bbox_id}' lacks valid bounding data. Skipping."
                    )
                    continue

                # Intersect with the original model to cut out the part inside the bbox
                cropped_part = model.intersect(box_solid)

                if cropped_part.val() is None:
                    print(
                        f"  ⚠️ Warning: Bounding box '{bbox_id}' did not intersect with any solid model geometry!"
                    )
                    continue

                # Save the cropped solid part as a separate STEP file
                out_filename = f"{label}_{bbox_id}.step"
                out_path = os.path.join(self.output_directory, out_filename)

                cq.exporters.export(cropped_part, out_path, "STEP")
                print(
                    f"  ✅ Saved cropped solid: {out_path} ({os.path.getsize(out_path)} bytes)"
                )
                successful_crops += 1

            except Exception as e:
                print(
                    f"  ❌ Error processing bounding box '{bbox_id}': {e}",
                    file=sys.stderr,
                )
                import traceback

                traceback.print_exc(file=sys.stderr)

        print(
            f"\nCompleted! Successfully extracted {successful_crops} / {len(annotations)} part segments."
        )
        return True


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(
            "Usage: python crop_dataset.py <path_to_annotations.json> [step_search_dir] [output_dir]"
        )
        print("Default search directory: uploads/")
        print("Default output directory: cropped_dataset/")
        sys.exit(1)

    json_path = sys.argv[1]
    step_dir = sys.argv[2] if len(sys.argv) > 2 else "./uploads"
    out_dir = sys.argv[3] if len(sys.argv) > 3 else "./cropped_dataset"

    cropper = DatasetCropper(json_path, step_dir, out_dir)
    success = cropper.crop()
    sys.exit(0 if success else 1)
