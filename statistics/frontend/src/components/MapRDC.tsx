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

// Reference Image 1 sequential Lavender -> Mauve -> Deep Plum ramp; pale neutral for 0 registrations
const CLASSES = ['#E8D6F1', '#C8A1DC', '#9566A8', '#4A1D6B'];
const NO_DATA = '#F1F2FA';
const SELECTED = '#0879B9';

const CENTER: [number, number] = [-4.0383, 21.7587];
const fmt = new Intl.NumberFormat('fr-FR');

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

export default function MapRDC({
  data,
  selectedProvince,
  selectedTerritory,
  onSelectTerritory,
}: {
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
      .then(([t, p]) => {
        setTerritories(t);
        setOutlines(p);
      })
      .catch(() => setMissing(true));
  }, []);

  const byPcode = useMemo(() => new Map(data.map((d) => [d.pcode, d])), [data]);
  // Province outlines carry the province P-code: the first four characters of its territories'.
  const provincePcode = useMemo(
    () => data.find((d) => d.province_id === selectedProvince)?.pcode.slice(0, 4) ?? '',
    [data, selectedProvince]
  );
  const focus = useMemo(() => {
    if (selectedTerritory && territories) {
      const pcode = data.find((d) => d.area_id === selectedTerritory)?.pcode;
      const f = territories.features.find((t: any) => t.properties.pcode === pcode);
      if (f) return f;
    }
    return (provincePcode && outlines?.features.find((f: any) => f.properties.pcode === provincePcode)) || null;
  }, [selectedTerritory, provincePcode, territories, outlines, data]);

  const max = useMemo(() => Math.max(0, ...data.map((d) => d.population)), [data]);
  const minActive = useMemo(() => {
    const actives = data.map((d) => d.population).filter((n) => n > 0);
    return actives.length > 0 ? Math.min(...actives) : 0;
  }, [data]);

  const style = (feature: any) => {
    const stat = byPcode.get(feature.properties.pcode);
    const inFocus = !selectedProvince || stat?.province_id === selectedProvince;
    const isSelected = !!selectedTerritory && stat?.area_id === selectedTerritory;
    const cls = classOf(stat?.population ?? 0, max);
    return {
      fillColor: isSelected ? SELECTED : cls < 0 ? NO_DATA : CLASSES[cls],
      fillOpacity: isSelected ? 0.92 : inFocus ? 0.8 : 0.16,
      color: '#FFFFFF',
      weight: isSelected ? 2.2 : 0.7,
    };
  };

  const onEachFeature = (feature: any, layer: any) => {
    const p = feature.properties;
    const stat = byPcode.get(p.pcode);
    layer.bindTooltip(
      `
      <div style="font-size:12px;line-height:1.4;color:#1B2432;">
        <strong style="color:#06485A;">${p.name}</strong>
        <span style="color:#5A647A;"> · ${p.province}</span><br/>
        ${
          stat
            ? `Population enregistrée : <strong style="color:#4A1D6B;">${fmt.format(stat.population)}</strong><br/>Parents : ${fmt.format(stat.parents_count)} · Enfants : ${fmt.format(stat.children_count)}`
            : 'Hors de votre zone ou non relié'
        }
      </div>`,
      { sticky: true }
    );
    if (stat && onSelectTerritory) {
      layer.on('click', () => onSelectTerritory(stat.province_id, stat.area_id));
    }
  };

  // GeoJSON layers do not restyle on prop changes; a new key redraws them.
  const layerKey = `${selectedProvince}|${selectedTerritory}|${max}|${data.length}`;

  return (
    <div className="w-full h-full flex flex-col gap-2">
      <div className="w-full flex-1 min-h-[280px] relative z-0 rounded-lg overflow-hidden border border-[#E4E7F4]">
        <MapContainer center={CENTER} zoom={5} style={{ height: '100%', width: '100%' }}>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> · Limites : <a href="https://data.humdata.org/dataset/cod-ab-cod">OCHA COD-AB</a>'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            referrerPolicy="strict-origin-when-cross-origin"
          />
          {territories && <GeoJSON key={layerKey} data={territories} style={style} onEachFeature={onEachFeature} />}
          {outlines && (
            <GeoJSON
              key={`provinces|${provincePcode}`}
              data={outlines}
              interactive={false}
              style={(f: any) =>
                f.properties.pcode === provincePcode
                  ? { fill: false, color: '#0879B9', weight: 3, opacity: 1 }
                  : { fill: false, color: '#06485A', weight: 1.2, opacity: 0.72 }
              }
            />
          )}
          <FitToSelection feature={focus} />
        </MapContainer>

        {missing && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#F5F6FC]/90 z-[1000]">
            <div className="text-center p-4 border border-[#D5D8EC] bg-white rounded-lg shadow-xs">
              <p className="text-[#DC2626] font-semibold text-sm mb-1">Carte des territoires indisponible</p>
              <p className="text-xs text-[#5A647A]">Générez-la avec database/etl/build_territory_map.py</p>
            </div>
          </div>
        )}
      </div>

      {/* Reference Image 1 gradient legend strip directly below map */}
      {territories && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#5A647A]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#1B2432]">Population enregistrée</span>
            <span className="tabular-nums">{fmt.format(minActive)}</span>
            <div
              className="w-28 sm:w-36 h-2.5 rounded-xs border border-[#D5D8EC]"
              style={{
                background: 'linear-gradient(90deg, #F1F2FA 0%, #E8D6F1 25%, #C8A1DC 50%, #9566A8 75%, #4A1D6B 100%)',
              }}
            />
            <span className="tabular-nums font-semibold text-[#1B2432]">{fmt.format(max)}</span>
          </div>
          <div className="flex items-center gap-3 text-[10.5px]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs inline-block bg-[#F1F2FA] border border-[#D5D8EC]" /> 0 enreg.
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs inline-block bg-[#0879B9]" /> Sélection
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
