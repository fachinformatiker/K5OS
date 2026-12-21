/**
 * Zero-dependency interactive OpenStreetMap tile picker for APRS coordinates.
 * Renders a 3x3 grid of OSM PNG tiles, plots your TX beacon pin and heard KISS
 * stations, and emits lat/lon when the user clicks anywhere on the map.
 */

export interface MapStation {
  call: string;
  lat: number;
  lon: number;
}

export interface AprsMapOptions {
  container: HTMLElement;
  lat: number;
  lon: number;
  zoom?: number;
  onPick: (lat: number, lon: number) => void;
}

const TILE_SIZE = 256;

function latLonToWorldPx(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clampedLat * Math.PI) / 180;
  const n = Math.pow(2, zoom);
  return {
    x: ((lon + 180) / 360) * n * TILE_SIZE,
    y: ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n * TILE_SIZE,
  };
}

function worldPxToLatLon(x: number, y: number, zoom: number): { lat: number; lon: number } {
  const n = Math.pow(2, zoom);
  const lon = (x / (n * TILE_SIZE)) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / (n * TILE_SIZE))));
  return {
    lat: (latRad * 180) / Math.PI,
    lon,
  };
}

export class AprsMapPicker {
  private container: HTMLElement;
  private viewport: HTMLDivElement;
  private tilesLayer: HTMLDivElement;
  private pinsLayer: HTMLDivElement;
  private zoomLabel: HTMLSpanElement;
  private lat: number;
  private lon: number;
  private zoom: number;
  private stations: MapStation[] = [];
  private onPick: (lat: number, lon: number) => void;

  constructor(opts: AprsMapOptions) {
    this.container = opts.container;
    this.lat = Number.isFinite(opts.lat) ? opts.lat : 52.52;
    this.lon = Number.isFinite(opts.lon) ? opts.lon : 13.405;
    this.zoom = opts.zoom ?? 11;
    this.onPick = opts.onPick;

    this.container.classList.add("aprs-map-wrap");

    const bar = document.createElement("div");
    bar.className = "aprs-map-bar";
    const btnIn = document.createElement("button");
    btnIn.type = "button";
    btnIn.className = "btn";
    btnIn.textContent = "+";
    btnIn.title = "Zoom in";
    btnIn.addEventListener("click", () => this.setZoom(this.zoom + 1));

    const btnOut = document.createElement("button");
    btnOut.type = "button";
    btnOut.className = "btn";
    btnOut.textContent = "−";
    btnOut.title = "Zoom out";
    btnOut.addEventListener("click", () => this.setZoom(this.zoom - 1));

    this.zoomLabel = document.createElement("span");
    this.zoomLabel.className = "mono muted";
    this.zoomLabel.style.marginLeft = "0.25rem";

    const hint = document.createElement("span");
    hint.className = "mono muted";
    hint.textContent = "Click map to set beacon position";

    bar.append(btnIn, btnOut, this.zoomLabel, hint);

    this.viewport = document.createElement("div");
    this.viewport.className = "aprs-map-viewport";
    this.tilesLayer = document.createElement("div");
    this.tilesLayer.className = "aprs-map-tiles";
    this.pinsLayer = document.createElement("div");
    this.pinsLayer.className = "aprs-map-pins";
    this.viewport.append(this.tilesLayer, this.pinsLayer);

    this.viewport.addEventListener("click", (ev) => {
      const rect = this.viewport.getBoundingClientRect();
      const dx = ev.clientX - rect.left - rect.width / 2;
      const dy = ev.clientY - rect.top - rect.height / 2;
      const center = latLonToWorldPx(this.lat, this.lon, this.zoom);
      const picked = worldPxToLatLon(center.x + dx, center.y + dy, this.zoom);
      this.lat = Math.max(-85, Math.min(85, picked.lat));
      this.lon = Math.max(-180, Math.min(180, picked.lon));
      this.render();
      this.onPick(this.lat, this.lon);
    });

    const attr = document.createElement("div");
    attr.className = "aprs-map-attr";
    attr.innerHTML = 'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';

    this.container.replaceChildren(bar, this.viewport, attr);
    this.render();
  }

  public setPosition(lat: number, lon: number): void {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    this.lat = Math.max(-85, Math.min(85, lat));
    this.lon = Math.max(-180, Math.min(180, lon));
    this.render();
  }

  public addStation(station: MapStation): void {
    const existing = this.stations.findIndex((s) => s.call === station.call);
    if (existing >= 0) {
      this.stations[existing] = station;
    } else {
      this.stations.push(station);
    }
    this.renderPins();
  }

  private setZoom(next: number): void {
    this.zoom = Math.max(2, Math.min(17, next));
    this.render();
  }

  private render(): void {
    this.zoomLabel.textContent = `z${this.zoom}`;
    const width = this.viewport.clientWidth || 680;
    const height = this.viewport.clientHeight || 220;
    const center = latLonToWorldPx(this.lat, this.lon, this.zoom);
    const topLeftX = center.x - width / 2;
    const topLeftY = center.y - height / 2;

    const n = Math.pow(2, this.zoom);
    const startTx = Math.floor(topLeftX / TILE_SIZE);
    const endTx = Math.floor((topLeftX + width) / TILE_SIZE);
    const startTy = Math.floor(topLeftY / TILE_SIZE);
    const endTy = Math.floor((topLeftY + height) / TILE_SIZE);

    this.tilesLayer.textContent = "";
    for (let ty = startTy; ty <= endTy; ty++) {
      if (ty < 0 || ty >= n) continue;
      for (let tx = startTx; tx <= endTx; tx++) {
        const wrappedX = ((tx % n) + n) % n;
        const img = document.createElement("img");
        img.src = `https://tile.openstreetmap.org/${this.zoom}/${wrappedX}/${ty}.png`;
        img.alt = "";
        img.draggable = false;
        img.style.left = `${Math.round(tx * TILE_SIZE - topLeftX)}px`;
        img.style.top = `${Math.round(ty * TILE_SIZE - topLeftY)}px`;
        this.tilesLayer.appendChild(img);
      }
    }
    this.renderPins();
  }

  private renderPins(): void {
    const width = this.viewport.clientWidth || 680;
    const height = this.viewport.clientHeight || 220;
    const center = latLonToWorldPx(this.lat, this.lon, this.zoom);
    const topLeftX = center.x - width / 2;
    const topLeftY = center.y - height / 2;

    this.pinsLayer.textContent = "";

    const homePin = document.createElement("div");
    homePin.className = "aprs-pin aprs-pin-home";
    homePin.title = `Beacon: ${this.lat.toFixed(4)}, ${this.lon.toFixed(4)}`;
    homePin.style.left = `${Math.round(width / 2)}px`;
    homePin.style.top = `${Math.round(height / 2)}px`;
    this.pinsLayer.appendChild(homePin);

    for (const st of this.stations) {
      const px = latLonToWorldPx(st.lat, st.lon, this.zoom);
      const sx = px.x - topLeftX;
      const sy = px.y - topLeftY;
      if (sx < -20 || sy < -20 || sx > width + 20 || sy > height + 20) continue;
      const pin = document.createElement("div");
      pin.className = "aprs-pin aprs-pin-station";
      pin.title = `${st.call} (${st.lat.toFixed(4)}, ${st.lon.toFixed(4)})`;
      pin.textContent = st.call;
      pin.style.left = `${Math.round(sx)}px`;
      pin.style.top = `${Math.round(sy)}px`;
      this.pinsLayer.appendChild(pin);
    }
  }
}
