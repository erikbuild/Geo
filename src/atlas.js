'use strict';

// Render the two flat, georeferenced rasters in the same projection as the
// overlays. The illumination mask lives in Sun-relative coordinates, so the
// map can be dragged or zoomed without recalculating any solar angles.
class Atlas {
  constructor(canvas, ruler, images, actions) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ruler = ruler;
    this.images = images;
    this.actions = actions;
    this.zoom = 1;
    this.offset = 0;
    this.north = 7;
    this.peters = false;
    this.hits = [];
    this.ratio = 1;
    this.buildBorders();
    this.mask = document.createElement('canvas');
    this.haze = document.createElement('canvas');
    this.buildMask(0);
    this.bind();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.observer.observe(ruler);
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.w = w;
    this.h = h;
    this.ruler.style.width = this.peters ? w + 'px' : '';
    this.ratio = Math.min(window.devicePixelRatio || 1, 2.5, Math.sqrt(14745600 / (w * h)));
    for (const element of [this.canvas, this.ruler]) {
      element.width = Math.round(element.clientWidth * this.ratio);
      element.height = Math.round(element.clientHeight * this.ratio);
      element.getContext('2d').setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    }
    this.update();
  }

  update() {
    if (!this.state || !this.w) return;
    this.dx = (this.w * this.zoom) / 360;
    const span = this.peters ? 180 : GeoLine.clamp((360 * this.h) / this.w, 138, 161);
    this.dy = (this.h * this.zoom) / span;
    const limit = 90 - span / this.zoom / 2;
    this.north = GeoLine.clamp(this.north, -limit, limit);
    this.center = GeoLine.wrap(this.offset + (this.state.layers.follow ? this.state.sky.sun.lon : 0));
    // A WebKit window can load while occluded. It will not deliver animation
    // frames until exposed, so paint its initial contents synchronously.
    if (document.hidden) {
      cancelAnimationFrame(this.frame);
      this.draw();
    } else if (!this.frame) {
      this.frame = requestAnimationFrame(() => this.draw());
    }
  }

  set(state) {
    this.state = state;
    if (this.peters !== state.layers.peters) {
      const latitude = this.latitude(this.north);
      this.peters = state.layers.peters;
      this.north = this.zoom === 1 ? (this.peters ? 0 : 7) : this.project(latitude);
      this.buildBorders();
      this.maskLat = Infinity;
      this.resize();
      return;
    }
    this.update();
  }

  // Projected northing runs from -90 to 90 in both modes. Gall–Peters
  // uses sin(latitude) and a full-world width/height ratio of π/2.
  project(lat) {
    return this.peters ? 90 * Math.sin(lat * GeoLine.rad) : lat;
  }
  latitude(north) {
    const value = GeoLine.clamp(north, -90, 90);
    return this.peters ? Math.asin(value / 90) / GeoLine.rad : value;
  }
  buildBorders() {
    this.borders = new Path2D();
    for (const line of BORDERS) {
      this.borders.moveTo(line[0] / 1000, -this.project(line[1] / 1000));
      for (let i = 2; i < line.length; i += 2)
        this.borders.lineTo(line[i] / 1000, -this.project(line[i + 1] / 1000));
    }
  }

  x(lon) {
    return this.w / 2 + GeoLine.wrap(lon - this.center) * this.dx;
  }
  y(lat) {
    return this.h / 2 + (this.north - this.project(lat)) * this.dy;
  }
  at(x, y) {
    return {
      lat: this.latitude(this.north + (this.h / 2 - y) / this.dy),
      lon: GeoLine.wrap(this.center + (x - this.w / 2) / this.dx),
    };
  }

  reset() {
    this.offset = 0;
    this.north = this.peters ? 0 : 7;
    this.zoom = 1;
    this.update();
  }

  zoomTo(value, x = this.w / 2, y = this.h / 2) {
    const old = this.at(x, y);
    this.zoom = GeoLine.clamp(value, 1, 12);
    this.update();
    const next = this.at(x, y);
    this.offset = GeoLine.wrap(this.offset + old.lon - next.lon);
    this.north += this.project(old.lat) - this.project(next.lat);
    this.update();
  }

  focus(p) {
    this.north = this.project(p.lat);
    this.offset = GeoLine.wrap(p.lon - (this.state.layers.follow ? this.state.sky.sun.lon : 0));
    this.update();
  }

  // Tabulate smooth daylight and sky scattering by sin(solar altitude).
  buildMask(declination) {
    const width = 1080,
      height = width / 2;
    const light = new ImageData(width, height),
      air = new ImageData(width, height);
    const opacity = new Uint8ClampedArray(4097),
      glow = new Uint8ClampedArray(4097 * 4);
    for (let i = 0; i <= 4096; i++) {
      const alt = Math.asin(i / 2048 - 1) / GeoLine.rad;
      const f = GeoLine.clamp((alt + 13) / 26, 0, 1);
      opacity[i] = 255 * f * f * (3 - 2 * f);
      const blue = 0.29 * Math.exp(-(((alt + 5) / 5.5) ** 2));
      const amber = 0.36 * Math.exp(-(((alt - 0.7) / 2.4) ** 2));
      if (blue + amber > 0.001) {
        const t = amber / (blue + amber);
        glow.set([56 + 199 * t, 127 + 37 * t, 238 - 161 * t, (blue + amber) * 255], i * 4);
      }
    }
    const sin = Math.sin(declination * GeoLine.rad),
      cos = Math.cos(declination * GeoLine.rad);
    const longitudes = Float64Array.from({ length: width }, (_, x) =>
      Math.cos(2 * Math.PI * ((x + 0.5) / width - 0.5))
    );
    for (let y = 0; y < height; y++) {
      const phi = this.latitude(90 - (180 * (y + 0.5)) / height) * GeoLine.rad;
      const a = 2048 + 2048 * Math.sin(phi) * sin,
        b = 2048 * Math.cos(phi) * cos;
      for (let x = 0; x < width; x++) {
        const i = Math.round(a + b * longitudes[x]),
          j = (width * y + x) * 4;
        light.data[j + 3] = opacity[i];
        air.data[j] = glow[i * 4];
        air.data[j + 1] = glow[i * 4 + 1];
        air.data[j + 2] = glow[i * 4 + 2];
        air.data[j + 3] = glow[i * 4 + 3];
      }
    }
    for (const [surface, data] of [
      [this.mask, light],
      [this.haze, air],
    ]) {
      surface.width = width;
      surface.height = height;
      surface.getContext('2d').putImageData(data, 0, 0);
    }
    this.maskLat = declination;
  }

  // Repeat a world-wide layer at the date line. Share rounded edge pixels so
  // there is no hairline seam on a fractional device pixel ratio.
  copies(longitude, draw) {
    const size = this.dx * 360;
    let left = this.x(longitude) - size / 2;
    if (left > 0) left -= size;
    if (left + size <= 0) left += size;
    for (; left < this.w - 0.00001; left += size) draw(left, size);
  }

  paint(image, lon = 0) {
    const pixel = (x) => Math.round(x * this.ratio) / this.ratio;
    this.copies(lon, (left, size) => {
      const x = pixel(left),
        right = pixel(left + size);
      if (this.peters && (image === this.images.day || image === this.images.night)) {
        // Resample visible latitude strips directly from the source. Common
        // device-pixel boundaries avoid seams and a second pair of 6K textures.
        let top = 0, source = this.sourceRow(image, 0);
        for (let lat = 89; lat >= -90; lat--) {
          const bottom = Math.min(pixel(this.y(lat)), pixel(this.h));
          if (bottom <= top) continue;
          const next = this.sourceRow(image, bottom);
          this.ctx.drawImage(image, 0, source, image.width, next - source, x, top, right - x, bottom - top);
          if (bottom >= pixel(this.h)) break;
          top = bottom;
          source = next;
        }
      } else {
        this.ctx.drawImage(image, x, this.y(90), right - x, this.dy * 180);
      }
    });
  }

  sourceRow(image, y) {
    return image.height * (0.5 - this.latitude(this.north + (this.h / 2 - y) / this.dy) / 180);
  }

  earth(sun, layers) {
    const c = this.ctx;
    if (Math.abs(this.maskLat - sun.lat) > 0.008) this.buildMask(sun.lat);
    this.paint(this.images.day);
    if (layers.shading) {
      // Keep the sunlit part of the day raster, then draw night behind it.
      // A pattern permits date line wrapping without multiple destination-in passes.
      const size = this.dx * 360;
      const pattern = c.createPattern(this.mask, 'repeat-x');
      pattern.setTransform(
        new DOMMatrix()
          .translate(this.x(sun.lon) - size / 2, this.y(90))
          .scale(size / this.mask.width, (this.dy * 180) / this.mask.height)
      );
      c.globalCompositeOperation = 'destination-in';
      c.fillStyle = pattern;
      c.fillRect(0, 0, this.w, this.h);
      c.globalCompositeOperation = 'destination-over';
      this.paint(this.images.night);
      c.globalCompositeOperation = 'source-over';
      this.paint(this.haze, sun.lon);
    }

    if (layers.borders) {
      this.copies(0, (left, size) => {
        c.save();
        c.translate(left + size / 2, this.y(0));
        c.scale(this.dx, this.dy);
        c.lineWidth = 0.72 / this.dx;
        c.strokeStyle = 'rgba(213,232,252,.37)';
        c.stroke(this.borders);
        c.restore();
      });
    }
  }

  drawRuler(ms) {
    const c = this.ruler.getContext('2d'),
      h = this.ruler.clientHeight;
    const hours = GeoLine.mod(ms, GeoLine.day) / GeoLine.hour;
    const step = this.dx * 15;
    const start = hours + this.center / 15 - this.w / (2 * step);
    const divisions = step < 28 ? 2 : step < 64 ? 4 : 12;
    const size = GeoLine.clamp(this.w / 123, 10, 18);
    c.clearRect(0, 0, this.w, h);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '550 ' + size + 'px Inter, sans-serif';
    const every = step < 25 ? 3 : step < 35 ? 2 : 1;
    for (let i = Math.floor(start * divisions); i <= Math.ceil((start + this.w / step) * divisions); i++) {
      const x = (i / divisions - start) * step;
      const hour = GeoLine.mod(i / divisions, 24);
      const major = i % divisions === 0;
      const color = hour === 12 ? '#ffbd5c' : '#c9d4e1';
      if (major && hour % every === 0 && x > size * 0.59 && x < this.w - size * 0.59) {
        c.fillStyle = color;
        c.fillText(GeoLine.pad(Math.round(hour)), x, h * 0.39);
      }
      c.fillStyle = major ? color : '#627186';
      const tick = major ? 0.26 : i % (divisions / 2) === 0 ? 0.16 : 0.093;
      c.fillRect(Math.round(x * this.ratio) / this.ratio, h * (1 - tick), major ? 1.25 : 0.8, h * tick);
      if (hour === 12) {
        c.beginPath();
        c.moveTo(x - 4, h - 4);
        c.lineTo(x, h);
        c.lineTo(x + 4, h - 4);
        c.fill();
      }
    }
  }

  grid(layers) {
    const c = this.ctx;
    const fields = layers.maidenhead;
    if (!fields && !layers.grid) return;
    const fine = this.dx > 22;
    const stepX = fields ? (fine ? 2 : 20) : fine ? 5 : this.dx < 2 ? 30 : 15;
    const stepY = fields ? (fine ? 1 : 10) : stepX;
    c.save();
    c.lineWidth = 0.7;
    c.strokeStyle = fields ? '#b1deff4a' : '#bfdfff30';
    c.beginPath();
    for (let n = -180; n < 180; n += stepX) {
      const x = this.x(n);
      c.moveTo(x, 0);
      c.lineTo(x, this.h);
    }
    for (let n = -90; n < 90; n += stepY) {
      if (!n) continue;
      c.moveTo(0, this.y(n));
      c.lineTo(this.w, this.y(n));
    }
    c.stroke();
    c.lineWidth = 1;
    c.strokeStyle = '#d9eeff65';
    c.setLineDash([5, 5]);
    c.beginPath();
    c.moveTo(0, this.y(0));
    c.lineTo(this.w, this.y(0));
    c.stroke();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    if (fields && this.dx > 2.25) {
      c.font = '500 ' + GeoLine.clamp(this.dx * (fine ? 0.4 : 2.4), 9, 15) + 'px Inter';
      c.fillStyle = '#d3e7ff97';
      for (let lat = -90 + stepY / 2; lat < 90; lat += stepY) {
        const top = this.y(lat + stepY / 2), bottom = this.y(lat - stepY / 2);
        if (this.peters && bottom - top < 15) continue;
        const y = (top + bottom) / 2;
        if (y < 0 || y > this.h) continue;
        for (let lon = -180 + stepX / 2; lon < 180; lon += stepX) {
          const x = this.x(lon);
          if (x < 0 || x > this.w) continue;
          c.fillText(GeoLine.grid({ lat, lon }).slice(0, fine ? 4 : 2), x, y);
        }
      }
    } else if (!fields && this.w > 620) {
      c.textAlign = 'left';
      c.font = '500 ' + GeoLine.clamp(this.w / 145, 10, 16) + 'px Inter';
      c.fillStyle = '#b8cde2ca';
      c.shadowColor = '#061222';
      c.shadowBlur = 4;
      let last = Infinity;
      for (let lat = -75; lat <= 75; lat += fine ? 5 : 15) {
        const y = this.y(lat);
        if (y < 18 || y > this.h - 15 || (this.peters && last - y < 18)) continue;
        last = y;
        c.fillText(Math.abs(lat) + '°' + (lat > 0 ? 'N' : lat < 0 ? 'S' : ''), 9, y - 9);
      }
    }
    c.restore();
  }

  // Trace a spherical curve, splitting across the wrapped map edge.
  curve(steps, point) {
    const c = this.ctx,
      size = 360 * this.dx;
    let prev;
    c.beginPath();
    for (let i = 0; i <= steps; i++) {
      const p = point(i / steps),
        x = this.x(p.lon),
        y = this.y(p.lat);
      if (!prev) c.moveTo(x, y);
      else if (Math.abs(x - prev.x) > size / 2) {
        const shift = x > prev.x ? -size : size;
        c.lineTo(x + shift, y);
        c.moveTo(prev.x - shift, prev.y);
      }
      c.lineTo(x, y);
      prev = { x, y };
    }
  }

  terminator(sun) {
    const c = this.ctx,
      sin = Math.sin(sun.lat * GeoLine.rad),
      cos = Math.cos(sun.lat * GeoLine.rad);
    this.curve(1080, (f) => {
      const t = f * 2 * Math.PI;
      return {
        lon: sun.lon + Math.atan2(Math.cos(t), -sin * Math.sin(t)) / GeoLine.rad,
        lat: Math.asin(cos * Math.sin(t)) / GeoLine.rad,
      };
    });
    c.save();
    c.strokeStyle = '#ff9a39a6';
    c.lineWidth = 3;
    c.shadowColor = '#ff9239';
    c.shadowBlur = 12;
    c.stroke();
    c.strokeStyle = '#ffe1a2';
    c.lineWidth = 1.15;
    c.shadowBlur = 0;
    c.stroke();
    c.restore();
  }

  route(p, from, long) {
    const c = this.ctx,
      path = GeoLine.path(from, p, long);
    if (path.bearing === null) return;
    this.curve(480, path.point);
    c.save();
    c.strokeStyle = '#03102189';
    c.lineWidth = 3;
    c.stroke();
    c.setLineDash([6, 4]);
    c.strokeStyle = '#7ff3ff';
    c.lineWidth = 1.8;
    c.stroke();
    c.restore();
  }

  circle(x, y, r, fill, stroke, width = 1) {
    const c = this.ctx;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.lineWidth = width;
      c.strokeStyle = stroke;
      c.stroke();
    }
  }

  body(p, phase) {
    const c = this.ctx,
      x = this.x(p.lon),
      y = this.y(p.lat);
    const sun = phase === undefined;
    const r = GeoLine.clamp(this.w / 112, 8, 24) * (sun ? 1 : 0.93);
    if (x < -5 * r || x > this.w + 5 * r || y < -5 * r || y > this.h + 5 * r) return;
    c.save();
    c.translate(x, y);
    const halo = c.createRadialGradient(0, 0, r * 0.8, 0, 0, r * 4.7);
    halo.addColorStop(0, sun ? '#ffcb53ee' : '#afd3ff66');
    halo.addColorStop(0.32, sun ? '#ffb62563' : '#7eaef322');
    halo.addColorStop(1, sun ? '#ff982000' : '#679ef600');
    this.circle(0, 0, r * 4.7, halo);
    if (sun) {
      const core = c.createRadialGradient(0, 0, 0, 0, 0, r);
      core.addColorStop(0, '#fffef5');
      core.addColorStop(0.67, '#fff3ab');
      core.addColorStop(1, '#ffcb38');
      this.circle(0, 0, r, core, '#ffffd6', 1.25);
      this.circle(0, 0, r * 1.4, null, '#fff5c995', 0.8);
      c.beginPath();
      for (let n = 0; n < 16; n++) {
        c.moveTo(r * 1.66, 0);
        c.lineTo(r * (n % 2 ? 1.92 : 2.25), 0);
        c.rotate(Math.PI / 8);
      }
      c.strokeStyle = '#ffefba';
      c.lineWidth = 1.25;
      c.stroke();
    } else {
      this.circle(0, 0, r, '#192538', '#d9e5f4c7');
      c.clip();
      c.drawImage(this.images.moon, -r, -r, 2 * r, 2 * r);
      // Trace the limb and the phase ellipse of the unlit portion of the Moon.
      const sign = phase < 180 ? -1 : 1;
      c.beginPath();
      for (let n = 0; n <= 60; n++) {
        const v = (n * Math.PI) / 60;
        c.lineTo(sign * r * Math.sin(v), -r * Math.cos(v));
      }
      for (let n = 60; n >= 0; n--) {
        const v = (n * Math.PI) / 60;
        c.lineTo(-sign * r * Math.sin(v) * Math.cos(phase * GeoLine.rad), -r * Math.cos(v));
      }
      c.fillStyle = '#071327cf';
      c.fill();
    }
    c.restore();
    this.occupied.push([x - r * 1.9, y - r * 1.9, x + r * 1.9, y + r * 1.9]);
  }

  available(box) {
    return (
      box[0] > 2 &&
      box[2] < this.w - 2 &&
      box[1] > 2 &&
      box[3] < this.h - 2 &&
      !this.occupied.some((b) => box[0] < b[2] && b[0] < box[2] && box[1] < b[3] && b[1] < box[3])
    );
  }

  label(p, type) {
    const c = this.ctx,
      x = this.x(p.lon),
      y = this.y(p.lat);
    if (x < 0 || x > this.w || y < 0 || y > this.h) return;
    const city = type === 'city',
      home = type === 'home',
      selected = type === 'target';
    const color = selected ? '#94f4ff' : city ? '#f4f7ff' : '#ffca6b';
    const font = GeoLine.clamp(this.w / 120, 10.5, 20);
    const dot = city ? font * 0.205 : font * 0.282;
    const gap = city ? dot + 5 : dot + 10;
    const text = home && this.state.call ? this.state.call : p.name;
    c.save();
    c.font = (city ? '550 ' : '650 ') + font + 'px Inter, sans-serif';
    const width = c.measureText(text).width;
    const options = [
      [gap, 0],
      [-width - gap, 0],
      [-width / 2, -gap - font * 0.65],
      [-width / 2, gap + font * 0.65],
    ];
    if (p.align === 'left') options.unshift(options.splice(1, 1)[0]);
    const area = [x - gap, y - gap, x + gap, y + gap];
    const offset = options.find(([a, b]) =>
      this.available([x + a - 3, y + b - font * 0.8, x + a + width + 3, y + b + font * 0.8])
    );
    if (city && (!offset || !this.available(area))) {
      c.restore();
      return;
    }
    if (!city) {
      this.circle(x, y, dot * 3.2, selected ? '#1be1ff22' : '#ffb44333', color, 1.2);
      this.circle(x, y, dot * 1.9, '#091421ac');
    }
    this.circle(x, y, dot, color, '#081326bf', 1);
    this.occupied.push(area);
    this.hits.push({ p, box: [x - 8, y - 8, x + 8, y + 8] });
    if (offset) {
      const left = x + offset[0],
        mid = y + offset[1];
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      c.lineWidth = 3.2;
      c.strokeStyle = '#021025a3';
      c.shadowColor = '#000';
      c.shadowBlur = 4;
      c.strokeText(text, left, mid);
      c.shadowBlur = 0;
      c.fillStyle = color;
      c.fillText(text, left, mid);
      const box = [left - 4, mid - font * 0.8, left + width + 4, mid + font * 0.8];
      this.occupied.push([
        left - font * 0.8,
        mid - font * 1.1,
        left + width + font * 0.8,
        mid + font * 1.1,
      ]);
      this.hits.push({ p, box });
    }
    c.restore();
  }

  orbitPath(p, track) {
    const c = this.ctx;
    c.save();
    c.shadowColor = '#001223';
    c.shadowBlur = 3;
    this.curve(240, (f) => Orbits.footprint(p, f));
    c.setLineDash([4, 4]);
    c.strokeStyle = p.elevation >= 0 ? '#72f8b8' : '#b3edff';
    c.lineWidth = 1.4;
    c.stroke();
    if (track.length >= 2) {
      c.setLineDash([]);
      this.curve(track.length - 1, (f) => track[Math.round(f * (track.length - 1))]);
      c.strokeStyle = '#012030a8';
      c.lineWidth = 3.3;
      c.stroke();
      c.strokeStyle = '#86e3ff';
      c.lineWidth = 1.65;
      c.stroke();
      // A dot every fifteen minutes in the direction of travel.
      for (let i = 60; i < track.length; i += 60) {
        this.circle(this.x(track[i].lon), this.y(track[i].lat), 3, '#b4f3ff', '#0a293f');
      }
    }
    c.restore();
  }

  satellites(points, tracked) {
    const c = this.ctx;
    const size = GeoLine.clamp(this.w / 130, 10, 18);
    const markers = [];
    for (const p of points) {
      const x = this.x(p.lon),
        y = this.y(p.lat);
      if (x < 0 || x > this.w || y < 0 || y > this.h) continue;
      const color = p.elevation >= 0 ? '#72f8b8' : '#86e3ff';
      const radius = p === tracked ? size * 1.5 : size;
      const pad = Math.max(radius, 12);
      const box = [x - pad, y - pad, x + pad, y + pad];
      this.hits.push({ p, box });
      this.occupied.push(box);
      markers.push({ p, x, y, color, radius });
    }
    // Reserve every symbol before adding labels so a label cannot hide a satellite.
    c.save();
    c.font = '670 ' + size + 'px Inter, sans-serif';
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    for (const { p, x, y, color, radius } of markers) {
      if (p !== tracked && this.w * this.zoom < 590) continue;
      const width = c.measureText(p.name).width + size;
      const height = size * 1.65;
      const dx = radius + width / 2 + 4,
        dy = radius + height / 2 + 4;
      for (const [cx, cy] of [
        [x + dx, y],
        [x - dx, y],
        [x, y - dy],
        [x, y + dy],
      ]) {
        const box = [cx - width / 2, cy - height / 2, cx + width / 2, cy + height / 2];
        if (!this.available(box)) continue;
        c.beginPath();
        c.roundRect(box[0], box[1], width, height, 4);
        c.fillStyle = p === tracked ? color : '#031324db';
        c.fill();
        c.fillStyle = p === tracked ? '#031324' : color;
        c.fillText(p.name, cx, cy + 0.4);
        this.occupied.push(box);
        this.hits.push({ p, box });
        break;
      }
    }
    for (const { p, x, y, color, radius } of markers.reverse()) {
      if (p === tracked) this.circle(x, y, radius, '#042638a6', color, 1.4);
      c.save();
      c.translate(x, y);
      c.rotate(-Math.PI * 0.235);
      c.scale(size / 11, size / 11);
      c.lineJoin = 'round';
      c.fillStyle = color;
      c.strokeStyle = '#011124';
      c.lineWidth = 2.6;
      c.beginPath();
      c.rect(-11, -3.5, 7, 7);
      c.rect(4, -3.5, 7, 7);
      c.rect(-2.4, -5.3, 4.8, 10.6);
      c.stroke();
      c.fill();
      c.fillRect(-5, -0.85, 10, 1.7);
      c.fillStyle = '#082138';
      for (const dx of [-8, 7]) c.fillRect(dx, -3.5, 1, 7);
      c.restore();
    }
    c.restore();
  }

  oceans() {
    if (this.w < 780 || this.zoom > 1.85) return;
    const c = this.ctx;
    c.save();
    c.fillStyle = '#c4e4ff6b';
    c.font = '500 ' + GeoLine.clamp(this.w / 138, 9, 18) + 'px Inter';
    c.textAlign = 'center';
    for (const [name, lon, lat] of [
      ['PACIFIC', -143, -6],
      ['ATLANTIC', -32, 11],
      ['INDIAN', 77, -23],
    ]) {
      const x = this.x(lon),
        y = this.y(lat);
      const text = name.split('').join(' ') + '   O C E A N';
      const half = c.measureText(text).width / 2;
      if (this.available([x - half, y - 12, x + half, y + 6])) c.fillText(text, x, y);
    }
    c.restore();
  }

  draw() {
    this.frame = null;
    const { layers, sky, ms, home, selected, beacon, labels, long, satellites, tracked, track } =
      this.state;
    this.ctx.clearRect(0, 0, this.w, this.h);
    this.hits = [];
    this.occupied = [];
    this.drawRuler(ms);
    this.earth(sky.sun, layers);
    this.grid(layers);
    if (layers.line) this.terminator(sky.sun);
    if (selected) this.route(selected, home, long);
    if (tracked) {
      this.orbitPath(tracked, track);
      for (const site of this.state.sites) this.route(tracked, site, false);
    }
    if (layers.moon) this.body(sky.moon, sky.phase);
    if (layers.sun) this.body(sky.sun);
    if (selected) this.label(selected, 'target');
    for (const site of this.state.sites) this.label(site, 'operator');
    const overlaps = (a, b) =>
      b && Math.hypot(GeoLine.wrap(a.lon - b.lon) * this.dx, this.y(a.lat) - this.y(b.lat)) < 18;
    if (beacon && !overlaps(beacon, selected)) this.label(beacon, 'beacon');
    if (layers.home && !overlaps(home, selected) && !overlaps(home, beacon)) this.label(home, 'home');
    if (satellites.length) this.satellites(satellites, tracked);
    if (layers.cities) {
      const level = Math.sqrt(this.w * this.h) * this.zoom;
      for (const p of labels) if (level >= p.min) this.label(p, 'city');
      if (!layers.maidenhead) this.oceans();
    }
    this.actions.onDraw();
  }

  bind() {
    const el = this.canvas,
      pointers = new Map();
    const position = (e) => {
      const rect = el.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const pick = ({ x, y }) =>
      this.hits.find(({ box: b }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])?.p;
    const gesture = () => {
      const [a, b] = pointers.values();
      return b
        ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }
        : { ...a, d: 0 };
    };
    let start, previous, moved;
    const clearHover = () => {
      this.actions.hover(null);
      el.style.cursor = '';
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      clearHover();
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, position(e));
      start = previous = gesture();
      moved = pointers.size > 1;
    });
    el.addEventListener('pointermove', (e) => {
      const point = position(e);
      if (!pointers.has(e.pointerId)) {
        if (e.pointerType === 'touch') return;
        const hit = pick(point);
        el.style.cursor = hit ? 'pointer' : '';
        this.actions.hover(hit || this.at(point.x, point.y));
        return;
      }
      pointers.set(e.pointerId, point);
      const now = gesture();
      if (!moved && Math.hypot(now.x - start.x, now.y - start.y) < 4) return;
      moved = true;
      el.classList.add('dragging');
      if (previous.d > 0 && now.d > 0) this.zoomTo((this.zoom * now.d) / previous.d, now.x, now.y);
      this.offset = GeoLine.wrap(this.offset - (now.x - previous.x) / this.dx);
      this.north += (now.y - previous.y) / this.dy;
      previous = now;
      this.update();
    });
    const end = (e) => {
      if (!pointers.delete(e.pointerId)) return;
      if (pointers.size) {
        previous = gesture();
        return;
      }
      el.classList.remove('dragging');
      if (!moved && e.type === 'pointerup') this.actions.select(pick(start) || this.at(start.x, start.y));
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('pointerleave', clearHover);
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const point = position(e);
        const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
        this.zoomTo(this.zoom * Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.002)), point.x, point.y);
        clearHover();
      },
      { passive: false }
    );

    let clockDrag;
    this.ruler.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.ruler.setPointerCapture(e.pointerId);
      clockDrag = { x: e.clientX, ms: this.state.ms };
    });
    this.ruler.addEventListener('pointermove', (e) => {
      if (!clockDrag || !this.ruler.hasPointerCapture(e.pointerId)) return;
      const delta = ((clockDrag.x - e.clientX) / this.dx / 360) * GeoLine.day;
      this.actions.travel(clockDrag.ms + delta);
    });
    this.ruler.addEventListener('lostpointercapture', () => {
      clockDrag = null;
    });
  }
}
