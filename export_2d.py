#!/usr/bin/env python3
import sys
import os
import json
import math
from typing import Tuple, List, Dict, Any, Optional
import cadquery as cq
from OCP.gp import gp_Ax2, gp_Pnt, gp_Dir
from OCP.BRepLib import BRepLib
from OCP.HLRBRep import HLRBRep_Algo, HLRBRep_HLRToShape
from OCP.HLRAlgo import HLRAlgo_Projector
from OCP.GCPnts import GCPnts_QuasiUniformDeflection
from PIL import Image, ImageDraw, ImageFont

DISCRETIZATION_TOLERANCE = 1e-3
TOLERANCE = 1e-6


class CAD2DExporter:
    """
    Applies Three.js viewport transformations onto original 3D STEP solid drawings,
    executes Hidden Line Removal (HLR) projections via OpenCascade, and outputs
    high-resolution PNG layers for both technical documentation and semantic ML segmentation.
    """

    def __init__(
        self,
        step_path: str,
        camera_dir: Tuple[float, float, float],
        camera_up: Tuple[float, float, float],
        position: Tuple[float, float, float],
        scale_factor: float,
        annotations_path: str,
        out_cad_path: str,
        out_annotated_path: str,
        out_seg_path: Optional[str] = None,
        no_seg_labels: bool = False,
    ) -> None:
        self.step_path: str = step_path
        self.camera_dir: Tuple[float, float, float] = camera_dir
        self.camera_up: Tuple[float, float, float] = camera_up
        self.position: Tuple[float, float, float] = position
        self.scale_factor: float = scale_factor
        self.annotations_path: str = annotations_path
        self.out_cad_path: str = out_cad_path
        self.out_annotated_path: str = out_annotated_path
        self.out_seg_path: Optional[str] = out_seg_path
        self.no_seg_labels: bool = no_seg_labels

        self.coordinate_system: Optional[gp_Ax2] = None
        self.unit_scale: float = 1.0
        self.x_translate: float = 0.0
        self.y_translate: float = 0.0
        self.target_width: int = 4500
        self.target_height: int = 4500

    @staticmethod
    def _cross_product(
        v1: Tuple[float, float, float], v2: Tuple[float, float, float]
    ) -> Tuple[float, float, float]:
        return (
            v1[1] * v2[2] - v1[2] * v2[1],
            v1[2] * v2[0] - v1[0] * v2[2],
            v1[0] * v2[1] - v1[1] * v2[0],
        )

    @staticmethod
    def _normalize(v: Tuple[float, float, float]) -> Tuple[float, float, float]:
        length = math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2)
        if length == 0:
            return (1.0, 0.0, 0.0)
        return (v[0] / length, v[1] / length, v[2] / length)

    @staticmethod
    def _hex_to_rgb(hex_str: str) -> Tuple[int, int, int]:
        hex_str = hex_str.lstrip("#")
        if len(hex_str) == 3:
            hex_str = "".join([c * 2 for c in hex_str])
        return tuple(int(hex_str[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore

    def transform_shape(self, shape: Any) -> Any:
        """
        Aligns the raw STP space coordinate system to the Three.js viewport coordinate frame.
        """
        solid_shape = shape.val()
        print(
            f"Applying viewport transforms - Scale: {self.scale_factor}, Rotation: -90 around X, Translation: {self.position}"
        )
        solid_shape = solid_shape.scale(self.scale_factor)
        solid_shape = solid_shape.rotate((0, 0, 0), (1, 0, 0), -90)
        solid_shape = solid_shape.translate(self.position)
        return solid_shape

    def run_hlr(self, solid_shape: Any) -> List[Any]:
        """
        Computes the Hidden Line Removal projection with OpenCascade geometry algorithms.
        """
        hlr = HLRBRep_Algo()
        hlr.Add(solid_shape.wrapped)

        view_dir = self._normalize(self.camera_dir)
        up_dir = self._normalize(self.camera_up)
        right_dir = self._normalize(self._cross_product(up_dir, view_dir))

        self.coordinate_system = gp_Ax2(gp_Pnt(), gp_Dir(*view_dir), gp_Dir(*right_dir))
        projector = HLRAlgo_Projector(self.coordinate_system)

        hlr.Projector(projector)
        hlr.Update()
        hlr.Hide()

        hlr_shapes = HLRBRep_HLRToShape(hlr)
        visible = []
        for shape_compound in [
            hlr_shapes.VCompound(),
            hlr_shapes.Rg1LineVCompound(),
            hlr_shapes.OutLineVCompound(),
        ]:
            if not shape_compound.IsNull():
                visible.append(shape_compound)

        for el in visible:
            BRepLib.BuildCurves3d_s(el, TOLERANCE)

        return list(map(cq.Shape, visible))

    def extract_visible_paths(
        self, visible_cq: List[Any]
    ) -> List[List[Tuple[float, float]]]:
        """
        Extracts high-resolution continuous edge curves from HLR shapes compounds.
        """
        paths = []
        for s in visible_cq:
            for e in s.Edges():
                try:
                    curve = e._geomAdaptor()
                    pts_count = GCPnts_QuasiUniformDeflection(
                        curve,
                        DISCRETIZATION_TOLERANCE,
                        curve.FirstParameter(),
                        curve.LastParameter(),
                    )
                    if pts_count.IsDone():
                        pts = [
                            (pts_count.Value(i + 1).X(), pts_count.Value(i + 1).Y())
                            for i in range(pts_count.NbPoints())
                        ]
                        if len(pts) > 1:
                            paths.append(pts)
                except Exception as ex:
                    print(f"Skipping edge projection curve: {ex}")
        return paths

    def calculate_projection_bounds(self, solid_shape: Any) -> None:
        """
        Computes viewport projection boundary limits to optimize canvas sizing and margins.
        """
        model_bbox = solid_shape.BoundingBox()
        corners_3d = [
            (model_bbox.xmin, model_bbox.ymin, model_bbox.zmin),
            (model_bbox.xmin, model_bbox.ymin, model_bbox.zmax),
            (model_bbox.xmin, model_bbox.ymax, model_bbox.zmin),
            (model_bbox.xmin, model_bbox.ymax, model_bbox.zmax),
            (model_bbox.xmax, model_bbox.ymin, model_bbox.zmin),
            (model_bbox.xmax, model_bbox.ymin, model_bbox.zmax),
            (model_bbox.xmax, model_bbox.ymax, model_bbox.zmin),
            (model_bbox.xmax, model_bbox.ymax, model_bbox.zmax),
        ]

        right_dir = self.coordinate_system.XDirection()
        up_dir = self.coordinate_system.YDirection()
        rx, ry, rz = right_dir.X(), right_dir.Y(), right_dir.Z()
        ux, uy, uz = up_dir.X(), up_dir.Y(), up_dir.Z()

        projected_xs = [c[0] * rx + c[1] * ry + c[2] * rz for c in corners_3d]
        projected_ys = [c[0] * ux + c[1] * uy + c[2] * uz for c in corners_3d]

        xmin, xmax = min(projected_xs), max(projected_xs)
        ymin, ymax = min(projected_ys), max(projected_ys)
        xlen, ylen = max(xmax - xmin, 0.001), max(ymax - ymin, 0.001)

        max_render_size = 4500 * (1.0 - 2.0 * 0.05)
        self.unit_scale = min(max_render_size / xlen, max_render_size / ylen)

        render_w = xlen * self.unit_scale
        render_h = ylen * self.unit_scale

        self.target_width = int(round(render_w / (1.0 - 2.0 * 0.05)))
        self.target_height = int(round(render_h / (1.0 - 2.0 * 0.05)))

        margin_x = int(round(self.target_width * 0.05))
        margin_y = int(round(self.target_height * 0.05))

        self.x_translate = -xmin + margin_x / self.unit_scale
        self.y_translate = -ymax - margin_y / self.unit_scale

    def to_pixel(self, x: float, y: float) -> Tuple[float, float]:
        """
        Converts projected 2D orthographic camera vectors to absolute pixel dimensions.
        """
        px = self.unit_scale * (x + self.x_translate)
        py = -self.unit_scale * (y + self.y_translate)
        return (px, py)

    def load_class_colors(self) -> Dict[str, str]:
        """
        Loads configuration colors from class_config.json.
        """
        label_colors = {}
        config_path = "/mnt/data800g/chin/step-annotator/class_config.json"
        if os.path.exists(config_path):
            try:
                with open(config_path, "r", encoding="utf-8") as f:
                    cfg = json.load(f)
                    for cls in cfg.get("classes", []):
                        label_colors[cls["value"].lower()] = cls["color"]
            except Exception as e:
                print(f"Warning: Failed to load class colors: {e}")
        return label_colors

    def _discretize_wire(self, wire: Any) -> List[Tuple[float, float, float]]:
        """
        Discretizes a wire edge-by-edge in strict head-to-tail topological order
        using BRepTools_WireExplorer, preserving exact sharp corners and curved segments.
        """
        from OCP.BRepTools import BRepTools_WireExplorer
        from OCP.TopAbs import TopAbs_Orientation
        from OCP.GeomAbs import GeomAbs_Line
        from OCP.GCPnts import GCPnts_QuasiUniformDeflection

        pnts = []
        explorer = BRepTools_WireExplorer(wire.wrapped)

        while explorer.More():
            edge = explorer.Current()
            orientation = edge.Orientation()

            try:
                # Wrap the OCP TopoDS_Edge in CadQuery Edge for geomAdaptor
                cq_edge = cq.Edge(edge)
                curve = cq_edge._geomAdaptor()

                first_param = curve.FirstParameter()
                last_param = curve.LastParameter()

                # Check if the edge is topologically reversed along the wire traversal
                is_reversed = orientation == TopAbs_Orientation.TopAbs_REVERSED

                if curve.GetType() == GeomAbs_Line:
                    # Straight line: extract start and end points in the correct direction
                    p0 = curve.Value(last_param if is_reversed else first_param)
                    p1 = curve.Value(first_param if is_reversed else last_param)
                    pnts.append((p0.X(), p0.Y(), p0.Z()))
                    pnts.append((p1.X(), p1.Y(), p1.Z()))
                else:
                    # Curved edge: sample points using deflection tolerance
                    gcpnts = GCPnts_QuasiUniformDeflection(
                        curve,
                        DISCRETIZATION_TOLERANCE,
                        first_param,
                        last_param,
                    )
                    if gcpnts.IsDone():
                        edge_pnts = []
                        for i in range(gcpnts.NbPoints()):
                            val = gcpnts.Value(i + 1)
                            edge_pnts.append((val.X(), val.Y(), val.Z()))

                        # Reverse the sample list if the edge is topologically reversed
                        if is_reversed:
                            edge_pnts.reverse()

                        pnts.extend(edge_pnts)
            except Exception as e:
                print(f"Error discretizing edge in WireExplorer: {e}")
                # Fallback to simple edge vertices respecting orientation
                try:
                    cq_edge = cq.Edge(edge)
                    p0 = cq_edge.startPoint()
                    p1 = cq_edge.endPoint()
                    if is_reversed:
                        pnts.append((p1.x, p1.y, p1.z))
                        pnts.append((p0.x, p0.y, p0.z))
                    else:
                        pnts.append((p0.x, p0.y, p0.z))
                        pnts.append((p1.x, p1.y, p1.z))
                except Exception:
                    pass

            explorer.Next()

        return pnts

    def transform_stp_to_viewport(
        self, p: Tuple[float, float, float]
    ) -> Tuple[float, float, float]:
        """
        Converts coordinates from STP model space to transformed viewport space.
        """
        x, y, z = (
            p[0] * self.scale_factor,
            p[1] * self.scale_factor,
            p[2] * self.scale_factor,
        )
        xr, yr, zr = x, z, -y
        return (xr + self.position[0], yr + self.position[1], zr + self.position[2])

    def draw_faces_overlay(
        self,
        draw_overlay: Any,
        face_ids: List[int],
        raw_faces_list: List[Any],
        rgb_color: Tuple[int, int, int],
    ) -> None:
        """
        Draws colored semantic wireframes on top of the transparency overlay layers.
        """
        right_dir = self.coordinate_system.XDirection()
        up_dir = self.coordinate_system.YDirection()

        for fid in face_ids:
            if fid < len(raw_faces_list):
                try:
                    face = raw_faces_list[fid]
                    outer_pnts = self._discretize_wire(face.outerWire())
                    outer_coords = []
                    for p in outer_pnts:
                        worldC = self.transform_stp_to_viewport(p)
                        pnt = gp_Pnt(*worldC)
                        x_2d = pnt.XYZ().Dot(right_dir.XYZ())
                        y_2d = pnt.XYZ().Dot(up_dir.XYZ())
                        outer_coords.append(self.to_pixel(x_2d, y_2d))
                    if len(outer_coords) > 2:
                        draw_overlay.polygon(
                            outer_coords,
                            fill=(rgb_color[0], rgb_color[1], rgb_color[2], 140),
                        )

                    for inner_wire in face.innerWires():
                        inner_pnts = self._discretize_wire(inner_wire)
                        inner_coords = []
                        for p in inner_pnts:
                            worldC = self.transform_stp_to_viewport(p)
                            pnt = gp_Pnt(*worldC)
                            x_2d = pnt.XYZ().Dot(right_dir.XYZ())
                            y_2d = pnt.XYZ().Dot(up_dir.XYZ())
                            inner_coords.append(self.to_pixel(x_2d, y_2d))
                        if len(inner_coords) > 2:
                            draw_overlay.polygon(inner_coords, fill=(0, 0, 0, 140))
                except Exception as ex:
                    print(f"Error drawing face polygon {fid}: {ex}")

    def draw_annotations_on_image(
        self,
        draw_obj: Any,
        annotations: List[Dict[str, Any]],
        raw_faces_list: List[Any],
        label_colors: Dict[str, str],
        font: Any,
    ) -> None:
        """
        Iterates over bounding box labels and outputs annotated boundaries and fonts.
        """
        right_dir = self.coordinate_system.XDirection()
        up_dir = self.coordinate_system.YDirection()

        for ann in annotations:
            face_ids = ann.get("faceIds", [])
            label = ann.get("label", "Unknown")

            pts_x = []
            pts_y = []
            for fid in face_ids:
                if fid < len(raw_faces_list):
                    try:
                        face = raw_faces_list[fid]
                        for vert in face.Vertices():
                            worldC = self.transform_stp_to_viewport(
                                (vert.X, vert.Y, vert.Z)
                            )
                            pnt = gp_Pnt(*worldC)
                            x_2d = pnt.XYZ().Dot(right_dir.XYZ())
                            y_2d = pnt.XYZ().Dot(up_dir.XYZ())
                            px, py = self.to_pixel(x_2d, y_2d)
                            pts_x.append(px)
                            pts_y.append(py)
                    except Exception as ex:
                        print(f"Error reading face {fid}: {ex}")

            if not pts_x:
                continue

            rx1, rx2 = max(0.0, min(pts_x)), min(self.target_width - 1.0, max(pts_x))
            ry1, ry2 = max(0.0, min(pts_y)), min(self.target_height - 1.0, max(pts_y))

            hex_color = label_colors.get(label.lower(), "#64748b")
            rgb_color = self._hex_to_rgb(hex_color)

            draw_obj.rectangle([rx1, ry1, rx2, ry2], outline=rgb_color, width=6)
            self._draw_text_tag(draw_obj, label.upper(), rx1, ry1, rgb_color, font)

    def _draw_text_tag(
        self,
        draw_obj: Any,
        text: str,
        x: float,
        y: float,
        rgb_color: Tuple[int, int, int],
        font: Any,
    ) -> None:
        try:
            bbox = draw_obj.textbbox((0, 0), text, font=font)
            text_width = bbox[2] - bbox[0]
            text_height = bbox[3] - bbox[1]
        except Exception:
            text_width = len(text) * 28
            text_height = 48

        bg_height = text_height + 24
        bg_width = text_width + 30

        draw_obj.rectangle([x, y - bg_height, x + bg_width, y], fill=rgb_color)
        draw_obj.text(
            (x + 15, y - bg_height + 10), text, fill=(255, 255, 255), font=font
        )

    def update_bbox_stp_coords(
        self, annotations: List[Dict[str, Any]], raw_faces_list: List[Any]
    ) -> None:
        """
        Extracts original tight 3D coordinates for the cropped boxes and saves them in the payload.
        """
        for ann in annotations:
            face_ids = ann.get("faceIds", [])
            raw_vertices_3d = []
            for fid in face_ids:
                if fid < len(raw_faces_list):
                    try:
                        face = raw_faces_list[fid]
                        for vert in face.Vertices():
                            raw_vertices_3d.append((vert.X, vert.Y, vert.Z))
                    except Exception as ex:
                        print(f"Error reading face vertices {fid}: {ex}")

            if raw_vertices_3d:
                bbox_min = [
                    min(v[0] for v in raw_vertices_3d),
                    min(v[1] for v in raw_vertices_3d),
                    min(v[2] for v in raw_vertices_3d),
                ]
                bbox_max = [
                    max(v[0] for v in raw_vertices_3d),
                    max(v[1] for v in raw_vertices_3d),
                    max(v[2] for v in raw_vertices_3d),
                ]
                ann["bbox_stp"] = {"min": bbox_min, "max": bbox_max}

    def export(self) -> bool:
        """
        Executes the full pipeline to project and export 2D imagery.
        """
        print(f"Loading STEP model: {self.step_path}")
        shape = cq.importers.importStep(self.step_path)

        solid_shape = self.transform_shape(shape)
        faces_list = solid_shape.Faces()
        print(f"Model transformed successfully with {len(faces_list)} faces.")

        # Hidden Line Removal Projection
        visible_cq = self.run_hlr(solid_shape)
        visible_paths = self.extract_visible_paths(visible_cq)

        if not visible_paths:
            print("Error: No visible lines projected.")
            return False

        # Calculate bounding dimensions and setup Canvas metrics
        self.calculate_projection_bounds(solid_shape)
        print(f"Target rendering size: {self.target_width} x {self.target_height}")

        # Construct Base Pillow CAD image
        img_cad = Image.new(
            "RGB", (self.target_width, self.target_height), color=(0, 0, 0)
        )
        draw_cad = ImageDraw.Draw(img_cad)

        for path in visible_paths:
            pixel_path = [self.to_pixel(x, y) for (x, y) in path]
            draw_cad.line(pixel_path, fill=(255, 255, 255), width=2, joint="round")

        # Create Annotation overlays and Segment overlay drawings
        img_annotated = img_cad.copy()
        draw_ann = ImageDraw.Draw(img_annotated)

        img_seg = img_cad.copy()
        overlay = Image.new(
            "RGBA", (self.target_width, self.target_height), (0, 0, 0, 0)
        )
        draw_overlay = ImageDraw.Draw(overlay)

        from OCP.TopExp import TopExp_Explorer
        from OCP.TopAbs import TopAbs_FACE

        cq_shape = shape.val() if hasattr(shape, "val") else shape
        face_explorer = TopExp_Explorer(cq_shape.wrapped, TopAbs_FACE)
        raw_faces_list = []
        while face_explorer.More():
            raw_faces_list.append(cq.Face(face_explorer.Current()))
            face_explorer.Next()

        label_colors = self.load_class_colors()

        # Parse and process annotations JSON
        annotations: List[Dict[str, Any]] = []
        if os.path.exists(self.annotations_path):
            print(f"Processing annotations: {self.annotations_path}")
            try:
                with open(self.annotations_path, "r", encoding="utf-8") as f:
                    ann_data = json.load(f)
                    annotations = ann_data.get("annotations", [])
            except Exception as e:
                print(f"Warning: Could not parse annotations JSON: {e}")

        # Standard system bold font setup
        font_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
        font = (
            ImageFont.truetype(font_path, 48)
            if os.path.exists(font_path)
            else ImageFont.load_default()
        )

        # Sort annotations by face area descending so larger parent faces are drawn first,
        # and smaller child faces (like inner circular pockets) are drawn last on top of parent holes.
        def get_ann_max_area(ann):
            face_ids = ann.get("faceIds", [])
            areas = []
            for fid in face_ids:
                if fid < len(raw_faces_list):
                    try:
                        areas.append(raw_faces_list[fid].Area())
                    except Exception:
                        pass
            return max(areas) if areas else 0

        sorted_annotations = sorted(annotations, key=get_ann_max_area, reverse=True)

        # Draw overlays on semantic transparency layers
        for ann in sorted_annotations:
            face_ids = ann.get("faceIds", [])
            label = ann.get("label", "Unknown")
            hex_color = label_colors.get(label.lower(), "#64748b")
            rgb_color = self._hex_to_rgb(hex_color)
            self.draw_faces_overlay(draw_overlay, face_ids, raw_faces_list, rgb_color)

        # Draw annotation bounding boxes
        self.draw_annotations_on_image(
            draw_ann, annotations, raw_faces_list, label_colors, font
        )

        # Build 3D STP coordinates limits inside the JSON file
        self.update_bbox_stp_coords(annotations, raw_faces_list)
        if os.path.exists(self.annotations_path):
            try:
                with open(self.annotations_path, "r", encoding="utf-8") as f:
                    full_payload = json.load(f)
                full_payload["annotations"] = annotations
                with open(self.annotations_path, "w", encoding="utf-8") as f:
                    json.dump(full_payload, f, indent=2)
                print(
                    f"Annotations updated with bbox_stp coordinates: {self.annotations_path}"
                )
            except Exception as e:
                print(f"Warning: Failed to save updated annotations JSON: {e}")

        # Composite segmentation transparent overlay
        img_seg_composite = Image.alpha_composite(
            img_seg.convert("RGBA"), overlay
        ).convert("RGB")
        if not self.no_seg_labels:
            draw_seg = ImageDraw.Draw(img_seg_composite)
            self.draw_annotations_on_image(
                draw_seg, annotations, raw_faces_list, label_colors, font
            )

        # Save files
        print(f"Saving 2D CAD: {self.out_cad_path}")
        img_cad.save(self.out_cad_path, "PNG")
        print(f"Saving 2D Annotated: {self.out_annotated_path}")
        img_annotated.save(self.out_annotated_path, "PNG")
        if self.out_seg_path:
            print(f"Saving 2D Segmentation: {self.out_seg_path}")
            img_seg_composite.save(self.out_seg_path, "PNG")

        print("Export 2D successful.")
        return True


if __name__ == "__main__":
    if len(sys.argv) < 9:
        print(
            "Usage: python export_2d.py <step_file> <camera_dir> <camera_up> <position> <scale_factor> <annotations_json> <out_cad_png> <out_annot_png> [out_seg_png]"
        )
        sys.exit(1)

    s_file = sys.argv[1]
    cam_dir = tuple(float(x) for x in sys.argv[2].split(","))
    cam_up = tuple(float(x) for x in sys.argv[3].split(","))
    pos_coords = tuple(float(x) for x in sys.argv[4].split(","))
    scale_fac = float(sys.argv[5])
    ann_json = sys.argv[6]
    out_cad = sys.argv[7]
    out_annot = sys.argv[8]
    out_seg = sys.argv[9] if len(sys.argv) > 9 else None
    no_seg_labels_str = sys.argv[10] if len(sys.argv) > 10 else "true"
    no_seg_labels = no_seg_labels_str.lower() in ("true", "1", "yes")

    exporter = CAD2DExporter(
        s_file,
        cam_dir,
        cam_up,
        pos_coords,
        scale_fac,
        ann_json,
        out_cad,
        out_annot,
        out_seg,
        no_seg_labels,
    )
    try:
        success = exporter.export()
        sys.exit(0 if success else 1)
    except Exception:
        import traceback

        traceback.print_exc()
        sys.exit(1)
