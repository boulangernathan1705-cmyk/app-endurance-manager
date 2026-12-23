// Bind the SVG markers to the cars in the current redraw. Fast position messages
// update these car objects in place, so animation can reuse the same bindings.
import type {Row} from './types.ts';
export function bindMapMarkers(frame: Row, svg: SVGElement) {
  const cars = new Map<number, Row>(frame.feed.snap.field.map((car: Row) => [car.id, car]));
  frame.svg = svg;
  frame.markers = [];
  for (const node of svg.querySelectorAll('[data-car]')) {
    const car = cars.get(Number(node.dataset.car));
    if (car) frame.markers.push({node, car, transform: node.getAttribute('transform')});
  }
}

export function moveMapMarkers({feed, minX, maxZ, k, markers}: Row, placed: (feed: Row, car: Row, now: number) => number[], now: number) {
  for (const marker of markers) {
    const [x, z] = placed(feed, marker.car, now);
    const transform = `translate(${(30 + (x - minX) * k).toFixed(1)},${(30 + (maxZ - z) * k).toFixed(1)})`;
    if (transform === marker.transform) continue;
    marker.node.setAttribute('transform', transform);
    marker.transform = transform;
  }
}
