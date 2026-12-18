import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Special finishes are shared without modifying the app's cached materials.
const finishes = new WeakMap();
function finish(base, properties) {
  if (!finishes.has(base)) finishes.set(base, Object.assign(base.clone(), properties));
  return finishes.get(base);
}

export function buildFurniture(parent, f, { THREE, box, cyl, mat }) {
  const { w = 1, d = 1, h = .6, color: c = '#cbb79a', type } = f;
  const g = new THREE.Group();
  g.position.set(f.x ?? 0, f.baseY ?? 0, f.z ?? 0);
  g.rotation.y = (f.rot ?? 0); // rot: 0=正面朝南, +90°=朝東, -90°=朝西, 180°=朝北
  g.scale.set(w, h, d);
  const wood = '#C4A57F', ivory = '#F4F1EC', ink = '#22211F', steel = '#2B2B2B';
  const chrome = { rough: .45, metal: .6 };
  const pair = [-1, 1];
  const tint = (color, amount) => '#' + new THREE.Color(c)
    .lerp(new THREE.Color(color), amount).getHexString();
  const shade = tint('#000000', .12), pale = tint(ivory, .2);
  const linen = { rough: .96, radius: .43 };
  const olive = '#7E8C78', clay = '#A8673E', oat = '#CDBFAA';
  // Keep layout coordinates normalized, but compute roundovers in metres.
  function B(a, b, e, x, y, z, color = c, opts = {}) {
    const min = Math.min(a*w, b*h, e*d);
    if (min < .012 && !opts.radius)
      return box(g, a, b, e, x, y, z, color, opts);
    const geo = new RoundedBoxGeometry(a*w, b*h, e*d, 2, min*(opts.radius ?? .2));
    const m = new THREE.Mesh(geo, opts.material ?? mat(color, opts.rough, opts.metal));
    m.scale.set(1/w, 1/h, 1/d);
    m.position.set(x, y, z);
    m.castShadow = opts.cast !== false;
    m.receiveShadow = true;
    g.add(m);
    return m;
  }
  const C = (top, bottom, height, x, y, z, color) =>
    cyl(g, top, bottom, height, x, y, z, color, 24);

  function shape(geometry, color, x, y, z, a, b, e) {
    const mesh = new THREE.Mesh(geometry, mat(color));
    mesh.position.set(x, y, z);
    mesh.scale.set(a, b, e);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  }
  let sphere;
  function oval(x, y, z, a, b, e, color) {
    sphere ??= new THREE.SphereGeometry(1, 16, 12);
    return shape(sphere, color, x, y, z, a, b, e);
  }
  function feet(height, width, depth) {
    for (const i of pair) for (const j of pair)
      B(width, height, depth, i*.41, height/2, j*.41, wood);
  }
  function cabinet(top, count, span = .96, bottom = .08) {
    count = Math.min(count, 10);
    if (bottom <= .08) B(span*.91, bottom, .78, 0, bottom/2, 0, shade);
    const height = top-bottom, mid = bottom+height/2;
    B(span, height, .91, 0, mid, -.045, shade, { radius: .035 });
    const pitch = span/count;
    for (let i = 0; i < count; i++) {
      const x = (i-(count-1)/2)*pitch;
      const glass = type === 'wardrobe' && i === count-1;
      B(pitch*.97, height-.018, .07, x, mid, .445, glass ? wood : c);
      if (glass) {
        B(pitch*.86, height-.05, .012, x, mid, .486, '#766f60', { rough: .23, metal: .32 });
        const reed = finish(mat('#d9d4bc', .17), { transparent: true, opacity: .42 });
        for (let k = -8; k <= 8; k++)
          B(pitch*.044, height-.055, .008, x+k*pitch*.05, mid, .496, c,
            { material: reed, radius: .48, cast: false });
      } else if (type === 'wardrobe') {
        B(.012, height-.02, .016, x+pitch*.43, mid, .488, wood);
      } else {
        B(pitch*.94, .018, .015, x, top-.042, .4875, shade);
      }
    }
  }
  function screen(x, y, z, width, height, frame) {
    B(width, height, .07, x, y, z, frame);
    const glow = finish(mat('#344f62', .2), { emissive: new THREE.Color('#102535') });
    B(width*.96, height*.92, .012, x, y, z+.041, ink, { material: glow, cast: false });
  }
  function tap(y, height) {
    B(.045, height, .05, 0, y+height/2, -.395, steel, chrome);
    B(.045, height*.16, .22, 0, y+height*.92, -.26, steel, chrome);
    B(.045, height*.22, .045, 0, y+height*.73, -.173, steel, chrome);
  }
  // Front-facing circular parts compensate for unequal width and height.
  function dial(x, y, radius, z, depth, color) {
    const mesh = C(radius, radius, depth, x, y, z, color);
    mesh.rotation.x = Math.PI/2;
    mesh.scale.z = w/h;
  }

  switch (type) {
    case 'bed': {
      feet(.12, .065, .065);
      B(.95, .25, .96, 0, .245, 0, shade, linen);
      B(1, .76, .09, 0, .62, -.455, shade, linen);
      for (const i of pair) {
        B(.45, .61, .06, i*.228, .685, -.39, c, linen);
        B(.065, .64, .24, i*.4675, .66, -.37, c, linen);
      }
      B(.9, .27, .83, 0, .505, .055, ivory, linen);
      B(.98, .145, .61, 0, .69, .185, c, linen);
      for (const i of pair)
        B(.069, .34, .58, i*.4655, .545, .195, c, linen);
      B(.96, .25, .06, 0, .58, .47, c, linen);
      B(.985, .087, .126, 0, .78, -.065, pale, linen);
      B(.99, .038, .15, 0, .776, .335, olive, linen);
      for (const i of pair)
        B(.06, .37, .15, i*.47, .59, .335, olive, linen);
      const n = w < 1.35 ? 1 : 2;
      for (let i = 0; i < n; i++)
        B(.8/n, .19, .21, (i-(n-1)/2)*.42, .73, -.245, ivory, linen).rotation.x = .15;
      break;
    }
    case 'sofa': {
      feet(.1, .044, .068);
      B(.98, .24, .97, 0, .22, 0, shade, linen);
      B(1, .56, .16, 0, .59, -.42, c, linen);
      const n = w/d > 2.3 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const x = (i-(n-1)/2)*.76/n;
        B(.752/n, .22, .72, x, .443, .14, c, linen);
        B(.752/n, .58, .225, x, .71, -.252, tint(ivory,.13), linen);
      }
      for (const i of pair) {
        B(.12, .52, .9, i*.44, .45, .05, c, linen);
        B(.192, .412, .177, i*.266, .752, -.008, i > 0 ? olive : clay, linen)
          .rotation.set(-.19, -.12*i, -.13*i);
      }
      B(.225, .245, .164, -.147, .662, .108, oat, linen);
      break;
    }
    case 'chair': {
      for (const i of pair) for (const j of pair)
        C(.047, .032, .46, i*.39, .23, j*.35, wood);
      B(1, .056, .956, 0, .488, .022, wood, { radius: .45 });
      B(.96, .079, .83, 0, .551, .072, c, linen);
      for (const i of pair) C(.037, .046, .39, i*.39, .7, -.35, wood);
      // Bend a subdivided rail into one continuous upholstered crescent.
      const rail = new THREE.BoxGeometry(.98, .272, .103, 24, 1, 1);
      const pos = rail.attributes.position;
      for (let i = 0; i < pos.count; i++)
        pos.setZ(i, pos.getZ(i)+.66*pos.getX(i)**2);
      rail.computeVertexNormals();
      shape(rail, c, 0, .864, -.4485, 1, 1, 1).material = mat(c,.96);
      break;
    }
    case 'table': {
      const low = h < .55;
      const radius = Math.min(w,d)*(low ? .115 : .057)/w;
      for (const i of pair) {
        for (const j of pair)
          C(radius, radius*.72, .91, i*.37, .455, j*.34, wood).scale.z = w/d;
        B(.74, .084, .052, 0, .868, i*.34, shade);
        B(.035, .084, .68, i*.37, .868, 0, shade);
      }
      B(.963, .034, .94, 0, .915, 0, shade);
      B(1, .076, 1, 0, .962, 0, c, { radius: .44, rough: .66 });
      break;
    }
    case 'desk':
      B(1, .06, 1, 0, .66, 0);
      B(.28, .63, .86, -.33, .315, -.025, shade);
      B(.045, .63, .9, .45, .315, 0, shade);
      for (const y of [.125, .325, .525]) {
        B(.27, .19, .045, -.33, y, .4275);
        B(.11, .018, .035, -.33, y+.045, .4675, steel, chrome);
      }
      if ((f.label || '').includes('梳妝')) {
        B(.052, .08, .025, .06, .73, -.42, wood);
        B(.5, .28, .03, .06, .86, -.42, shade);
        B(.45, .25, .012, .06, .86, -.4, '#c4dbe4', { rough: .1, metal: .45 });
        B(.16, .03, .1, .3, .705, .1, '#c97e4a');
      } else {
        B(.17, .015, .16, .06, .6975, -.24, ink);
        B(.04, .095, .045, .06, .75, -.24, ink);
        screen(.06, .89, -.24, .42, .22, ink);
        B(.36, .02, .23, .06, .7, .175, ivory);
        for (const z of [.11, .17, .23]) B(.33, .006, .04, .06, .713, z, steel);
      }
      break;
    case 'wardrobe':
      cabinet(1, Math.max(2, Math.round(w/.55)), 1, .045);
      break;
    case 'shelf': {
      cabinet(.27, 2);
      B(1, .73, .05, 0, .635, -.475, shade);
      for (const i of pair) B(.035, .73, .95, i*.4825, .635, .025);
      const books = ['#E9E4DA', '#B8AFA2', '#6B4F3A', '#7E8C78', '#22211F', '#A8673E'];
      for (let row = 0; row < 4; row++) {
        const y = .27+row*.235;
        B(.93, .025, .95, 0, y+.0125, .025);
        if (row === 3) break;
        for (let i = 0; i < 7; i++) {
          const height = .125+.016*((i*3+row)%5);
          B(.06, height, .54, (row%2 ? -1 : 1)*(-.42+i*.065), y+.025+height/2,
            .095, books[(row+i)%books.length]);
        }
      }
      break;
    }
    case 'counter':
    case 'island':
      cabinet(.94, Math.max(2, Math.round(w/.5)), type === 'island' ? .84 : .9);
      for (const i of pair)
        B(.038, .947, 1, i*.481, .4735, 0, ivory, { rough: .35, radius: .09 });
      B(1, .055, 1, 0, .9725, 0, ivory, { rough: .35, radius: .09 });
      break;
    case 'fridge':
      B(1, 1, .86, 0, .5, -.07, shade, { radius: .045 });
      for (const [y, height, handle] of [[.322, .636, .51], [.827, .338, .76]]) {
        B(1, height, .08, 0, y, .4, c, { rough: .35, metal: .32, radius: .31 });
        B(.033, .19, .06, -.395, handle, .47, steel, chrome);
      }
      break;
    case 'tv':
      B(1, 1, .045, 0, .5, -.4775, wood);
      for (let i = -15; i <= 15; i++)
        box(g, .021, 1, .065, i*.032, .5, -.4225, '#af906f');
      B(1, .203, .873, 0, .1815, .0465, wood);
      for (const i of [-1,0,1])
        B(.321, .168, .017, i*.328, .18, .4915, '#ba9978');
      { const sh = Math.min(.63, w*.88*9/16/h); screen(0, .633, -.354, .88, sh, c); }
      break;
    case 'bath':
      B(1, .68, 1, 0, .34, 0, c, { radius: .1, rough: .29 });
      for (const i of pair) {
        B(.09, .12, 1, i*.455, .74, 0);
        B(.82, .12, .09, 0, .74, i*.455);
      }
      B(.82, .035, .82, 0, .6975, 0, '#afd6dd', { rough: .12, cast: false });
      tap(.68, .32);
      break;
    case 'toilet':
      B(.96, .92, .245, 0, .46, -.365);
      B(1, .06, .27, 0, .95, -.365, pale);
      C(.065, .065, .02, 0, .99, -.365, steel).scale.z = .6;
      C(.38, .29, .33, 0, .165, .075, c).scale.z = .8;
      oval(0, .39, .12, .48, .17, .365, c);
      oval(0, .54, .12, .36, .04, .27, '#bed3d6');
      shape(new THREE.TorusGeometry(.84, .16, 10, 32), ivory,
        0, .578, .12, .49, .37, .23).rotation.x = -Math.PI/2;
      break;
    case 'sink': {
      const vanity = (f.label || '').includes('衛');
      const top = vanity ? .54 : .746;
      cabinet(top, 2, .96, vanity ? .18 : .08);
      B(1, .044, 1, 0, top+.022, 0, ivory, { rough: .32 });
      C(.39, .31, .08, 0, top+.084, .075, ivory).scale.z = .83;
      C(.342, .342, .006, 0, top+.127, .075, '#d2ded9').scale.z = .83;
      C(.032, .032, .006, 0, top+.133, .075, steel);
      tap(top+.044, .21);
      if (vanity) {
        B(.86, .34, .04, 0, .83, -.48, wood);
        B(.81, .31, .012, 0, .83, -.454, '#c4d2d1', { rough: .1, metal: .45 });
      }
      break;
    }
    case 'shower': {
      B(1, .035, 1, 0, .0175, 0, ivory);
      const glass = finish(mat(c, .11), { transparent: true, opacity: .29, depthWrite: false });
      const opts = { material: glass, cast: false };
      B(.6, .965, .016, .2, .5175, .49, c, opts);
      B(.016, .965, .98, .49, .5175, -.01, c, opts);
      for (const x of [-.1, .488]) B(.021, .965, .024, x, .5175, .488, steel, chrome);
      B(.025, .6, .03, -.2, .62, -.47, steel, chrome);
      B(.025, .015, .27, -.2, .92, -.335, steel, chrome);
      C(.09, .12, .025, -.2, .9, -.2, steel);
      C(.105, .105, .005, -.2, .885, -.2, ink);
      C(.07, .07, .006, .24, .038, -.28, steel);
      for (const i of [-1, 0, 1]) B(.085, .002, .01, .24, .042, -.28+i*.028, ink);
      break;
    }
    case 'washer': {
      B(1, 1, .9, 0, .5, -.05, c, { rough: .4, radius: .055 });
      const r = Math.min(.35, .33*h/w);
      dial(0, .435, r, .425, .05, steel);
      dial(0, .435, r*.87, .46, .02, ink);
      dial(0, .435, r*.72, .48, .02, '#405765');
      B(.96, .16, .035, 0, .89, .4175, pale);
      B(.27, .075, .012, .28, .89, .441, ink);
      dial(0, .89, Math.min(.073, .065*h/w), .4675, .065, shade);
      break;
    }
    case 'stove': {
      B(1, .91, .89, 0, .455, -.055, c, { radius: .045 });
      B(1, .05, 1, 0, .935, 0, ink);
      const r = Math.min(w, d)*.16;
      for (const i of pair) for (const j of pair) {
        for (const [radius, y, color] of [[r, .97, steel], [r*.77, .99, ink]])
          C(radius/w, radius/w, .02, i*.24, y, j*.24, color).scale.z = w/d;
      }
      for (const x of [-.33, -.11, .11, .33])
        dial(x, .815, Math.min(.052, .06*h/w), .435, .08, ink);
      B(.92, .6, .05, 0, .385, .415, ink);
      B(.78, .4, .012, 0, .35, .446, '#35424a');
      B(.8, .04, .06, 0, .63, .47, steel, chrome);
      break;
    }
    case 'plant': {
      const small = h <= .65 || f.baseY > 0;
      const green = tint('#183e22', .65);
      const pot = small ? '#dfc7ab' : '#ae6749';
      C(small ? .21 : .36, small ? .14 : .27, .23, 0, .115, 0, pot);
      if (small) {
        C(.105, .21, .095, 0, .2775, 0, pot);
        C(.115, .115, .065, 0, .3575, 0, ivory);
      } else {
        C(.38, .38, .045, 0, .2525, 0, pot);
        C(.34, .34, .012, 0, .281, 0, wood);
      }
      // Tilt stems in local coordinates so both endpoints follow the envelope.
      function stem(x, y, z) {
        const start = small ? .32 : .28;
        const end = new THREE.Vector3(x, y-start, z);
        const radius = small ? .012 : .026;
        const branch = C(radius, radius*1.2, end.length(), x/2, (y+start)/2, z/2, green);
        branch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.normalize());
      }
      // Taper both ends and curl the blade along a raised midrib.
      let peak = 0;
      const blade = new THREE.SphereGeometry(1, 16, 12);
      const pos = blade.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const t = (pos.getY(i)+1)/2;
        const breadth = Math.sin(Math.PI*t);
        const lateral = pos.getX(i)*breadth;
        const lift = .33*t+.2*breadth-.095*Math.abs(lateral)+.022*pos.getZ(i);
        peak = Math.max(peak, lift);
        pos.setXYZ(i, lateral, t, lift);
      }
      blade.computeVertexNormals();
      function leaf(y, angle, reach, rise, width, color) {
        const m = shape(blade, color, 0, y, 0, width, reach, rise/peak);
        // Local Y points outward, local Z points up after the quarter turn.
        m.rotation.order = 'YXZ';
        m.rotation.y = angle;
        m.rotation.x = -Math.PI/2;
      }
      if (small) {
        for (let i = 0; i < 7; i++)
          leaf(.43+i*.019, i*2.4, .29+.048*(i%3), .139, .086, i%2 ? green : c);
        for (const [x, y, z, color] of [[0, .94, -.08, ivory], [-.23, .78, .08, '#e3a387'],
          [.22, .825, .105, '#f1c7ae']]) {
          stem(x, y, z);
          for (let i = 0; i < 5; i++) {
            const angle = i*2*Math.PI/5;
            oval(x+.072*Math.cos(angle), y, z+.072*Math.sin(angle), .07, .05, .07, color);
          }
          oval(x, y+.025, z, .051, .035, .051, '#d69a39');
        }
      } else {
        stem(0, .915, 0);
        for (let i = 0; i < 19; i++) {
          const tier = Math.floor(i/5);
          leaf(.36+i*.029, i*2.4, .46-tier*.072, .19-tier*.029,
            .124-tier*.014, [green, shade, c, tint(olive,.52)][i%4]);
        }
        leaf(.915, .85, .18, .085, .068, c);
      }
      break;
    }
    case 'rug': {
      const fabric = { cast: false, rough: 1 };
      B(1, .7, 1, 0, .35, 0, c, fabric);
      B(.94, .1, .94, 0, .75, 0, shade, fabric);
      B(.92, .1, .92, 0, .85, 0, pale, fabric);
      B(.85, .1, .85, 0, .95, 0, c, fabric);
      break;
    }
    case 'door':
      // Layout anchors the hinge edge at x=0.
      for (const x of [.025, .975]) B(.05, .97, 1, x, .485, 0, shade);
      B(1, .03, 1, .5, .985, 0, shade);
      B(.9, .965, .54, .5, .4825, 0);
      for (const i of pair) {
        B(.68, .76, .04, .5, .49, i*.29, pale);
        B(.64, .74, .04, .5, .49, i*.33);
        B(.04, .062, .13, .87, .48, i*.335, steel, chrome);
        B(.145, .015, .1, .82, .48, i*.45, steel, chrome);
      }
      break;
    default:
      B(1, 1, 1, 0, .5, 0);
  }
  parent.add(g);
  return g;
}
