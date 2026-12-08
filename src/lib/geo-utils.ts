export function computeDistanceKm(a: [number, number], b: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isSignificantGpsMove(
  prev: [number, number] | null,
  next: [number, number],
  thresholdKm = 0.05,
): boolean {
  if (!prev) return true;
  return computeDistanceKm(prev, next) >= thresholdKm;
}

export function computeCircuitDistanceKm(
  stops: ReadonlyArray<[number, number]>,
  startCoords?: [number, number] | null,
): number {
  if (stops.length === 0) return 0;
  let total = 0;
  let prev: [number, number] | null = startCoords ?? null;
  for (const coords of stops) {
    if (prev) {
      total += computeDistanceKm(prev, coords);
    }
    prev = coords;
  }
  return total;
}

export function optimizeNearestNeighborCircuit<T>(
  items: ReadonlyArray<T>,
  getCoords: (item: T) => [number, number] | null | undefined,
  startCoords?: [number, number] | null,
): T[] {
  if (items.length <= 1) return [...items];

  const withCoords: Array<{ item: T; coords: [number, number] }> = [];
  const withoutCoords: T[] = [];

  for (const item of items) {
    const c = getCoords(item);
    if (
      Array.isArray(c) &&
      c.length === 2 &&
      Number.isFinite(c[0]) &&
      Number.isFinite(c[1])
    ) {
      withCoords.push({ item, coords: c });
    } else {
      withoutCoords.push(item);
    }
  }

  if (withCoords.length <= 1) {
    return [...withCoords.map((e) => e.item), ...withoutCoords];
  }

  const remaining = [...withCoords];
  const ordered: T[] = [];
  let cursor: [number, number];

  if (
    Array.isArray(startCoords) &&
    startCoords.length === 2 &&
    Number.isFinite(startCoords[0]) &&
    Number.isFinite(startCoords[1])
  ) {
    cursor = startCoords;
  } else {
    const first = remaining.shift()!;
    ordered.push(first.item);
    cursor = first.coords;
  }

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = computeDistanceKm(cursor, remaining[0].coords);
    for (let i = 1; i < remaining.length; i++) {
      const dist = computeDistanceKm(cursor, remaining[i].coords);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    ordered.push(picked.item);
    cursor = picked.coords;
  }

  return [...ordered, ...withoutCoords];
}

