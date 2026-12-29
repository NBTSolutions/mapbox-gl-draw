import test from 'tape';
import Snapping from '../src/snapping/index';
import Constants from '../src/constants';

const {
  DRAW_POINT,
  DRAW_LINE_STRING,
  SIMPLE_SELECT,
  COINCIDENT_SELECT,
} = Constants.modes;

// getPixelBboxFromPoint reads devicePixelRatio; mock-browser omits it.
global.window.devicePixelRatio = 1;

function createMockCtx(mode, selectedFeatures = [], allFeatures = []) {
  const pointFeatureHit = {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-122.4, 37.81] },
    properties: { vetro_id: 'target-xyz' },
    id: 'mb-1',
    source: 'vector-tiles',
  };

  /** Set when `_getClosestMapboxPoint` runs `queryRenderedFeatures` against point-layer ids */
  let pointLayerPassQueryLayers;

  const map = {
    on: () => {},
    off: () => {},
    fire: () => {},
    getStyle: () => ({
      layers: [{ id: 'circle-network-9-point', type: 'circle' }],
    }),
    queryRenderedFeatures: (_bbox, opts) => {
      const layers = opts && opts.layers ? opts.layers : [];
      if (layers.includes('circle-network-9-point')) {
        pointLayerPassQueryLayers = layers.slice();
        return [pointFeatureHit];
      }
      return [];
    },
    setFeatureState: () => {},
    getSource: () => ({
      _data: { features: [] },
      setData: () => {},
    }),
    addSource: () => {},
    addLayer: () => {},
    getLayer: () => null,
    removeLayer: () => {},
    removeSource: () => {},
    unproject: () => ({
      toArray: () => [-122.5, 37.82],
    }),
  };

  const api = {
    getMode: () => mode,
    getSelected: () => ({
      type: 'FeatureCollection',
      features: selectedFeatures,
    }),
    getSelectedPoints: () => ({ features: [] }),
    getAll: () => ({ features: allFeatures }),
    set: (fc) => {
      api.lastSet = fc;
    },
    lastSet: null,
  };

  const ctx = {
    map,
    store: { ctx: null },
    api,
    options: {
      snapLayerFilter: (layer) => /(?:^|-)point(?:$|-)/.test(layer.id),
      snapDistance: 20,
      fetchSnapGeometry: async (feat) => (
        feat === pointFeatureHit
          ? { type: 'Point', coordinates: [-100, 41] }
          : null
      ),
      fetchSnapGeometries: async () => [],
      getClosestPoint: async () => ({
        type: 'Point',
        coordinates: [0, 0],
      }),
      resetSnappingGeomCache: () => {},
      _updateSourceGeomCache: () => {},
      _setGeomCacheIfNotExists: () => {},
      fetchSourceGeometry: () => {},
      fetchSourceGeometries: () => {},
      fetchMapExtentGeometry: () => {},
    },
  };

  ctx.store.ctx = ctx;

  return {
    ctx,
    pointFeatureHit,
    getPointLayerPassQueryLayers: () => pointLayerPassQueryLayers,
  };
}

test('_setSnappedFeature: draw_point queries point-capable layers and uses fetchSnapGeometry', (t) => {
  const { ctx, pointFeatureHit, getPointLayerPassQueryLayers } = createMockCtx(
    DRAW_POINT
  );
  const snapping = new Snapping(ctx);
  snapping.snapLayers = ['circle-network-9-point'];

  snapping._setSnappedFeature({ point: { x: 100, y: 200 } }).then(() => {
    const layers = getPointLayerPassQueryLayers();

    t.ok(
      Array.isArray(layers) && layers.includes('circle-network-9-point'),
      'point pass queries snap point layer ids'
    );

    t.deepEqual(
      snapping.snappedGeometry,
      { type: 'Point', coordinates: [-100, 41] },
      'geometry from fetchSnapGeometry after tile hit'
    );
    t.equal(
      snapping.snappedFeature,
      pointFeatureHit,
      'snap target is queried feature'
    );

    snapping.disableSnapping();
    t.end();
  }).catch((err) => {
    snapping.disableSnapping();
    t.error(err);
    t.end();
  });
});

const selectedPointFeature = {
  type: 'Feature',
  properties: { id: 'draw-point-1' },
  geometry: { type: 'Point', coordinates: [-122.6, 37.83] },
};

[SIMPLE_SELECT, COINCIDENT_SELECT].forEach((mode) => {
  test(`_setSnappedFeature: ${mode} queries point layers when dragging a single Point`, (t) => {
    const { ctx, pointFeatureHit, getPointLayerPassQueryLayers } = createMockCtx(
      mode,
      [selectedPointFeature]
    );
    const snapping = new Snapping(ctx);
    snapping.snapLayers = ['circle-network-9-point'];

    snapping._setSnappedFeature({ point: { x: 100, y: 200 } }).then(() => {
      const layers = getPointLayerPassQueryLayers();

      t.ok(
        Array.isArray(layers) && layers.includes('circle-network-9-point'),
        'point pass queries snap point layer ids'
      );
      t.deepEqual(
        snapping.snappedGeometry,
        { type: 'Point', coordinates: [-100, 41] },
        'geometry from fetchSnapGeometry after tile hit'
      );
      t.equal(
        snapping.snappedFeature,
        pointFeatureHit,
        'snap target is queried feature'
      );

      snapping.disableSnapping();
      t.end();
    }).catch((err) => {
      snapping.disableSnapping();
      t.error(err);
      t.end();
    });
  });
});

test('_handlePointSnapEnd: simple_select uses selected Point when store has multiple features', (t) => {
  const lineInStore = {
    type: 'Feature',
    properties: { id: 'line-1' },
    geometry: {
      type: 'LineString',
      coordinates: [
        [0, 0],
        [1, 1],
      ],
    },
  };
  const selectedPoint = {
    type: 'Feature',
    properties: { id: 'point-selected' },
    geometry: { type: 'Point', coordinates: [-122.6, 37.83] },
  };

  const { ctx } = createMockCtx(
    SIMPLE_SELECT,
    [selectedPoint],
    [lineInStore, selectedPoint]
  );

  ctx.options.getClosestPoint = async () => ({
    type: 'Point',
    coordinates: [-99, 40],
  });

  const snapping = new Snapping(ctx);
  snapping.snappedFeature = {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    properties: { vetro_id: 'line-vetro-id' },
  };

  snapping._handlePointSnapEnd().then(() => {
    t.ok(ctx.api.lastSet, 'set was called');
    t.equal(
      ctx.api.lastSet.features[0].properties.id,
      'point-selected',
      'updates the selected Point, not getAll().features[0]'
    );
    t.deepEqual(
      ctx.api.lastSet.features[0].geometry.coordinates,
      [-99, 40],
      'applies getClosestPoint result to selected Point'
    );

    snapping.disableSnapping();
    t.end();
  }).catch((err) => {
    snapping.disableSnapping();
    t.error(err);
    t.end();
  });
});

test('_setSnappedFeature: simple_select skips point pass when multiple features selected', (t) => {
  const { ctx, getPointLayerPassQueryLayers } = createMockCtx(SIMPLE_SELECT, [
    selectedPointFeature,
    {
      type: 'Feature',
      properties: { id: 'draw-point-2' },
      geometry: { type: 'Point', coordinates: [-122.7, 37.84] },
    },
  ]);
  const snapping = new Snapping(ctx);
  snapping.snapLayers = ['circle-network-9-point'];

  snapping._setSnappedFeature({ point: { x: 100, y: 200 } }).then(() => {
    t.equal(
      getPointLayerPassQueryLayers(),
      undefined,
      'does not query point layers for multi-select drag'
    );

    snapping.disableSnapping();
    t.end();
  }).catch((err) => {
    snapping.disableSnapping();
    t.error(err);
    t.end();
  });
});

test('_setSnappedFeature: uses an ephemeral candidate after rendered feature passes miss', (t) => {
  const { ctx } = createMockCtx(DRAW_LINE_STRING);
  const ephemeralFeature = {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    properties: { network_copilot_draw: true },
  };
  let candidateArgs;

  ctx.options.getEphemeralSnapCandidates = async (x, y) => {
    candidateArgs = [x, y];
    return ephemeralFeature;
  };
  ctx.options.fetchSnapGeometry = async (feature) => feature.geometry;

  const snapping = new Snapping(ctx);
  snapping.snapLayers = [];

  snapping._setSnappedFeature({ point: { x: 100, y: 200 } }).then(() => {
    t.deepEqual(candidateArgs, [100, 200], 'queries the host fallback at the cursor');
    t.equal(snapping.snappedFeature, ephemeralFeature, 'uses the ephemeral feature');
    t.equal(
      snapping.snappedGeometry,
      ephemeralFeature.geometry,
      'loads geometry through fetchSnapGeometry'
    );

    snapping.disableSnapping();
    t.end();
  }).catch((err) => {
    snapping.disableSnapping();
    t.error(err);
    t.end();
  });
});

test('_setSnappedFeature: does not query ephemeral candidates after a rendered point hit', (t) => {
  const { ctx, pointFeatureHit } = createMockCtx(DRAW_POINT);
  let ephemeralQueryCount = 0;

  ctx.options.getEphemeralSnapCandidates = async () => {
    ephemeralQueryCount += 1;
    return null;
  };

  const snapping = new Snapping(ctx);
  snapping.snapLayers = ['circle-network-9-point'];

  snapping._setSnappedFeature({ point: { x: 100, y: 200 } }).then(() => {
    t.equal(ephemeralQueryCount, 0, 'preserves rendered feature precedence');
    t.equal(snapping.snappedFeature, pointFeatureHit, 'keeps the rendered point target');

    snapping.disableSnapping();
    t.end();
  }).catch((err) => {
    snapping.disableSnapping();
    t.error(err);
    t.end();
  });
});

test('_handleLineStringAndPolygonSnapEnd: skips DB refinement without a vetro_id', (t) => {
  const drawnLine = {
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
  };
  const { ctx } = createMockCtx(DRAW_LINE_STRING, [], [drawnLine]);
  let closestPointCallCount = 0;

  ctx.api.getSelectedPoints = () => ({
    features: [{
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: [1, 1] },
    }],
  });
  ctx.options.getClosestPoint = async () => {
    closestPointCallCount += 1;
    return { type: 'Point', coordinates: [1, 1] };
  };

  const snapping = new Snapping(ctx);
  snapping.snappedFeature = {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    properties: { network_copilot_draw: true },
  };

  snapping._handleLineStringAndPolygonSnapEnd().then(() => {
    t.equal(closestPointCallCount, 0, 'does not call getClosestPoint without a vetro_id');
    t.equal(ctx.api.lastSet, null, 'does not rewrite the drawn feature');

    snapping.disableSnapping();
    t.end();
  }).catch((err) => {
    snapping.disableSnapping();
    t.error(err);
    t.end();
  });
});

function draftPoint() {
  const { ctx, pointFeatureHit } = createMockCtx(DRAW_POINT);
  const Point = require('../src/feature_types/point');
  const point = new Point(ctx, { id: 'draft', geometry: { type: 'Point', coordinates: [] } });
  const handlers = {};
  const events = [];
  ctx.map.on = (name, fn) => { handlers[name] = fn; };
  ctx.map.fire = (name, data) => {
    events.push({ name, ...data });
    if (handlers[name]) handlers[name](data);
  };
  ctx.map.dragPan = { enable() {} };
  ctx.store.get = () => point;
  ctx.store.getSelected = () => [point];
  ctx.store.featureChanged = ctx.store.render = () => {};
  ctx.options.previewSnapGeometry = f => f.geometry;
  const lookup = Promise.withResolvers();
  ctx.options.fetchSnapGeometry = () => lookup.promise;
  ctx.snapping = new Snapping(ctx);
  ctx.snapping.snappingEnabled = true;
  ctx.snapping.snapLayers = ['circle-network-9-point'];
  const event = { point: { x: 100, y: 200 }, originalEvent: { stopPropagation() {} } };
  const mode = {
    ...require('../src/modes/draw_point'), _ctx: ctx, map: ctx.map, updateUIClasses() {},
    changeMode(mode) {
      ctx.api.getMode = () => mode;
      ctx.api.getSelected = () => ({ features: [point.toGeoJSON()] });
      ctx.map.fire('draw.modechange', { mode });
    }
  };
  mode.onClick({ point }, event);
  const completion = events.find(e => e.name === 'draw.snappending').completion;
  return { ctx, point, lookup, events, completion, tile: pointFeatureHit.geometry.coordinates };
}

test('a point is selectable at the tile immediately, but only exact coordinates are published', async t => {
  for (const exact of [[-122.40001, 37.81], null]) {
    const { ctx, point, lookup, events, completion, tile } = draftPoint();
    t.deepEqual(point.coordinates, tile);
    t.equal(ctx.api.getMode(), SIMPLE_SELECT);
    lookup.resolve(exact && { type: 'Point', coordinates: exact });
    t.equal(await completion, !!exact);
    const created = events.filter(e => e.name === 'draw.create');
    t.deepEqual(created.map(e => e.features[0].geometry.coordinates), exact ? [exact] : []);
    t.equal(events.some(e => e.name === 'draw.snaperror'), !exact);
  }
  t.end();
});

test('dragging a pending point to a cable and panning preserves the new geographic drop', async t => {
  const { ctx, point, lookup, events, completion } = draftPoint();
  await Promise.resolve();
  const cable = { type: 'LineString', coordinates: [[-120, 36], [-119, 37]] };
  ctx.snapping.snapLayers = ['cable-linestring'];
  ctx.map.queryRenderedFeatures = (_, { layers }) =>
    (layers.length ? [{ properties: { vetro_id: 'cable' }, geometry: cable }] : []);
  ctx.map.unproject = ([x, y]) => ({ toArray: () => [-120 + x / 1000, 36 + y / 1000] });
  const line = Promise.withResolvers();
  ctx.snapping.fetchSnapGeometry = () => line.promise;
  const exact = [-119.50001, 36.50001];
  const mode = {
    ...require('../src/modes/simple_select'), _ctx: ctx, map: ctx.map, getSelected: () => [point]
  };
  const event = { point: { x: 500, y: 500 }, originalEvent: { stopPropagation() {} } };
  const state = { canDragMove: true };
  mode.onDrag(state, event);
  mode.onMouseUp(state, event);
  const drop = point.getCoordinates();
  ctx.map.unproject = () => ({ toArray: () => [-121, 39] });
  ctx.map.fire('movestart', {});
  lookup.resolve({ type: 'Point', coordinates: [-122.400001, 37.81] });
  t.equal(await completion, false);
  t.deepEqual(point.coordinates, drop);
  ctx.snapping.getClosestPoint = async (id, lng, lat) => {
    t.deepEqual([lng, lat], drop);
    return { type: 'Point', coordinates: exact };
  };
  line.resolve(cable);
  t.ok(await events.filter(e => e.name === 'draw.snappending').pop().completion);
  t.deepEqual(point.coordinates, exact);
  t.equal(events.filter(e => e.name === 'draw.create').length, 1);
  t.end();
});
