export function forceLayout(nodes, edges, { width, height, iterations = 300, seed = 1 }) {
  let state = 2166136261;
  for (const char of String(seed)) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }

  const points = nodes.map(({ k }) => ({ k, x: width * random(), y: height * random(), dx: 0, dy: 0 }));
  if (!points.length) return [];
  const byKey = new Map(points.map(point => [point.k, point]));
  const links = edges.map(({ a, b, w }) => [byKey.get(a), byKey.get(b), w]).filter(([a, b]) => a && b);
  const spacing = Math.sqrt(width * height / points.length) || 1;
  const margin = Math.min(28, width / 2, height / 2);
  const clamp = (value, extent) => Math.max(margin, Math.min(extent - margin, value));

  function applyForce(a, b, strength, dx, dy, distance) {
    const x = strength * dx / distance;
    const y = strength * dy / distance;
    a.dx += x;
    a.dy += y;
    b.dx -= x;
    b.dy -= y;
  }

  for (let step = 0; step < iterations; step++) {
    for (const point of points) {
      point.dx = (width / 2 - point.x) * 0.15;
      point.dy = (height / 2 - point.y) * 0.15;
    }
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const a = points[i];
        const b = points[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const distance = Math.max(1, Math.hypot(dx, dy));
        applyForce(a, b, spacing ** 2 / distance, dx, dy, distance);
      }
    }
    for (const [a, b, weight] of links) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      applyForce(a, b, (distance - spacing) * Math.sqrt(weight), dx, dy, distance);
    }
    const limit = Math.max(width, height) * 0.07 * (1 - step / iterations);
    for (const point of points) {
      const scale = Math.min(1, limit / (Math.hypot(point.dx, point.dy) || 1));
      point.x = clamp(point.x + point.dx * scale, width);
      point.y = clamp(point.y + point.dy * scale, height);
    }
  }
  return points.map(({ k, x, y }) => ({ k, x, y }));
}
