/** Sphere maths for the home globe, kept free of three.js so it stays in the main bundle's reach without the 3D chunk. */

/** Latitude/longitude to a point on a sphere (same convention as the Aceternity 3D Globe it was adapted from). */
export function latLngToVector3(lat: number, lng: number, radius: number) {
  const phi = (90 - lat) * (Math.PI / 180)
  const theta = (lng + 180) * (Math.PI / 180)
  return { x: -(radius * Math.sin(phi) * Math.cos(theta)), y: radius * Math.cos(phi), z: radius * Math.sin(phi) * Math.sin(theta) }
}

/** Rotation that turns a place towards the camera (+z), so the busiest public place is in view first; a gentle tilt for latitude. */
export function facingRotation(lat: number, lng: number) {
  const v = latLngToVector3(lat, lng, 1)
  return { y: -Math.atan2(v.x, v.z), x: ((lat * Math.PI) / 180) * 0.5 }
}
