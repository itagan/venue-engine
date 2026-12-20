import { createElement, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { attach } from "./frameworks";
import { hall } from "./venue";
function MapView() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => attach(ref.current!, hall().doc), []);
  return createElement("div", { ref, style: { height: 360 } });
}
export function react(host: HTMLElement) {
  const root = createRoot(host);
  root.render(createElement(MapView));
  return () => root.unmount();
}
