import {
  createThreeVenue,
  createThreeEditor,
  createTransformHandles,
} from "@itagan/venue-three";
import { sceneSnapshot, type SceneSnapshot } from "@itagan/venue-engine/scene";
import {
  Scene,
  Raycaster,
  Vector3,
  OrthographicCamera,
  WebGLRenderer,
} from "three";
import { hall } from "./venue";

export function display(canvas: HTMLCanvasElement, snapshot: SceneSnapshot) {
  const renderer = new WebGLRenderer({ canvas });
  const camera = new OrthographicCamera(-4, 4, 4, -4, 0.1, 50);
  const scene = new Scene();
  const model = createThreeVenue(snapshot.document);
  scene.add(model.group);
  const point = model.focus(snapshot.document.seats[0].id);
  camera.position.copy(point).add(new Vector3(0, 6, 5));
  camera.lookAt(point);
  renderer.setSize(320, 320);
  renderer.render(scene, camera);
  return () => {
    scene.remove(model.group);
    model.dispose();
    renderer.dispose();
  };
}

// 以下射线模拟竖直俯视时沿 X 轴拖动半米。
export function moveSeat() {
  const { doc, id, point } = hall();
  const editor = createThreeEditor(sceneSnapshot(doc, 1));
  const handles = createTransformHandles(editor, { step: 0.1 });
  const ray = (dx: number) =>
    new Raycaster(
      new Vector3(point.x + dx, point.y + 5, point.z),
      new Vector3(0, -1, 0),
    );
  try {
    handles.select({ seats: [id] });
    if (!handles.begin(ray(0), "x")) throw new Error("无法开始手势");
    handles.update(ray(0.5));
    const confirmed = handles.commit();
    if (!confirmed) throw new Error("没有可提交的预览");
    return confirmed;
  } finally {
    handles.dispose();
    editor.dispose();
  }
}
