// Offline world map for Kinship Atlas. Draws bundled Natural Earth outlines as SVG and places people by
// resolving place text against bundled GeoNames data (window.KINSHIP_GEO). Nothing is sent over the network.
(function () {
  'use strict';

  const WORLD = 1000;
  const MAX_LAT = 82;
  const MIN_LAT = -58;
  const CLUSTER_PX = 34;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const bloodlineLabels = {
    paternal: "Father's side",
    maternal: "Mother's side",
    both: 'Both sides',
    descendants: 'Primary person / descendants',
    other: 'Others'
  };

  const countryAliases = {
    usa: 'US', us: 'US', 'u s a': 'US', 'u s': 'US', 'united states': 'US', 'united states of america': 'US', america: 'US',
    uk: 'GB', 'u k': 'GB', 'great britain': 'GB', britain: 'GB', 'united kingdom': 'GB',
    'republic of ireland': 'IE', eire: 'IE', holland: 'NL', burma: 'MM', ceylon: 'LK', persia: 'IR', deutschland: 'DE',
    'czech republic': 'CZ', 'south korea': 'KR', 'north korea': 'KP', 'russian federation': 'RU', 'new zealand': 'NZ', prc: 'CN'
  };
  const australiaCodes = { act: '01', nsw: '02', nt: '03', qld: '04', sa: '05', tas: '06', vic: '07', wa: '08' };
  const canadaCodes = { ab: '01', bc: '02', mb: '03', nb: '04', nl: '05', ns: '07', on: '08', pe: '09', qc: '10', sk: '11', yt: '12', nt: '13', nu: '14' };

  function norm(text) {
    return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\([^)]*\)/g, ' ').replace(/[.']/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim()
      .replace(/\bst\b/g, 'saint').replace(/\bmt\b/g, 'mount').replace(/\bft\b/g, 'fort');
  }

  function createGeocoder() {
    const data = window.KINSHIP_GEO;
    if (!data) return null;
    const countryByName = new Map();
    const countryByCode = new Map();
    for (const country of data.countries) {
      countryByCode.set(country.a2, country);
      for (const alias of [...country.al, country.a3]) if (alias) countryByName.set(norm(alias), country.a2);
    }
    for (const [alias, code] of Object.entries(countryAliases)) countryByName.set(alias, code);
    const cityCounts = new Map();
    const cityByName = new Map();
    data.cities.forEach((city, index) => {
      const key = `${city[4]}.${city[5]}`;
      cityCounts.set(key, (cityCounts.get(key) || 0) + 1);
      for (const name of new Set([norm(city[0]), norm(city[1])])) {
        if (!name) continue;
        if (!cityByName.has(name)) cityByName.set(name, []);
        cityByName.get(name).push(index);
      }
    });
    const adminByName = new Map();
    for (const [key, entry] of Object.entries(data.admin1)) {
      const name = norm(entry[0]);
      if (!adminByName.has(name)) adminByName.set(name, []);
      adminByName.get(name).push(key);
    }
    for (const list of adminByName.values()) list.sort((a, b) => (cityCounts.get(b) || 0) - (cityCounts.get(a) || 0));
    const cache = new Map();

    const adminFor = (name, cc) => {
      const keys = adminByName.get(name) || [];
      if (cc) return keys.find((key) => key.startsWith(`${cc}.`)) || '';
      return keys[0] || '';
    };
    const abbreviationAdmin = (name, cc) => {
      if (name.length === 2 && (!cc || cc === 'US') && data.admin1[`US.${name.toUpperCase()}`]) return `US.${name.toUpperCase()}`;
      if ((!cc || cc === 'AU') && australiaCodes[name] && (cc || name.length > 2)) return `AU.${australiaCodes[name]}`;
      if (cc === 'CA' && canadaCodes[name]) return `CA.${canadaCodes[name]}`;
      return '';
    };
    const findCity = (name, cc, adminKey) => {
      let best = null;
      for (const index of cityByName.get(name) || []) {
        const city = data.cities[index];
        if (cc && city[4] !== cc) continue;
        if (adminKey && `${city[4]}.${city[5]}` !== adminKey) continue;
        if (!best || city[6] > best[6]) best = city;
      }
      return best;
    };

    function resolve(placeText) {
      const parts = String(placeText || '').split(',').map(norm).filter(Boolean);
      if (!parts.length) return null;
      let remaining = [...parts];
      let cc = '';
      let adminKey = '';
      const last = remaining[remaining.length - 1];
      const lastCountry = countryByName.get(last) || '';
      const lastAdmin = remaining.length > 1 || !lastCountry ? (abbreviationAdmin(last, lastCountry) || adminFor(last, '')) : '';
      if (lastCountry && lastAdmin && remaining.length > 1 && findCity(remaining[0], '', lastAdmin)) {
        adminKey = lastAdmin; cc = lastAdmin.slice(0, 2); remaining.pop();
      } else if (lastCountry) {
        cc = lastCountry; remaining.pop();
      }
      if (!adminKey && remaining.length) {
        const candidate = remaining[remaining.length - 1];
        const isLoneCity = remaining.length === 1 && findCity(candidate, cc, '');
        const key = isLoneCity ? '' : abbreviationAdmin(candidate, cc) || adminFor(candidate, cc);
        if (key) { adminKey = key; if (!cc) cc = key.slice(0, 2); remaining.pop(); }
      }
      for (const part of remaining) {
        const city = findCity(part, cc, adminKey) || (adminKey ? null : findCity(part, cc, ''));
        if (city) return { lat: city[2], lon: city[3], precision: 'city', label: `${city[0]}, ${countryByCode.get(city[4])?.n || city[4]}` };
      }
      if (adminKey && data.admin1[adminKey]) {
        const region = data.admin1[adminKey];
        return { lat: region[1], lon: region[2], precision: 'region', label: `${region[0]}, ${countryByCode.get(adminKey.slice(0, 2))?.n || ''}`.replace(/, $/, '') };
      }
      if (cc && countryByCode.has(cc)) {
        const country = countryByCode.get(cc);
        return { lat: country.c[0], lon: country.c[1], precision: 'country', label: country.n };
      }
      return null;
    }

    return (placeText) => {
      if (!cache.has(placeText)) cache.set(placeText, resolve(placeText));
      return cache.get(placeText);
    };
  }

  // Historical-gazetteer pass. Runs after the GeoNames resolver inside the
  // shared lookup below: the app module exposes the same shape as createGeocoder
  // so map markers get the same {lat, lon, precision, label} either way.
  function createHistoricalGeocoder() {
    const resolve = window.KinshipHistoricalGazetteer?.resolve;
    if (typeof resolve !== 'function') return null;
    return (placeText) => {
      const result = resolve(placeText);
      return result ? { lat: result.latitude, lon: result.longitude, precision: result.precision, label: result.label } : null;
    };
  }

  let sharedGeocoder = null;
  let sharedHistoricalGeocoder = null;
  function geocodePlace(placeText) {
    if (!sharedGeocoder) sharedGeocoder = createGeocoder();
    if (!sharedHistoricalGeocoder) sharedHistoricalGeocoder = createHistoricalGeocoder();
    if (!sharedGeocoder && !sharedHistoricalGeocoder) return null;
    // The historical gazetteer answers first: it holds the pre-WWII spellings
    // GeoNames cannot resolve, and its data is authoritative for them.
    const historical = sharedHistoricalGeocoder ? sharedHistoricalGeocoder(placeText) : null;
    if (historical) return historical;
    return sharedGeocoder ? sharedGeocoder(placeText) : null;
  }

  const projectX = (lon) => (lon + 180) / 360 * WORLD;
  const projectY = (lat) => {
    const clamped = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
    return (1 - Math.log(Math.tan(Math.PI / 4 + clamped / 2)) / Math.PI) / 2 * WORLD;
  };

  function yearOf(date) {
    const match = String(date || '').match(/\b(\d{3,4})\b/);
    return match ? Number(match[1]) : null;
  }

  function el(tag, attributes = {}, parent) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (parent) parent.append(node);
    return node;
  }

  function create(options) {
    const container = options.container;
    const geocode = geocodePlace;
    let svg; let landGroup; let markerGroup; let popup; let statusChip; let popupOwner = null;
    let width = 0; let height = 0; let k = 1; let tx = 0; let ty = 0; let minK = 1;
    let pins = [];
    // null means "all years"; a selected year filters by recorded lifespan.
    let timelineYears = [];
    let timelineYear = null;
    let timelinePlaying = false;
    let timelineTimer = 0;
    let timelineControls = null;
    let timelineScrubber = null;
    let timelineLabel = null;
    let timelineReset = null;
    // Play, Forward (2x) and Fast forward (4x), keyed by speed mode.
    const playButtons = {};
    let bloodRelativeIds = new Set();
    let bloodlines;
    let relativeLegend;
    let bloodlineOnly = false;
    let bloodlineToggle;
    const sideFilters = { maternal: false, paternal: false, descendants: false };
    const sideFilterToggles = {};
    let unplaced = [];
    let visible = false;
    let built = false;
    let frame = 0;

    const yTop = projectY(MAX_LAT);
    const yBottom = projectY(MIN_LAT);

    function build() {
      built = true;
      container.classList.add('map-view-container');
      svg = el('svg', { class: 'map-svg', role: 'application', 'aria-label': 'World map of people in the directory' });
      el('rect', { class: 'map-ocean', width: '100%', height: '100%' }, svg);
      landGroup = el('g', { class: 'map-land' }, svg);
      if (geocode) {
        for (const country of window.KINSHIP_GEO.countries) {
          const d = country.p.map((ring) => {
            let path = '';
            for (let i = 0; i < ring.length; i += 2) path += `${i ? 'L' : 'M'}${projectX(ring[i]).toFixed(2)} ${projectY(ring[i + 1]).toFixed(2)}`;
            return `${path}Z`;
          }).join('');
          const path = el('path', { d, class: 'map-country' }, landGroup);
          el('title', {}, path).textContent = country.n;
        }
      }
      markerGroup = el('g', { class: 'map-markers' }, svg);
      container.append(svg);
      relativeLegend = document.createElement('div');
      relativeLegend.className = 'map-relative-legend';
      for (const [category, label] of Object.entries(bloodlineLabels)) {
        const item = document.createElement('span');
        item.className = 'map-legend-item';
        const swatch = document.createElement('span');
        swatch.className = `map-legend-swatch map-lineage-${category}`;
        swatch.setAttribute('aria-hidden', 'true');
        item.append(swatch, document.createTextNode(label));
        relativeLegend.append(item);
      }
      const legendNote = document.createElement('span');
      legendNote.textContent = 'Segments: mixed group · Gold outline: selected';
      relativeLegend.append(legendNote);
      relativeLegend.hidden = true;
      container.append(relativeLegend);

      const controls = document.createElement('div');
      controls.className = 'map-controls';
      for (const [label, title, handler] of [['+', 'Zoom in', () => zoomBy(1.6)], ['−', 'Zoom out', () => zoomBy(1 / 1.6)], ['⤢', 'Fit all people', () => fitPins()]]) {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'icon-button map-control'; button.textContent = label;
        button.title = title; button.setAttribute('aria-label', title);
        button.addEventListener('click', handler);
        controls.append(button);
      }
      statusChip = document.createElement('button');
      statusChip.type = 'button'; statusChip.className = 'map-status';
      statusChip.addEventListener('click', () => { if (visibleUnplaced().length) showUnplaced(); });
      const filters = document.createElement('div');
      filters.className = 'map-bloodline-filters';
      filters.setAttribute('role', 'group');
      filters.setAttribute('aria-label', 'Bloodline map filters');
      for (const [key, label] of [
        ['bloodline', 'Bloodline only'], ['maternal', "Mother's side"],
        ['paternal', "Father's side"], ['descendants', 'Descendants']
      ]) {
        const control = document.createElement('label');
        control.className = `map-bloodline-control map-lineage-${key === 'bloodline' ? 'both' : key}`;
        const toggle = document.createElement('input');
        toggle.type = 'checkbox';
        toggle.setAttribute('role', 'switch');
        toggle.checked = false;
        if (key === 'bloodline') bloodlineToggle = toggle;
        else sideFilterToggles[key] = toggle;
        toggle.addEventListener('change', () => {
          if (key === 'bloodline') bloodlineOnly = toggle.checked;
          else sideFilters[key] = toggle.checked;
          hidePopup();
          rebuildPins();
          drawMarkers();
          options.onStatsChange?.(timelineStats());
        });
        const slider = document.createElement('span');
        slider.className = 'map-bloodline-slider';
        slider.setAttribute('aria-hidden', 'true');
        control.append(toggle, slider);
        if (options.bloodlineIcons?.[key]) control.append(options.bloodlineIcons[key]);
        control.append(document.createTextNode(label));
        filters.append(control);
      }
      container.append(filters);
      const credit = document.createElement('div');
      credit.className = 'map-credit';
      credit.textContent = 'Offline map · Outlines: Natural Earth · Places: GeoNames (CC BY 4.0)';

      // Timeline playback: play/pause plus a year scrubber.
      timelineControls = document.createElement('div');
      timelineControls.className = 'map-timeline';
      timelineControls.hidden = true;
      for (const [mode, title] of [
        ['play', 'Play the timeline (1× speed)'],
        ['forward', 'Play at twice the speed (2×)'],
        ['fastForward', 'Play at four times the speed (4×)']
      ]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `icon-button map-timeline-play map-timeline-${mode}`;
        button.dataset.title = title;
        const icon = document.createElement('span');
        icon.className = 'map-timeline-icon';
        icon.setAttribute('aria-hidden', 'true');
        button.append(icon);
        button.title = title;
        button.setAttribute('aria-label', title);
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => toggleTimeline(mode));
        playButtons[mode] = button;
      }

      timelineScrubber = document.createElement('input');
      timelineScrubber.type = 'range';
      timelineScrubber.className = 'map-timeline-range';
      timelineScrubber.setAttribute('aria-label', 'Timeline year');
      timelineScrubber.addEventListener('input', () => {
        stopTimeline();
        timelineYear = Number(timelineScrubber.value);
        hidePopup();
        updateTimelineLabel();
        drawMarkers();
        options.onStatsChange?.(timelineStats());
      });
      timelineLabel = document.createElement('span');
      timelineLabel.className = 'map-timeline-label';
      timelineReset = document.createElement('button');
      timelineReset.type = 'button';
      timelineReset.className = 'map-timeline-reset';
      timelineReset.textContent = 'All years';
      timelineReset.title = 'Show every place again';
      timelineReset.addEventListener('click', () => {
        stopTimeline();
        timelineYear = null;
        hidePopup();
        // "All years" parks the handle at the last year so the slider itself
        // is not claiming an active filter.
        if (timelineScrubber && timelineYears.length) timelineScrubber.value = String(timelineYears[1]);
        updateTimelineLabel();
        drawMarkers();
        options.onStatsChange?.(timelineStats());
      });
      timelineControls.append(
        playButtons.play, playButtons.forward, playButtons.fastForward,
        timelineScrubber, timelineLabel, timelineReset
      );

      popup = document.createElement('div');
      popup.className = 'map-popup'; popup.hidden = true;
      container.append(controls, statusChip, timelineControls, credit, popup);

      if (!geocode) {
        const warning = document.createElement('div');
        warning.className = 'map-warning';
        warning.textContent = 'Map data (data/world-data.js) was not found, so places cannot be plotted.';
        container.append(warning);
      }

      let drag = null;
      svg.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        drag = { x: event.clientX, y: event.clientY, tx, ty, moved: false };
      });
      window.addEventListener('pointermove', (event) => {
        if (!drag) return;
        const dx = event.clientX - drag.x; const dy = event.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        container.classList.add('map-dragging');
        hidePopup();
        tx = drag.tx + dx; ty = drag.ty + dy;
        applyView();
      });
      window.addEventListener('pointerup', () => {
        if (!drag) return;
        const moved = drag.moved;
        drag = null;
        container.classList.remove('map-dragging');
        if (moved) suppressClickUntil = performance.now() + 50;
      });
      let suppressClickUntil = 0;
      svg.addEventListener('click', (event) => {
        if (performance.now() < suppressClickUntil) return;
        const marker = event.target.closest('[data-marker]');
        if (marker) { handleMarker(marker); return; }
        hidePopup();
      });
      svg.addEventListener('wheel', (event) => {
        event.preventDefault();
        const rect = svg.getBoundingClientRect();
        zoomAt(Math.pow(1.0018, -event.deltaY), event.clientX - rect.left, event.clientY - rect.top);
      }, { passive: false });
      svg.addEventListener('dblclick', (event) => {
        if (event.target.closest('[data-marker]')) return;
        const rect = svg.getBoundingClientRect();
        zoomAt(2, event.clientX - rect.left, event.clientY - rect.top);
      });
      if (window.ResizeObserver) new ResizeObserver(() => { if (visible) measure(); }).observe(container);
    }

    function measure() {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const first = !width;
      width = rect.width; height = rect.height;
      minK = Math.max(width / WORLD, height / (yBottom - yTop)) * 0.98;
      if (first) fitPins(); else { clampView(); applyView(); }
    }

    function clampView() {
      k = Math.max(minK, Math.min(k, 400));
      const mapWidth = WORLD * k;
      tx = mapWidth <= width ? (width - mapWidth) / 2 : Math.min(0, Math.max(width - mapWidth, tx));
      const top = yTop * k; const bottom = yBottom * k;
      ty = bottom - top <= height ? (height - (bottom - top)) / 2 - top : Math.min(-top, Math.max(height - bottom, ty));
    }

    function applyView() {
      clampView();
      landGroup.setAttribute('transform', `translate(${tx} ${ty}) scale(${k})`);
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; drawMarkers(); });
    }

    function zoomAt(factor, px, py) {
      const nextK = Math.max(minK, Math.min(400, k * factor));
      const ratio = nextK / k;
      tx = px - (px - tx) * ratio; ty = py - (py - ty) * ratio; k = nextK;
      hidePopup();
      applyView();
    }
    const zoomBy = (factor) => zoomAt(factor, width / 2, height / 2);

    function fitBounds(x0, y0, x1, y1) {
      const pad = 60;
      const dx = Math.max(x1 - x0, 1); const dy = Math.max(y1 - y0, 1);
      k = Math.max(minK, Math.min((width - pad * 2) / dx, (height - pad * 2) / dy, 14));
      tx = width / 2 - ((x0 + x1) / 2) * k; ty = height / 2 - ((y0 + y1) / 2) * k;
      hidePopup();
      applyView();
    }

    function fitPins() {
      if (!width) return;
      if (!pins.length) { k = minK; tx = 0; ty = 0; applyView(); return; }
      fitBounds(Math.min(...pins.map((p) => p.x)), Math.min(...pins.map((p) => p.y)), Math.max(...pins.map((p) => p.x)), Math.max(...pins.map((p) => p.y)));
    }

    // Keep each person at their birth place, or the earliest mappable event.
    // Lifespan filtering is independent of which event supplies the location.
    function latestPlace(person) {
      const rank = (event) => {
        const year = yearOf(event.date);
        const phase = event.type === 'BIRT' ? 0 : event.type === 'BURI' ? 3 : event.type === 'DEAT' ? 2 : 1;
        // Birth always wins; otherwise the earliest known year; then undated
        // events, with burial/death pushed last so they are the final resort.
        const score = phase === 0 ? -2e6 : year !== null ? year : phase >= 2 ? 1e6 : -5e5;
        const order = phase === 0 ? -1 : phase;
        return [score, order, event.ordinal ?? 0];
      };
      const events = (options.placeEventsFor(person) || [])
        .filter((event) => (event.place && event.place.trim()) || (Number.isFinite(event.lat) && Number.isFinite(event.lon)))
        .map((event) => ({ event, key: rank(event) }))
        // Ascending: birth first, then earliest year, then the rest.
        .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2]);
      for (const { event } of events) {
        if (Number.isFinite(event.lat) && Number.isFinite(event.lon)) {
          return { event, lat: event.lat, lon: event.lon, precision: 'exact', label: event.place || 'Recorded coordinates' };
        }
        const found = geocode?.(event.place);
        if (found) return { event, ...found, label: found.label, text: event.place };
      }
      return null;
    }

    function rebuildPins() {
      pins = []; unplaced = [];
      bloodlines = options.getBloodlines?.();
      bloodRelativeIds = bloodlines?.all || new Set();
      bloodlineToggle.disabled = !bloodRelativeIds.size;
      bloodlineToggle.parentElement.title = bloodRelativeIds.size
        ? 'Show only the primary person and blood relatives within the Directory filters'
        : 'Set a primary person to use the bloodline filter';
      if (!bloodRelativeIds.size) bloodlineOnly = false;
      bloodlineToggle.checked = bloodlineOnly;
      for (const [key, toggle] of Object.entries(sideFilterToggles)) {
        toggle.disabled = !bloodRelativeIds.size;
        toggle.parentElement.title = bloodRelativeIds.size
          ? key === 'descendants'
            ? 'Show the primary person and descendants; combine switches to include other groups'
            : 'Show this parent side, including relatives on both sides; use Descendants for the primary person and descendants'
          : 'Set a primary person to use the bloodline filters';
        if (!bloodRelativeIds.size) sideFilters[key] = false;
        toggle.checked = sideFilters[key];
      }
      const activeSides = Object.keys(sideFilters).filter((key) => sideFilters[key]);
      relativeLegend.hidden = !bloodRelativeIds.size;
      container.classList.toggle('map-relative-colors', bloodRelativeIds.size > 0);
      for (const person of options.getPeople()) {
        if (bloodlineOnly && !bloodRelativeIds.has(person.id)) continue;
        if (activeSides.length) {
          const category = bloodlineCategory(person.id);
          if (!activeSides.some((side) => category === side || (category === 'both' && side !== 'descendants'))) continue;
        }
        const found = latestPlace(person);
        if (!found) { unplaced.push(person); continue; }
        pins.push({ person, x: projectX(found.lon), y: projectY(found.lat), found });
      }
      refreshTimeline();
      rebuildStatusCount();
    }

    function lifespanYears(person) {
      const eventYear = (type) => yearOf(person.events.find((event) => event.type === type && yearOf(event.date) !== null)?.date);
      return { birth: eventYear('BIRT'), death: eventYear('DEAT') };
    }

    function aliveInTimeline(person) {
      if (timelineYear === null) return true;
      const { birth, death } = lifespanYears(person);
      return birth !== null && birth <= timelineYear
        && (death !== null ? timelineYear <= death : timelineYear < birth + 100);
    }

    function visiblePins() {
      return pins.filter((pin) => aliveInTimeline(pin.person));
    }

    function visibleUnplaced() {
      return unplaced.filter(aliveInTimeline);
    }

    function timelineStats() {
      return { placed: visiblePins().length, unplaced: visibleUnplaced().length };
    }

    // The chip reports how many people are on the board right now, which is the
    // time-filtered count, followed by the total that could not be placed.
    function rebuildStatusCount() {
      const shown = visiblePins().length;
      const hidden = pins.length - shown;
      const parts = [`${shown} placed`];
      if (hidden > 0) parts.push(`${hidden} outside year`);
      const unplacedCount = visibleUnplaced().length;
      if (unplacedCount) parts.push(`${unplacedCount} not placed ▸`);
      statusChip.textContent = parts.join(' · ');
      statusChip.classList.toggle('map-status-action', unplacedCount > 0);
    }

    // Rebuild the year range whenever the underlying pins change.
    function refreshTimeline() {
      const currentYear = new Date().getFullYear();
      const years = pins.flatMap((pin) => {
        const { birth, death } = lifespanYears(pin.person);
        return birth === null ? [] : [birth, death ?? Math.min(birth + 100, currentYear)];
      });
      timelineYears = years.length ? [Math.min(...years), Math.max(...years)] : [];
      if (!timelineYears.length) { stopTimeline(); timelineYear = null; }
      if (timelineYear !== null && timelineYears.length) {
        timelineYear = Math.max(timelineYears[0], Math.min(timelineYears[1], timelineYear));
      }
      if (timelineControls) {
        const hasRange = timelineYears.length > 0;
        timelineControls.hidden = !hasRange;
        if (hasRange) {
          timelineScrubber.min = String(timelineYears[0]);
          timelineScrubber.max = String(timelineYears[1]);
          timelineScrubber.step = '1';
          // Opening the map shows every place: the slider parks at its last
          // year (so its own position is honest) while the filter stays off.
          if (timelineYear !== null) {
            timelineYear = Math.max(timelineYears[0], Math.min(timelineYears[1], timelineYear));
            timelineScrubber.value = String(timelineYear);
          } else {
            timelineScrubber.value = String(timelineYears[1]);
          }
        }
        updateTimelineLabel();
      }
    }

    function updateTimelineLabel() {
      if (!timelineLabel) return;
      timelineReset.setAttribute('aria-pressed', String(timelineYear === null));
      timelineReset.classList.toggle('is-active', timelineYear === null);
      if (!timelineYears.length) { timelineLabel.textContent = 'No dated lifespans'; return; }
      const shown = visiblePins().length;
      const span = `${timelineYears[0]}–${timelineYears[1]}`;
      timelineLabel.textContent = timelineYear === null
        ? `${shown} of ${pins.length} · ${span}`
        : `${timelineYear} · ${shown} alive of ${pins.length}`;
      // The status chip counts what is actually on the board, so it must follow
      // the scrubber too rather than only updating on a full rebuild.
      if (statusChip) rebuildStatusCount();
    }

    // Playback speeds, in years advanced per tick. Normal is 1 year, forward
    // doubles it and fast-forward runs at four times the normal rate.
    const timelineSpeeds = { play: 1, forward: 2, fastForward: 4 };
    let timelineSpeed = timelineSpeeds.play;

    function stopTimeline() {
      if (timelineTimer) clearInterval(timelineTimer);
      timelineTimer = 0;
      timelinePlaying = false;
      setPlayButtons('play');
    }

    // One button shows the pause glyph while playing; the rest stay as icons.
    function setPlayButtons(active) {
      for (const [mode, button] of Object.entries(playButtons)) {
        const isActive = timelinePlaying && mode === active;
        button.title = isActive
          ? 'Pause the timeline'
          : button.dataset.title;
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-pressed', String(isActive));
        button.classList.toggle('is-playing', isActive);
      }
    }

    function startTimeline(speed) {
      if (!timelineYears.length) return;
      if (timelineTimer) clearInterval(timelineTimer);
      timelineSpeed = speed;
      // Restart from the first year when playback begins at the very end.
      if (timelineYear === null || timelineYear >= timelineYears[1]) timelineYear = timelineYears[0] - 1;
      timelinePlaying = true;
      const active = Object.keys(timelineSpeeds).find((key) => timelineSpeeds[key] === speed) || 'play';
      setPlayButtons(active);
      timelineTimer = setInterval(stepTimeline, 220);
      stepTimeline();
    }

    // Steps forward by the current speed; the interval is fixed so a faster
    // speed advances more years per tick rather than firing more often.
    function stepTimeline() {
      if (!timelineYears.length) { stopTimeline(); return; }
      const base = timelineYear === null ? timelineYears[0] - 1 : timelineYear;
      const next = Math.min(timelineYears[1], base + timelineSpeed);
      timelineYear = next;
      hidePopup();
      if (timelineScrubber) timelineScrubber.value = String(next);
      updateTimelineLabel();
      drawMarkers();
      options.onStatsChange?.(timelineStats());
      if (next >= timelineYears[1]) stopTimeline();
    }

    // Play/Forward/Fast-forward all start playback; pressing the active speed
    // again pauses, and pressing a different speed switches rate live.
    function toggleTimeline(mode) {
      const speed = timelineSpeeds[mode];
      if (timelinePlaying && timelineSpeed === speed) { stopTimeline(); return; }
      startTimeline(speed);
    }

    function bloodlineCategory(id) {
      if (bloodlines?.descendants.has(id)) return 'descendants';
      const paternal = bloodlines?.paternal.has(id);
      const maternal = bloodlines?.maternal.has(id);
      return paternal && maternal ? 'both' : paternal ? 'paternal' : maternal ? 'maternal' : 'other';
    }

    function drawMarkers() {
      if (!markerGroup) return;
      markerGroup.replaceChildren();
      const selectedId = options.getSelectedId();
      const cells = new Map();
      for (const pin of visiblePins()) {
        const sx = pin.x * k + tx; const sy = pin.y * k + ty;
        if (sx < -20 || sy < -20 || sx > width + 20 || sy > height + 20) continue;
        const key = `${Math.floor(sx / CLUSTER_PX)}|${Math.floor(sy / CLUSTER_PX)}`;
        if (!cells.has(key)) cells.set(key, { pins: [], sx: 0, sy: 0 });
        const cell = cells.get(key);
        cell.pins.push(pin); cell.sx += sx; cell.sy += sy;
      }
      let selectedNode = null;
      for (const cell of cells.values()) {
        const count = cell.pins.length;
        const cx = cell.sx / count; const cy = cell.sy / count;
        const hasSelected = cell.pins.some((pin) => pin.person.id === selectedId);
        const categories = new Map();
        for (const pin of cell.pins) {
          const category = bloodlineCategory(pin.person.id);
          categories.set(category, (categories.get(category) || 0) + 1);
        }
        const categoryClass = bloodRelativeIds.size
          ? ` map-lineage-${categories.size === 1 ? categories.keys().next().value : 'mixed'}` : '';
        const group = el('g', { class: `map-marker${count > 1 ? ' map-cluster' : ''}${categoryClass}${hasSelected ? ' map-marker-selected' : ''}`, transform: `translate(${cx.toFixed(1)} ${cy.toFixed(1)})`, tabindex: '0', role: 'button', 'data-marker': '1' });
        group.pinsRef = cell.pins;
        if (count === 1) {
          el('circle', { r: hasSelected ? 9 : 7 }, group);
          const label = `${cell.pins[0].person.name}${bloodRelativeIds.size ? `, ${bloodlineLabels[bloodlineCategory(cell.pins[0].person.id)]}` : ''}`;
          el('title', {}, group).textContent = label;
          group.setAttribute('aria-label', label);
        } else {
          const radius = Math.min(22, 11 + Math.log2(count) * 2.2);
          el('circle', { r: radius }, group);
          if (bloodRelativeIds.size && categories.size > 1) {
            let angle = -Math.PI / 2;
            for (const [category, amount] of categories) {
              const next = angle + amount / count * Math.PI * 2;
              const d = `M0 0L${radius * Math.cos(angle)} ${radius * Math.sin(angle)}A${radius} ${radius} 0 ${amount > count / 2 ? 1 : 0} 1 ${radius * Math.cos(next)} ${radius * Math.sin(next)}Z`;
              el('path', { class: `map-lineage-slice map-lineage-${category}`, d }, group);
              angle = next;
            }
            el('circle', { r: radius, class: 'map-cluster-outline' }, group);
          }
          el('text', { 'text-anchor': 'middle', dy: '4' }, group).textContent = count > 999 ? '999+' : String(count);
          const label = `${count} people${bloodRelativeIds.size ? `, ${Array.from(categories, ([category, amount]) => `${amount} ${bloodlineLabels[category]}`).join(', ')}` : ''}`;
          el('title', {}, group).textContent = label;
          group.setAttribute('aria-label', label);
        }
        group.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); handleMarker(group); } });
        if (hasSelected) selectedNode = group; else markerGroup.append(group);
      }
      if (selectedNode) markerGroup.append(selectedNode);
    }

    function handleMarker(node) {
      const markerPins = node.pinsRef;
      if (!markerPins) return;
      if (markerPins.length === 1) {
        showPersonPopup(markerPins[0], node);
        options.onSelect(markerPins[0].person.id);
        return;
      }
      const xs = markerPins.map((p) => p.x); const ys = markerPins.map((p) => p.y);
      const identical = Math.max(...xs) - Math.min(...xs) < 1e-6 && Math.max(...ys) - Math.min(...ys) < 1e-6;
      if (identical || k >= 300) { showListPopup(markerPins.map((p) => ({ person: p.person, note: p.found.label })), node, `${markerPins.length} people at ${markerPins[0].found.label}`); return; }
      fitBounds(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    }

    function placePopup(node) {
      popup.hidden = false;
      const markerRect = node ? node.getBoundingClientRect() : container.getBoundingClientRect();
      const box = container.getBoundingClientRect();
      const left = node ? markerRect.left - box.left + markerRect.width / 2 : 16;
      const top = node ? markerRect.top - box.top : 16;
      popup.style.left = `${Math.max(8, Math.min(left + 12, box.width - popup.offsetWidth - 8))}px`;
      popup.style.top = `${Math.max(8, Math.min(top - 6, box.height - popup.offsetHeight - 8))}px`;
    }

    function hidePopup() { popup.hidden = true; popupOwner = null; }

    function showPersonPopup(pin, node) {
      popup.replaceChildren();
      const title = document.createElement('strong'); title.textContent = pin.person.name;
      const life = document.createElement('span'); life.textContent = options.describe(pin.person);
      const where = document.createElement('span');
      const eventLabel = options.eventLabel(pin.found.event);
      const approx = { exact: '', city: '', region: ' (region level)', country: ' (country level)' }[pin.found.precision];
      where.textContent = `${eventLabel}: ${pin.found.event.place || pin.found.label}${approx}`;
      popup.append(title, life, where, closeButton());
      if (bloodRelativeIds.size) {
        const relationship = document.createElement('span');
        relationship.textContent = bloodlineLabels[bloodlineCategory(pin.person.id)];
        popup.append(relationship);
      }
      popupOwner = pin.person.id;
      placePopup(node);
    }

    function closeButton() {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'map-popup-close'; button.textContent = '×'; button.setAttribute('aria-label', 'Close');
      button.addEventListener('click', hidePopup);
      return button;
    }

    function showListPopup(items, node, heading) {
      popup.replaceChildren();
      const title = document.createElement('strong'); title.textContent = heading;
      const list = document.createElement('div'); list.className = 'map-popup-list';
      for (const item of items) {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'map-popup-person';
        button.textContent = item.person.name;
        if (bloodRelativeIds.size) {
          button.classList.add('map-popup-lineage', `map-lineage-${bloodlineCategory(item.person.id)}`);
          const relationship = document.createElement('small');
          relationship.textContent = bloodlineLabels[bloodlineCategory(item.person.id)];
          button.append(relationship);
        }
        if (item.note) { const note = document.createElement('small'); note.textContent = item.note; button.append(note); }
        button.addEventListener('click', () => options.onSelect(item.person.id));
        list.append(button);
      }
      popup.append(title, list, closeButton());
      placePopup(node);
    }

    function showUnplaced() {
      const people = visibleUnplaced();
      showListPopup(people.map((person) => ({ person, note: options.describe(person) })), null, `${people.length} with no place that could be mapped`);
    }

    return {
      show() {
        if (!built) build();
        visible = true;
        container.hidden = false;
        rebuildPins();
        const hadSize = width > 0;
        measure();
        if (hadSize) fitPins();
        drawMarkers();
        return timelineStats();
      },
      hide() { visible = false; stopTimeline(); if (built) { hidePopup(); } container.hidden = true; },
      refresh() {
        if (!visible) return null;
        stopTimeline();
        const previousCategory = bloodRelativeIds.size ? bloodlineCategory(popupOwner) : '';
        rebuildPins();
        const category = bloodRelativeIds.size ? bloodlineCategory(popupOwner) : '';
        if (!popupOwner || popupOwner !== options.getSelectedId() || previousCategory !== category
          || !visiblePins().some((pin) => pin.person.id === popupOwner)) hidePopup();
        drawMarkers();
        return timelineStats();
      },
      repaint() { if (visible) drawMarkers(); },
      resolve: (text) => geocode?.(text) || null
    };
  }

  window.KinshipMap = { create, norm };
})();
