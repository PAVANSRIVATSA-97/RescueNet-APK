import type { LatLng } from '@/lib/types';
import { LEAFLET_CSS, LEAFLET_JS } from './leafletAssets';

/**
 * OpenStreetMap's standard tiles. Allowed under the OSM tile usage policy because
 * requests come from a WebView that sends an identifying User-Agent ("RescuNet/1.0",
 * set in LeafletMap) and a Referer (the page's baseUrl), and the map shows attribution.
 * Override with EXPO_PUBLIC_TILE_URL to use another {z}/{x}/{y} raster provider.
 */
export const TILE_URL = process.env.EXPO_PUBLIC_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export function buildHtml(center: LatLng, zoom: number, dark: boolean): string {
  const bg = dark ? '#1B1D22' : '#E8E6E1';
  return `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>${LEAFLET_CSS}
html,body,#map{margin:0;padding:0;height:100%;width:100%;background:${bg};}
.bpw{position:relative;width:36px;height:36px;transform-origin:50% 120%;}
.pend{position:absolute;right:-7px;top:-7px;width:18px;height:18px;border-radius:50%;background:#F59E0B;border:2px solid #fff;box-sizing:border-box;display:flex;align-items:center;justify-content:center;font-size:9px;line-height:1;box-shadow:0 1px 3px rgba(0,0,0,.4)}
.bpw.pulse{animation:breathe 1.8s ease-in-out infinite}
.bpw.sel{transform:scale(1.25)}
.bpw.done{opacity:.9}
.bp{box-sizing:border-box;width:36px;height:36px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:3px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:-1px 3px 7px rgba(0,0,0,.45);}
.bp svg{width:19px;height:19px;transform:rotate(45deg);fill:#fff;}
@keyframes breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.14)}}
.cross{position:absolute;left:50%;top:50%;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#2563EB;border:2px solid #fff;box-shadow:0 0 0 1px rgba(37,99,235,.6);pointer-events:none;z-index:650;display:none}
.cross:before,.cross:after{content:'';position:absolute;background:rgba(37,99,235,.75)}
.cross:before{left:3px;top:-9px;width:2px;height:26px}
.cross:after{top:3px;left:-9px;height:2px;width:26px}
body.dark .cross{background:#60A5FA}
.me{width:14px;height:14px;border-radius:50%;background:#2563EB;border:3px solid #fff;box-shadow:0 0 0 8px rgba(37,99,235,.25);}
.pin{font-size:34px;line-height:1;filter:drop-shadow(0 2px 2px rgba(0,0,0,.4))}
.leaflet-control-attribution{font-size:10px}
/* OSM has no dark style: invert the tiles only (markers keep their colors). */
body.dark .leaflet-tile-pane{filter:invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%)}
body.dark .leaflet-control-attribution{background:rgba(20,20,24,.8);color:#aaa}
body.dark .leaflet-control-attribution a{color:#8ab4f8}
</style></head><body class="${dark ? 'dark' : ''}"><div id="map"></div><div class="cross" id="cross"></div>
<script>${LEAFLET_JS}</script>
<script>
(function(){
  function post(o){ window.ReactNativeWebView.postMessage(JSON.stringify(o)); }
  var map = L.map('map', { zoomControl:false, worldCopyJump:true, minZoom:2 }).setView([${center.latitude}, ${center.longitude}], ${zoom});
  map.attributionControl.setPrefix(false);
  var tiles = L.tileLayer(${JSON.stringify(TILE_URL)}, { maxZoom:19, attribution:${JSON.stringify(ATTRIBUTION)} }).addTo(map);
  var group = L.layerGroup().addTo(map);
  var me = null, pin = null, circle = null, dark = ${dark};
  function circleStyle(){ return dark
    ? { color:'#60A5FA', weight:1.5, opacity:.9, fillColor:'#60A5FA', fillOpacity:.10, dashArray:'6 6' }
    : { color:'#2563EB', weight:1.5, opacity:.85, fillColor:'#2563EB', fillOpacity:.07, dashArray:'6 6' }; }
  // The circle and the centre feed follow the map centre while it moves.
  var lastSent = 0, pending = null;
  function sendCenter(force){
    var now = Date.now();
    if (!force && now - lastSent < 120) { if (!pending) pending = setTimeout(function(){ pending = null; sendCenter(true); }, 120); return; }
    lastSent = now; var c = map.getCenter(); post({ type:'center', lat:c.lat, lng:c.lng });
  }
  map.on('move', function(){ if (circle) circle.setLatLng(map.getCenter()); sendCenter(false); });
  map.on('moveend', function(){ if (circle) circle.setLatLng(map.getCenter()); sendCenter(true); });
  map.on('click', function(e){ post({ type:'press', lat:e.latlng.lat, lng:e.latlng.lng }); });
  function pinHtml(m){
    var cls = 'bpw' + (m.pulse ? ' pulse' : '') + (m.selected ? ' sel' : '') + (m.resolved ? ' done' : '');
    return '<div class="'+cls+'"><div class="bp" style="background:'+m.color+'"><svg viewBox="0 0 24 24"><path d="'+m.icon+'"/></svg></div>'+(m.pending ? '<div class="pend">⏳</div>' : '')+'</div>';
  }
  window.rn = {
    setDark: function(on){ dark = on; if (circle) circle.setStyle(circleStyle()); var bg = on ? '#1B1D22' : '#E8E6E1'; document.body.classList.toggle('dark', on); document.body.style.background = bg; document.getElementById('map').style.background = bg; },
    setMarkers: function(list){
      group.clearLayers();
      list.forEach(function(m){
        var icon = L.divIcon({ className:'', html:pinHtml(m), iconSize:[36,36], iconAnchor:[18,43] });
        L.marker([m.latitude, m.longitude], { icon:icon, keyboard:false, zIndexOffset: m.selected ? 900 : m.pulse ? 500 : m.resolved ? -100 : 0 })
          .on('click', function(){ post({ type:'marker', id:m.id }); })
          .addTo(group);
      });
    },
    setRadius: function(meters){
      var cross = document.getElementById('cross');
      if (!meters) { if (circle) { map.removeLayer(circle); circle = null; } cross.style.display = 'none'; return; }
      if (!circle) circle = L.circle(map.getCenter(), Object.assign({ radius:meters, interactive:false }, circleStyle())).addTo(map);
      else circle.setRadius(meters);
      cross.style.display = 'block';
      sendCenter(true);
    },
    setUser: function(c){
      if (!c) { if (me) { map.removeLayer(me); me = null; } return; }
      if (me) { me.setLatLng([c.latitude, c.longitude]); return; }
      me = L.marker([c.latitude, c.longitude], { icon:L.divIcon({ className:'', html:'<div class="me"></div>', iconSize:[20,20], iconAnchor:[10,10] }), interactive:false, zIndexOffset:1000 }).addTo(map);
    },
    setPin: function(c){
      if (!c) { if (pin) { map.removeLayer(pin); pin = null; } return; }
      if (pin) { pin.setLatLng([c.latitude, c.longitude]); return; }
      pin = L.marker([c.latitude, c.longitude], { draggable:true, icon:L.divIcon({ className:'', html:'<div class="pin">📍</div>', iconSize:[34,34], iconAnchor:[17,32] }), zIndexOffset:2000 }).addTo(map);
      pin.on('dragend', function(){ var p = pin.getLatLng(); post({ type:'pinMove', lat:p.lat, lng:p.lng }); });
    },
    flyTo: function(lat, lng, zoom, offsetY){
      var z = zoom || map.getZoom();
      var pt = map.project([lat, lng], z).add([0, offsetY || 0]);
      map.flyTo(map.unproject(pt, z), z, { duration:0.6 });
    },
    jumpTo: function(lat, lng, zoom){
      map.setView([lat, lng], zoom || map.getZoom(), { animate:false });
    }
  };
  post({ type:'ready' });
  sendCenter(true);
})();
</script></body></html>`;
}
