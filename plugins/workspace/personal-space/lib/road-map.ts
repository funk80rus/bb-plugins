/**
<module id="travel.road_map" domain="dom.travel" layer="layer.data" tech="tech.node_stdlib">
  <purpose>Describe and decode the offline road map saved for a trip, so the route picture can draw real roads and rivers without a map service.</purpose>
  <context>Lines use Google's encoded polyline format with precision 5, one string per feature.</context>
  <requirements refs="spec.trip.route_viz"/>
  <map>
    <entry name="roadMapSchema" kind="const">Shape of a saved road map.</entry>
    <entry name="RoadMap" kind="class">Parsed road map.</entry>
    <entry name="decodeLine" kind="func">Points of one encoded line; throws when it is cut off.</entry>
  </map>
</module>
*/
import { z } from "zod";

// Offline layers use Google encoded polyline precision 5, one string per feature.
const line = z.string().regex(/^[?-~]+$/);
export const roadMapSchema = z.object({
  km: z.number().positive(),
  route: line,
  roads: z.array(line),
  rivers: z.array(line),
  access: z.record(z.string(), z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])),
});
export type RoadMap = z.infer<typeof roadMapSchema>;

export function decodeLine(line: string) {
  let i = 0, lat = 0, lng = 0;
  function delta() {
    let value = 0;
    for (let shift = 0; shift <= 25 && i < line.length; shift += 5) {
      const n = line.charCodeAt(i++) - 63;
      value |= (n & 31) << shift;
      if (n < 32) return value & 1 ? ~(value >>> 1) : value >>> 1;
    }
    throw new Error("Invalid polyline");
  }
  const points = [];
  while (i < line.length) {
    lat += delta();
    lng += delta();
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}
