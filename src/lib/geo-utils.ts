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

function runGreedyNearestNeighbor<T>(
  entries: ReadonlyArray<{ item: T; coords: [number, number] }>,
  initialCursor: [number, number],
  initialPickIndex?: number,
): Array<{ item: T; coords: [number, number] }> {
  const remaining = [...entries];
  const ordered: Array<{ item: T; coords: [number, number] }> = [];
  let cursor = initialCursor;

  if (
    typeof initialPickIndex === "number" &&
    initialPickIndex >= 0 &&
    initialPickIndex < remaining.length
  ) {
    const [first] = remaining.splice(initialPickIndex, 1);
    ordered.push(first);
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
    ordered.push(picked);
    cursor = picked.coords;
  }

  return ordered;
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

  const hasStartCoords =
    Array.isArray(startCoords) &&
    startCoords.length === 2 &&
    Number.isFinite(startCoords[0]) &&
    Number.isFinite(startCoords[1]);

  if (hasStartCoords) {
    const ordered = runGreedyNearestNeighbor(withCoords, startCoords);
    return [...ordered.map((e) => e.item), ...withoutCoords];
  }

  // Without a fixed GPS origin, evaluate every stop as a candidate start (bounded <= 15 stops)
  // so arbitrary first-queued items do not trap the route in a suboptimal path.
  const maxCandidates =
    withCoords.length <= 15 ? withCoords.length : 1;
  let bestOrdered = runGreedyNearestNeighbor(
    withCoords,
    withCoords[0].coords,
    0,
  );
  let bestDist = computeCircuitDistanceKm(bestOrdered.map((e) => e.coords));

  for (let startIdx = 1; startIdx < maxCandidates; startIdx++) {
    const candidate = runGreedyNearestNeighbor(
      withCoords,
      withCoords[startIdx].coords,
      startIdx,
    );
    const dist = computeCircuitDistanceKm(candidate.map((e) => e.coords));
    if (dist + 1e-6 < bestDist) {
      bestDist = dist;
      bestOrdered = candidate;
    }
  }

  return [...bestOrdered.map((e) => e.item), ...withoutCoords];
}

/**
 * Builds a direct Google Maps 360° curb-level Street View panorama URL from [lat, lng].
 */
export function buildStreetViewPanoUrl(
  coords: readonly [number, number] | null | undefined,
): string | null {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lat = Number(coords[0]);
  const lng = Number(coords[1]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180 ||
    (lat === 0 && lng === 0)
  ) {
    return null;
  }
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

function isValidLatLngPair(
  coords: readonly [number, number] | null | undefined,
): coords is readonly [number, number] {
  if (!Array.isArray(coords) || coords.length < 2) return false;
  const lat = Number(coords[0]);
  const lng = Number(coords[1]);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)
  );
}

/**
 * Builds a Google Maps walking directions URL from `[lat, lng]` tuples, optionally anchored
 * at the athlete's live GPS `origin`.
 */
export function buildMultiStopWalkingUrl(
  origin: readonly [number, number] | null | undefined,
  stops: ReadonlyArray<readonly [number, number]>,
): string | null {
  const validStops = stops.filter(isValidLatLngPair);
  if (validStops.length === 0) return null;
  const originParam = isValidLatLngPair(origin)
    ? `&origin=${encodeURIComponent(`${origin[0]},${origin[1]}`)}`
    : "";
  const dest = validStops[validStops.length - 1];
  const destParam = `&destination=${encodeURIComponent(`${dest[0]},${dest[1]}`)}`;
  if (validStops.length === 1) {
    return `https://www.google.com/maps/dir/?api=1${originParam}${destParam}&travelmode=walking`;
  }
  const waypoints = validStops
    .slice(0, -1)
    .map(([lat, lng]) => `${lat},${lng}`)
    .join("|");
  return `https://www.google.com/maps/dir/?api=1${originParam}${destParam}&waypoints=${encodeURIComponent(waypoints)}&travelmode=walking`;
}



