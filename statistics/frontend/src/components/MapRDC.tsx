import { useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, GeoJSON, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/** Registered population per territory, from /api/stats/map/territories. */
export interface TerritoryStat {
  area_id: string;
  pcode: string;
  name: string;
  kind: 'TERRITORY' | 'CITY';
  province_id: string;
  province_name: string;
  parents_count: number;
  children_count: number;
  population: number;
}

// Sequential blues, light → dark; grey means no registration yet.
const CLASSES = ['#DBEAFE', '#93C5FD', '#3B82F6', '#0B3056'];
const NO_DATA = '#E2E8F0';
const SELECTED = '#D97706';

const CENTER: [number, number] = [-4.0383, 21.7587];

/** Zooms onto the selected province or territory, and back out to the whole country. */
function FitToSelection({ feature }: { feature: any }) {
  const map = useMap();
  useEffect(() => {
    if (feature) map.fitBounds(L.geoJSON(feature).getBounds(), { padding: [20, 20], maxZoom: 9 });
    else map.setView(CENTER, 5);
  }, [feature, map]);
  return null;
}

/** Colour classes relative to the busiest territory, so small pilot numbers still show contrast. */
function classOf(population: number, max: number) {
  if (!population || !max) return -1;
  const ratio = population / max;
  return ratio > 0.75 ? 3 : ratio > 0.4 ? 2 : ratio > 0.15 ? 1 : 0;
}

export default function MapRDC({ data, selectedProvince, selectedTerritory, onSelectTerritory }: {
  data: TerritoryStat[];
  selectedProvince: string;
  selectedTerritory: string;
  onSelectTerritory?: (provinceId: string, areaId: string) => void;
}) {
  const [territories, setTerritories] = useState<any>(null);
  const [outlines, setOutlines] = useState<any>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    // Built from OCHA COD-AB by database/etl/build_territory_map.py.
    Promise.all([fetch('/rdc_territories.geojson'), fetch('/rdc_provinces_outline.geojson')])
      .then(([t, p]) => Promise.all([t.json(), p.json()]))
      .then(([t, p]) => { setTerritories(t); setOutlines(p); })
      .catch(() => setMissing(true));
  }, []);

  const byPcode = useMemo(() => new Map(data.map((d) => [d.pcode, d])), [data]);
  // Province outlines carry the province P-code: the first four characters of its territories'.
  const provincePcode = useMemo(
    () => data.find((d) => d.province_id === selectedProvince)?.pcode.slice(0, 4) ?? '',
    [data, selectedProvince]);
  const focus = useMemo(() => {
    if (selectedTerritory && territories) {
      const pcode = data.find((d) => d.area_id === selectedTerritory)?.pcode;
      const f = territories.features.find((t: any) => t.properties.pcode === pcode);
      if (f) return f;
    }
    return (provincePcode && outlines?.features.find((f: any) => f.properties.pcode === provincePcode)) || null;
  }, [selectedTerritory, provincePcode, territories, outlines, data]);
  const max = useMemo(() => Math.max(0, ...data.map((d) => d.population)), [data]);

  const style = (feature: any) => {
    const stat = byPcode.get(feature.properties.pcode);
    const inFocus = !selectedProvince || stat?.province_id === selectedProvince;
    const isSelected = !!selectedTerritory && stat?.area_id === selectedTerritory;
    const cls = classOf(stat?.population ?? 0, max);
    return {
      fillColor: isSelected ? SELECTED : cls < 0 ? NO_DATA : CLASSES[cls],
      fillOpacity: isSelected ? 0.9 : inFocus ? 0.75 : 0.15,
      color: '#FFFFFF',
      weight: isSelected ? 2 : 0.6,
    };
  };

  const onEachFeature = (feature: any, layer: any) => {
    const p = feature.properties;
    const stat = byPcode.get(p.pcode);
    layer.bindTooltip(`
      <div class="text-sm">
        <strong class="text-pdl-primary">${p.name}</strong> <span class="text-pdl-text-muted">${p.province}</span><br/>
        ${stat
          ? `Population enregistrée : <strong>${stat.population}</strong><br/>Parents : ${stat.parents_count} · Enfants : ${stat.children_count}`
          : 'Hors de votre zone ou non relié'}
      </div>`, { sticky: true });
    if (stat && onSelectTerritory) {
      layer.on('click', () => onSelectTerritory(stat.province_id, stat.area_id));
    }
  };

  // GeoJSON layers do not restyle on prop changes; a new key redraws them.
  const layerKey = `${selectedProvince}|${selectedTerritory}|${max}|${data.length}`;

  return (
    <div className="w-full h-full relative z-0">
      <MapContainer center={CENTER} zoom={5} style={{ height: '100%', width: '100%', borderRadius: '0.5rem' }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> · Limites : <a href="https://data.humdata.org/dataset/cod-ab-cod">OCHA COD-AB</a> (CC BY-IGO)'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          // OSM's tile policy requires a Referer, which the site-wide Referrer-Policy (same-origin)
          // withholds; the tiles alone send the origin (no path), as browsers do by default.
          referrerPolicy="strict-origin-when-cross-origin"
        />
        {territories && <GeoJSON key={layerKey} data={territories} style={style} onEachFeature={onEachFeature} />}
        {outlines && <GeoJSON key={`provinces|${provincePcode}`} data={outlines} interactive={false}
                              style={(f: any) => f.properties.pcode === provincePcode
                                ? { fill: false, color: SELECTED, weight: 3.5, opacity: 1 }
                                : { fill: false, color: '#0B3056', weight: 1.4, opacity: 0.8 }} />}
        <FitToSelection feature={focus} />
      </MapContainer>

      {territories && (
        <div className="absolute bottom-3 left-3 z-[1000] bg-white/95 rounded shadow-sm border border-pdl-border p-2 text-xs">
          <p className="font-semibold mb-1">Population enregistrée par territoire</p>
          <div className="flex items-center gap-1">
            <span className="inline-block w-4 h-3" style={{ background: NO_DATA }} /> 0
            {CLASSES.map((c) => <span key={c} className="inline-block w-4 h-3" style={{ background: c }} />)}
            <span>{max}</span>
          </div>
        </div>
      )}

      {missing && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-50 bg-opacity-80 z-[1000] rounded-lg">
          <div className="text-center p-4 border border-pdl-border bg-white rounded shadow-sm">
            <p className="text-pdl-danger font-semibold mb-2">Carte des territoires indisponible</p>
            <p className="text-xs text-pdl-text-muted">Générez-la avec database/etl/build_territory_map.py</p>
          </div>
        </div>
      )}
    </div>
  );
}
